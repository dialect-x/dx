import {checkContinuations} from './continuation-recovery.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {buildReader, compileReader} from '../tools/wasm-to-dx.mjs'

/** Shares a single reader across fixtures built with the same command or adapter. */
export function recoveryFixtures(root, selectedCompiler, compileModule) {
  const binaryPath = join(root, 'out.wasm')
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
  function recoveredModules(wat) {
    execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
    const original = new WebAssembly.Module(readFileSync(binaryPath))
    const recovered = reverse()
    assert.equal(recovered.status, 0, recovered.stderr)
    const rebuilt = new WebAssembly.Module(compileModule(recovered.stdout))
    assert.deepEqual(WebAssembly.Module.exports(rebuilt), WebAssembly.Module.exports(original))
    return [original, rebuilt]
  }
  return {recoveredModules, checkContinuations: () =>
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

export function checkFloatRecovery(recoveredModules, compile) {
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
}
