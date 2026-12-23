import {checkContinuations} from './continuation-recovery.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {buildReader, compileReader} from '../tools/wasm-to-dx.mjs'

/** Shares a single reader across fixtures built with the same command or adapter. */
export function recoveryFixtures(root, selectedCompiler, compileModule) {
  const binaryPath = join(root, 'out.wasm')
  const selected = join(root, 'selected.dx')
  const reader = selectedCompiler
    ? buildReader(selectedCompiler)
    : compileReader(source => {
      const recovery = readFileSync(join(dirname(source), 'recovery.dx'), 'utf8')
      return new WebAssembly.Module(compileModule(readFileSync(source, 'utf8'), new Map([['recovery', recovery]])))
    })
  function reverse(...names) {
    const [status, value] = reader.recover(reader.input(readFileSync(binaryPath)), reader.labels(names), false)
    const message = reader.readText(value) + '\n'
    return {status, stdout: status ? '' : message, stderr: status ? message : ''}
  }
  function recoveredModules(wat, names = []) {
    execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
    const original = new WebAssembly.Module(readFileSync(binaryPath))
    const recovered = reverse(...names)
    assert.equal(recovered.status, 0, recovered.stderr)
    writeFileSync(selected, recovered.stdout)
    const rebuilt = new WebAssembly.Module(compileModule(recovered.stdout))
    if (names.length === 0) {
      assert.deepEqual(WebAssembly.Module.exports(rebuilt), WebAssembly.Module.exports(original))
    }
    return [original, rebuilt]
  }
  return {reverse, recoveredModules, checkContinuations: () =>
    checkContinuations(binaryPath, reverse, compileModule)}
}

// Round the integer significand once and pack IEEE bits without converting through Number.
function roundInteger(value, width) {
  if (value === 0n) return {bits: 0n, exact: true}
  const fraction = width === 32 ? 23n : 52n
  const bias = width === 32 ? 127n : 1023n
  const magnitude = value < 0n ? -value : value
  const exponent = BigInt(magnitude.toString(2).length - 1)
  const unit = 1n << exponent
  const scaled = magnitude << fraction
  let significand = scaled / unit
  const twice = 2n * (scaled % unit)
  if (twice > unit || (twice === unit && significand % 2n)) significand++
  // Including the hidden bit in the sum carries a rounded power of two into the exponent.
  const sign = value < 0n ? 1n << BigInt(width - 1) : 0n
  return {bits: sign + ((exponent + bias - 1n) << fraction) + significand, exact: twice === 0n}
}

function checkIntegerRounding(width, modules, direct) {
  const fraction = width === 32 ? 23n : 52n
  const view = new DataView(new ArrayBuffer(8))
  function bits(value) {
    if (width === 32) {
      view.setFloat32(0, value)
      return BigInt(view.getUint32(0))
    }
    view.setFloat64(0, value)
    return view.getBigUint64(0)
  }
  const compiled = new WebAssembly.Instance(direct).exports
  const apis = [...modules.map(module => new WebAssembly.Instance(module).exports), compiled]
  for (const mode of ['s', 'u']) {
    const name = 'i64' + mode
    const limit = 1n << (mode === 's' ? 63n : 64n)
    const cases = new Set([0n, 1n, 3n, (1n << 53n) + 3n, limit - 1n])
    if (mode === 's') cases.add(-limit)
    for (let base = 1n << fraction; base < limit; base *= 2n) {
      const gap = base >> fraction
      cases.add(base)
      if (gap === 1n) continue
      // Cover ties with either low bit and the carry into the next exponent.
      for (const lower of [base, base + gap, 2n * base - gap]) {
        const midpoint = lower + gap / 2n
        for (const x of [lower, midpoint - 1n, midpoint, midpoint + 1n]) {
          if (x < limit) cases.add(x)
        }
      }
    }
    if (mode === 's') {
      for (const value of [...cases]) if (value > 0n) cases.add(-value)
    }
    for (const value of cases) {
      const input = BigInt.asIntN(64, value)
      const {bits: expected, exact} = roundInteger(value, width)
      const label = `${name} to f${width} for ${value}`
      for (const api of apis) assert.equal(bits(api[name](input)), expected, label)
      const checked = compiled[name + '-exact'](input)
      if (exact) assert.equal(bits(checked), expected, label)
      else assert.ok(Number.isNaN(checked), label)
    }
  }
}

export function checkFloatRecovery(root, recoveredModules, compile) {
  for (const width of [32, 64]) {
    const payload = width === 32 ? -8388607 : -4503599627370495n
    const negativeZero = width === 32 ? -2147483648 : -9223372036854775808n
    const locals = `(module
      (func (export "move") (param i32) (result i${width} i${width}) (local f${width})
        i${width}.const ${payload} f${width}.reinterpret_i${width} local.tee 1
        local.get 0 if f${width}.const -0 local.set 1 end
        i${width}.reinterpret_f${width} local.get 1 i${width}.reinterpret_f${width}))`
    for (const module of recoveredModules(locals)) {
      const {move} = new WebAssembly.Instance(module).exports
      assert.deepEqual(move(0), [payload, payload])
      assert.deepEqual(move(1), [payload, negativeZero])
    }

    const wat = `(module
      (import "env" "data" (memory 1))
      (func (export "save") (param i32 i${width})
        local.get 0 local.get 1 f${width}.reinterpret_i${width} f${width}.store offset=5 align=2)
      (func (export "read") (param i32) (result i${width})
        local.get 0 f${width}.load offset=3 align=1 i${width}.reinterpret_f${width})
      (func (export "snapshot") (param i32) (result i${width})
        local.get 0 f${width}.load offset=5
        local.get 0 f${width}.const 0 f${width}.store offset=5
        i${width}.reinterpret_f${width}))`
    for (const module of recoveredModules(wat)) {
      const data = new WebAssembly.Memory({initial: 1})
      const {save, read, snapshot} = new WebAssembly.Instance(module, {env: {data}}).exports
      const view = new DataView(data.buffer)
      for (const bits of width === 32 ? [-2147483648, -8388607] : [-9223372036854775808n, -4503599627370495n]) {
        save(0, bits)
        assert.equal(width === 32 ? view.getInt32(5, true) : view.getBigInt64(5, true), bits)
        assert.equal(read(2), bits)
        assert.equal(snapshot(0), bits)
        assert.equal(read(2), width === 32 ? 0 : 0n)
        const last = data.buffer.byteLength - width / 8
        save(last - 5, bits)
        assert.throws(() => save(last - 4, width === 32 ? 0 : 0n), WebAssembly.RuntimeError)
        assert.equal(read(last - 3), bits)
        assert.throws(() => read(last - 2), WebAssembly.RuntimeError)
      }
    }
    const source = readFileSync(join(root, 'selected.dx'), 'utf8')
    assert.match(source, new RegExp(`memory/load-f${width} [^ ]+ :offset 3 :align 1 `))
    assert.match(source, new RegExp(`memory/store-f${width} [^ ]+ :offset 5 :align 2 `))
  }

  const crossMemory = `(module
    (memory 1) (memory $other i64 1)
    (func (export "copy") (param i64 i64) (result i64)
      local.get 0 local.get 1 f64.reinterpret_i64 f64.store $other offset=3 align=1
      i32.const 0 local.get 0 f64.load $other offset=3 align=1 f64.store
      i32.const 0 i64.load))`
  for (const module of recoveredModules(crossMemory)) {
    const {copy} = new WebAssembly.Instance(module).exports
    assert.equal(copy(0n, -4503599627370495n), -4503599627370495n)
    assert.throws(() => copy(4294967296n, 0n), WebAssembly.RuntimeError)
  }

  const pairs = `(module
    (import "env" "sample" (func $sample (result f32 f64)))
    (func $read (export "read") (result f32 f64) call $sample)
    (func (export "tail") (result f32 f64) return_call $read)
    (func (export "mixed") (result f64 i32)
      f64.const -0 i32.const 42 return)
    (func (export "bits") (result i64 f32)
      f64.const -nan:0x42 i64.reinterpret_f64 f32.const -0)
    (func (export "pick") (param i32) (result f64 f32)
      local.get 0 if (result f64 f32)
        f64.const 1.25 f32.const -0
      else
        f64.const -0 f32.const 3.5
      end))`
  for (const module of recoveredModules(pairs)) {
    let calls = 0
    const api = new WebAssembly.Instance(module, {env: {sample() {
      calls++
      return [-0, 1 + 2 ** -40]
    }}}).exports
    assert.deepEqual(api.read(), [-0, 1 + 2 ** -40])
    assert.deepEqual(api.tail(), [-0, 1 + 2 ** -40])
    assert.equal(calls, 2)
    assert.deepEqual(api.mixed(), [-0, 42])
    assert.deepEqual(api.bits(), [-4503599627370430n, -0])
    assert.deepEqual(api.pick(1), [1.25, -0])
    assert.deepEqual(api.pick(0), [-0, 3.5])
  }

  const floatFixture = readFileSync(new URL('./fixtures/wasm-spec/float-literals.wast', import.meta.url), 'utf8')
  const floatModule = floatFixture.slice(floatFixture.indexOf('(module'), floatFixture.indexOf('(assert_return'))
  const bitCases = [...floatFixture.matchAll(/\(assert_return \(invoke "([^"]+)"\) \(i(32|64)\.const (0x[0-9a-f]+|[0-9]+)\)\)/g)]
  const bitExports = [...floatModule.matchAll(/\(export "([^"]+)"\) \(result i(?:32|64)\)/g)].map(match => match[1])
  assert.ok(bitExports.length > 0)
  assert.deepEqual(bitCases.map(match => match[1]).sort(), [...bitExports].sort())
  const [originalFloats, recoveredFloats] = recoveredModules(floatModule).map(module => new WebAssembly.Instance(module).exports)
  for (const functions of [originalFloats, recoveredFloats]) {
    for (const [, name, width, literal] of bitCases) {
      const bits = BigInt.asIntN(Number(width), BigInt(literal))
      assert.equal(functions[name](), width === '32' ? Number(bits) : bits, name)
    }
  }

  for (const name of Object.keys(originalFloats).filter(name => !bitExports.includes(name))) {
    assert.equal(recoveredFloats[name](), originalFloats[name](), name)
  }

  const literalBinary = floatFixture.match(/^\(module binary[\s\S]*?^\)/m)[0]
  for (const module of recoveredModules(literalBinary)) {
    assert.equal(new WebAssembly.Instance(module).exports['4294967249'](), 4294967249)
  }

  for (const width of [32, 64]) {
    const bits = width === 32 ? -8388607 : -4503599627370495n
    const wat = `(module
      (func $copy (param f${width}) (result f${width}) local.get 0)
      (func (export "bits") (param i32) (result i${width}) (local $x f${width})
        local.get 0 if
          f${width}.const -nan:0x1 call $copy local.set $x
        end
        local.get $x call $copy i${width}.reinterpret_f${width})
      (func (export "pick") (param f${width} f${width} i32) (result f${width})
        local.get 0 local.get 1 local.get 2 select (result f${width})))`
    for (const module of recoveredModules(wat)) {
      const {bits: read, pick} = new WebAssembly.Instance(module).exports
      assert.equal(read(0), width === 32 ? 0 : 0n)
      assert.equal(read(1), bits)
      assert.equal(pick(-0, 1.5, 1), -0)
      assert.equal(pick(-0, 1.5, 0), 1.5)
    }
  }

  for (const width of [32, 64]) {
    const f = 'f' + width, bits = 'i' + width + '.reinterpret_' + f
    const wat = `(module
      (func (export "absolute") (result i${width}) ${f}.const -nan:0x42 ${f}.abs ${bits})
      (func (export "negative") (result i${width}) ${f}.const 0 ${f}.neg ${bits})
      (func (export "copy") (result i${width}) ${f}.const nan:0x42 ${f}.const -0 ${f}.copysign ${bits}))`
    const nan = width === 32 ? 0x7f800042n : 0x7ff0000000000042n
    const sign = 1n << BigInt(width - 1)
    for (const module of recoveredModules(wat)) {
      const api = new WebAssembly.Instance(module).exports
      assert.equal(BigInt(api.absolute()), nan)
      assert.equal(BigInt(api.negative()), -sign)
      assert.equal(BigInt(api.copy()), nan - sign)
    }
  }

  for (const width of [32, 64]) {
    const f = 'f' + width
    const operators = {
      add: (a, b) => a + b, sub: (a, b) => a - b,
      mul: (a, b) => a * b, div: (a, b) => a / b,
      min: Math.min, max: Math.max,
    }
    const functions = Object.keys(operators).map(name => `
      (func (export "${name}") (result i${width})
        i32.const 0 call $operand i32.const 1 call $operand
        ${f}.${name} i${width}.reinterpret_${f})`)
    const wat = `(module (import "host" "operand" (func $operand (param i32) (result ${f})))
      ${functions.join('\n')})`
    const view = new DataView(new ArrayBuffer(8))
    const round = width === 32 ? Math.fround : x => x
    const tiny = width === 32 ? 2 ** -149 : Number.MIN_VALUE
    for (const module of recoveredModules(wat)) {
      let values
      const calls = []
      const api = new WebAssembly.Instance(module, {host: {operand(index) {
        calls.push(index)
        return values[index]
      }}}).exports
      for (const [name, operation] of Object.entries(operators)) {
        for (values of [[7, 2], [-0, 4], [0, -0], [-0, 0], [tiny, 2], [1, 3], [1, width === 32 ? 2 ** -24 : 2 ** -53], [Infinity, -Infinity], [NaN, 2], [2, NaN]]) {
          calls.length = 0
          const bits = api[name]()
          assert.deepEqual(calls, [0, 1])
          const expected = round(operation(round(values[0]), round(values[1])))
          if (Number.isNaN(expected)) {
            const quietNaN = width === 32 ? 0x7fc00000n : 0x7ff8000000000000n
            const magnitude = BigInt.asUintN(width - 1, BigInt(bits))
            if (values.some(Number.isNaN)) assert.equal(magnitude & quietNaN, quietNaN)
            else assert.equal(magnitude, quietNaN)
          } else if (width === 32) {
            view.setFloat32(0, expected)
            assert.equal(bits, view.getInt32(0))
          } else {
            view.setFloat64(0, expected)
            assert.equal(bits, view.getBigInt64(0))
          }
        }
      }
    }
  }

  for (const width of [32, 64]) {
    const f = 'f' + width
    const names = ['ceil', 'floor', 'trunc', 'nearest', 'sqrt']
    const functions = names.map(name => `
      (func (export "${name}") (param ${f}) (result ${f}) local.get 0 ${f}.${name})`)
    const round = width === 32 ? Math.fround : x => x
    for (const module of recoveredModules(`(module ${functions.join('\n')})`)) {
      const api = new WebAssembly.Instance(module).exports
      for (const x of [-Infinity, -2.5, -0.75, -0, 0, 0.25, 1 + 2 ** -25, 1.5, 2, 4, Infinity, NaN]) {
        for (const name of ['ceil', 'floor', 'trunc', 'sqrt']) {
          assert.equal(api[name](x), round(Math[name](round(x))), f + '.' + name)
        }
      }
      for (const [x, expected] of [[-3.5, -4], [-2.5, -2], [-0.5, -0], [-0, -0],
        [0.5, 0], [1.5, 2], [2.5, 2], [3.5, 4], [Infinity, Infinity], [-Infinity, -Infinity], [NaN, NaN]]) {
        assert.equal(api.nearest(x), expected)
      }
    }
  }

  const conversions = `(module
    (func (export "bits32") (param i32) (result i32) local.get 0 f32.reinterpret_i32 i32.reinterpret_f32)
    (func (export "bits64") (param i64) (result i64) local.get 0 f64.reinterpret_i64 i64.reinterpret_f64)
    (func (export "narrow") (param f64) (result f32) local.get 0 f32.demote_f64)
    (func (export "widen") (param f32) (result f64) local.get 0 f64.promote_f32)
    (func (export "both") (param f64) (result f64) local.get 0 f32.demote_f64 f64.promote_f32))`
  for (const module of recoveredModules(conversions)) {
    const api = new WebAssembly.Instance(module).exports
    for (const bits of [0, -2147483648, 1, 0x7f800001, -0x003fffff]) {
      assert.equal(api.bits32(bits), bits)
    }
    for (const bits of [0n, -(1n << 63n), 1n, 0x7ff0000000000001n, -0x0007fffffffffffen]) {
      assert.equal(api.bits64(bits), bits)
    }
    for (const x of [0, -0, 1 + 2 ** -24, 1 + 3 * 2 ** -24, 2 ** -149, -(2 ** -150),
      3 * 2 ** -150, (2 - 2 ** -23) * 2 ** 127, 2 ** 128, -(2 ** 128), Infinity, -Infinity, NaN]) {
      const narrow = Math.fround(x)
      assert.equal(api.narrow(x), narrow)
      assert.equal(api.widen(narrow), narrow)
      assert.equal(api.both(x), narrow)
    }
  }

  for (const width of [32, 64]) {
    const f = 'f' + width
    const declarations = []
    for (const n of [32, 64]) {
      for (const mode of ['s', 'u']) {
        declarations.push(`(func (export "i${n}${mode}") (param i${n}) (result ${f})
          local.get 0 ${f}.convert_i${n}_${mode})`)
      }
    }
    const modules = recoveredModules(`(module ${declarations.join('\n')})`)
    const source = [`(import std/${f})`]
    for (const mode of ['s', 'u']) {
      const suffix = mode === 'u' ? '-unsigned' : ''
      // An integer conversion cannot produce NaN, so it uniquely encodes None.
      const nan = width === 32 ? '(f32/from-bits 2143289344)' : '(f64/from-bits 2146959360 0)'
      source.push(`(fn i64${mode} [(x i64/T)] ${f}/T (${f}/from-i64${suffix} x))
(fn i64${mode}-exact [(x i64/T)] ${f}/T
  (match (${f}/of-i64${suffix}-exact x)
    ((Some n) n)
    ((None) ${nan})))`)
    }
    checkIntegerRounding(width, modules, new WebAssembly.Module(compile(source.join('\n'))))
    for (const module of modules) {
      const api = new WebAssembly.Instance(module).exports
      const round = width === 32 ? Math.fround : x => x
      for (const value of [0, -1, -2147483648, 2147483647, 16777217, 16777219]) {
        assert.equal(api.i32s(value), round(value))
        assert.equal(api.i32u(value), round(value >>> 0))
      }
    }
  }

  for (const source of [32, 64]) {
    const declarations = []
    for (const dest of [32, 64]) {
      for (const mode of ['s', 'u']) {
        const label = `i${dest}${mode}`
        const op = `i${dest}.trunc_f${source}_${mode}`
        declarations.push(`(func (export "${label}") (param f${source}) (result i${dest}) local.get 0 ${op})
          (func (export "${label}-sat") (param f${source}) (result i${dest}) local.get 0 i${dest}.trunc_sat_f${source}_${mode})
          (func (export "${label}-drop") (param f${source})
            i32.const 1 call $mark local.get 0 ${op} drop i32.const 2 call $mark)`)
      }
    }
    const wat = `(module (import "host" "mark" (func $mark (param i32))) ${declarations.join('\n')})`
    for (const module of recoveredModules(wat)) {
      const marks = []
      const api = new WebAssembly.Instance(module, {host: {mark: n => marks.push(n)}}).exports
      for (const dest of [32, 64]) {
        for (const mode of ['s', 'u']) {
          const label = `i${dest}${mode}`
          const upper = 2 ** (mode === 's' ? dest - 1 : dest)
          const lower = mode === 's' ? -upper : 0
          const step = upper * 2 ** -(source === 32 ? 24 : 53)
          for (const value of [-0, 0.75, -0.75, 2.9, -2.9, lower - 1, lower - 0.75,
            lower - 2 * step, lower, upper - step, upper - 0.5, upper, Infinity, -Infinity, NaN]) {
            const integer = Math.trunc(source === 32 ? Math.fround(value) : value)
            const saturated = Number.isNaN(integer) ? 0n : integer < lower ? BigInt(lower) :
              integer >= upper ? BigInt(upper) - 1n : BigInt(integer)
            const bits = BigInt.asIntN(dest, saturated)
            assert.equal(api[label + '-sat'](value), dest === 32 ? Number(bits) : bits)
            marks.length = 0
            if (integer >= lower && integer < upper) {
              const expected = BigInt.asIntN(dest, BigInt(integer))
              assert.equal(api[label](value), dest === 32 ? Number(expected) : expected)
              api[label + '-drop'](value)
              assert.deepEqual(marks, [1, 2])
            } else {
              assert.throws(() => api[label](value), WebAssembly.RuntimeError)
              assert.throws(() => api[label + '-drop'](value), WebAssembly.RuntimeError)
              assert.deepEqual(marks, [1])
            }
          }
        }
      }
    }
  }

  const predicates = {
    eq: (a, b) => a === b, ne: (a, b) => a !== b,
    lt: (a, b) => a < b, gt: (a, b) => a > b,
    le: (a, b) => a <= b, ge: (a, b) => a >= b,
  }
  for (const width of [32, 64]) {
    const f = 'f' + width
    const functions = Object.keys(predicates).map(name => `
      (func (export "${name}") (param ${f} ${f}) (result i32)
        local.get 0 local.get 1 ${f}.${name})`)
    const round = width === 32 ? Math.fround : x => x
    for (const module of recoveredModules(`(module ${functions.join('\n')})`)) {
      const api = new WebAssembly.Instance(module).exports
      for (const [name, predicate] of Object.entries(predicates)) {
        for (const [a, b] of [[4, 3], [3, 4], [4, 4], [0, -0], [-0, 0], [-Infinity, Infinity],
          [Infinity, Infinity], [NaN, 1], [1, NaN], [NaN, NaN], [1, 1 + 2 ** -24]]) {
          assert.equal(api[name](a, b), Number(predicate(round(a), round(b))), f + '.' + name)
        }
      }
    }
  }

  const globalFixture = readFileSync(new URL('./fixtures/wasm-spec/global.wast', import.meta.url), 'utf8')
  const globalModule = globalFixture.match(/^\(module\n[\s\S]*?^\)/m)[0]
  for (const module of recoveredModules(globalModule, ['get-3', 'get-4', 'get-7', 'get-8', 'set-7', 'set-8'])) {
    const api = new WebAssembly.Instance(module, {spectest: {global_i32: 0, global_i64: 0n}}).exports
    assert.deepEqual([3, 4, 7, 8].map(i => api[`get-${i}`]()), [-3, -4, -13, -14])
    api['set-7'](-0)
    api['set-8'](0.125)
    assert.equal(api['get-7'](), -0)
    assert.equal(api['get-8'](), 0.125)
  }

  for (const width of [32, 64]) {
    const wat = `(module
      (import "host" "cell" (global $cell (mut f${width})))
      (import "host" "change" (func $change))
      (func (export "change") f${width}.const -nan:0x42 global.set $cell)
      (func (export "snapshot") (result i${width})
        global.get $cell call $change i${width}.reinterpret_f${width})
      (func (export "current") (result i${width}) global.get $cell i${width}.reinterpret_f${width}))`
    for (const module of recoveredModules(wat)) {
      const cell = new WebAssembly.Global({value: `f${width}`, mutable: true}, -0)
      const api = new WebAssembly.Instance(module, {host: {cell, change() { api.change() }}}).exports
      assert.equal(api.snapshot(), width === 32 ? -2147483648 : -9223372036854775808n)
      assert.equal(api.current(), width === 32 ? -8388542 : -4503599627370430n)
    }
  }

  for (const width of [32, 64]) {
    const wat = `(module
      (import "host" "seed" (global $seed f${width}))
      (global $unused f${width} (f${width}.const 7))
      (global $literal f${width} (f${width}.const -nan:0x42))
      (global $copy f${width} (global.get $literal))
      (global $cell (export "cell") (mut f${width}) (global.get $copy))
      (global $first f${width} (global.get $seed))
      (global $second f${width} (global.get $first))
      (func (export "local-bits") (result i${width}) global.get $cell i${width}.reinterpret_f${width})
      (func (export "host-bits") (result i${width}) global.get $second i${width}.reinterpret_f${width}))`
    for (const module of recoveredModules(wat, ['cell', 'local-bits', 'host-bits'])) {
      const api = new WebAssembly.Instance(module, {host: {seed: -0}}).exports
      assert.equal(api['local-bits'](), width === 32 ? -8388542 : -4503599627370430n)
      assert.equal(api['host-bits'](), width === 32 ? -2147483648 : -9223372036854775808n)
      api.cell.value = 0
      assert.equal(api['local-bits'](), width === 32 ? 0 : 0n)
    }
    const source = readFileSync(join(root, 'selected.dx'), 'utf8')
    assert.match(source, /\(global copy f(?:32|64)\/T \(global\/get literal\)\)/)
    assert.match(source, /\(global second f(?:32|64)\/T \(global\/get first\)\)/)
    assert.doesNotMatch(source, /\bunused\b/)
  }
}

export function checkValuesRecovery(recoveredModules) {
  const wat = `(module
    (type $three (func (result i32 i64 i32)))
    (import "host" "read" (func $read (type $three)))
    (export "read" (func $read))
    (table 1 funcref)
    (elem (i32.const 0) $read)
    (func (export "direct") (type $three) call $read)
    (func (export "indirect") (type $three) i32.const 0 call_indirect (type $three))
    (func (export "tail") (type $three) return_call $read)
    (func (export "relay") (type $three) i32.const 0 return_call_indirect (type $three))
    (func (export "middle") (result i64) (local i64)
      call $read drop local.set 0 drop local.get 0)
    (func (export "local") (result f32 i32 i64 f64)
      f32.const 1.5 i32.const 2 i64.const 3 f64.const 4.5))`
  for (const module of recoveredModules(wat)) {
    let calls = 0
    const values = [-7, 9007199254740993n, 42]
    const api = new WebAssembly.Instance(module, {host: {
      read() { calls++; return values },
    }}).exports
    for (const name of ['read', 'direct', 'indirect', 'tail', 'relay']) {
      assert.deepEqual(api[name](), values)
    }
    assert.equal(api.middle(), values[1])
    assert.deepEqual(api.local(), [1.5, 2, 3n, 4.5])
    assert.equal(calls, 6)
  }
}
