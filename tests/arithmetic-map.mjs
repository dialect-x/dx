import './reference.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const standalone = process.argv[2] === '--compiler'
if (standalone) process.env.DX_COMPILER = resolve(process.argv[3])

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-arithmetic-map-'))
try {
  const file = join(work, 'main.dx')
  const wasm = join(work, 'mapped.wasm')
  const source = ['(import math)', '(fn main [] unit/T ())']
  source.push('(import std/i32 :as word)', '(import std/i64 :as wide)', '(import std/pair)')
  const oracle = []
  const checks = []
  const conversions = []
  for (const width of ['i32', 'i64']) {
    const type = width + '/T'
    const number = width === 'i64' ? BigInt : Number
    for (const [name, op] of [['/', 'div_s'], ['%', 'rem_s'], ['div-unsigned', 'div_u'], ['rem-unsigned', 'rem_u']]) {
      const label = width + '-' + op
      const head = width + '/' + name
      const body = '  (do "🙂" (  ' + head + ' x y))'
      source.push(`(fn ${label} [(x ${type}) (y ${type})] ${type}`, body + ')', `(export "${label}" ${label})`)
      checks.push({label, op: width + '.' + op, line: source.length - 2, column: body.indexOf('(  '), number})
    }
    for (const input of ['f32', 'f64']) {
      for (const sign of ['s', 'u']) {
        const suffix = input + (sign === 'u' ? '-unsigned' : '')
        const label = width + '-from-' + suffix
        const line = source.length + 1
        const body = '  (do "🙂" (' + width + '/truncate-' + suffix + ' x)))'
        source.push(`(fn ${label} [(x ${input}/T)] ${type}`, body, `(export "${label}" ${label})`,
          `(fn ${label}-sat [(x ${input}/T)] ${type}`, body.replace('truncate-', 'truncate-saturating-'),
          `(export "${label}-sat" ${label}-sat)`)
        const limit = 2 ** ((width === 'i32' ? 32 : 64) - Number(sign === 's'))
        const opcode = input + '_' + sign
        oracle.push(`(func (export "${label}") (param ${input}) (result ${width}) local.get 0 ${width}.trunc_${opcode})`,
          `(func (export "${label}-sat") (param ${input}) (result ${width}) local.get 0 ${width}.trunc_sat_${opcode})`)
        const alias = width === 'i32' ? 'word' : 'wide'
        const zero = width === 'i32' ? '0' : '(wide/from-i32 0)'
        source.push(`(fn ${label}-checked [(x ${input}/T)] (pair/T bool/T ${alias}/T)`,
          `  (match (${alias}/maybe-truncate-${suffix} x)`,
          '    ((Some n) (pair/make true n))',
          `    ((None) (pair/make false ${zero}))))`,
          `(export/values "${label}-checked" ${label}-checked)`)
        conversions.push({label, number, limit, input, sign, line, column: body.indexOf('(' + width),
          saturating: width + '.trunc_sat_' + input + '_' + sign})
      }
    }
  }
  // Both sites emit the same opcode.
  // The inner operation runs first and its next byte is the outer operation, with no intervening instruction.
  const nested = ['(fn nested [(x i32/T) (y i32/T) (z i32/T)] i32/T',
    '  (do "🙂" (i32/div x', '    (i32// y z))))', '(export "nested" nested)']
  const outer = source.length + 1
  source.push(...nested)
  const mixed = source.length + 1
  source.push('(fn mixed [(x f64/T)] i32/T', '  (i32// 42', '    (i32/truncate-f64 x)))',
    '(export "mixed" mixed)')
  // The body of the returned closure comes from another file.
  // Its captured divisor and the caller have different source positions.
  const closure = ['(fn make [(y i32/T)] (-> i32/T i32/T)',
    '  (lambda [x]', '    (+ 1 (i32/rem x y))))']
  writeFileSync(join(work, 'math.dx'), closure.join('\r\n'))
  source.push('(fn apply-rem [(y i32/T)] i32/T (let f (math/make y) (f 5)))',
    '(export "apply-rem" apply-rem)')
  const bounds = []
  const nestedRead = '  (do "🙂" (array/get (array/literal _ 42) (byte-array/get (byte-array/literal n) i))))'
  const nestedStore = '  (do "🙂" (memory/store-i32 dst i (memory/load-i32 src j))))'
  const nestedCast = '  (do "🙂" (ref/require-non-null (ref/cast (Nullable arrayref) x))))'
  const textRead = '  (do "🙂" (text/code-unit-at "abc" i)))'
  if (standalone) {
    source.push('(passive-data raw [1 2 3 4])', '(passive-elements callbacks [nested])',
      '(fn reads [(n i32/T) (i i32/T)] i32/T', nestedRead, '(export "reads" reads)')
    for (const [kind, literal] of [['array', '(array/literal _ 7)'], ['byte-array', '(byte-array/literal 7)']]) {
      for (const [op, code, args] of [
        ['get', kind === 'array' ? 11 : 13, 'xs i'],
        ['set', 14, 'xs i 5'], ['fill', 16, 'xs i 5 1'], ['copy', 17, 'xs 0 xs i 1'],
        ['init-data', 18, 'raw xs i 0 1'],
        ['from-data', 9, (kind === 'array' ? 'i32/T ' : '') + 'raw i 1'],
        ...(kind === 'byte-array' ? [['get-signed', 12, 'xs i']] : [
          ['from-elements', 10, 'callbacks i 1'],
          ['init-elements', 19, 'callbacks (array/new-default funcref 1) i 0 1'],
        ]),
      ]) {
        const label = kind + '-' + op
        const operation = '(' + kind + '/' + op
        const body = '  (let xs ' + literal + ' (do "🙂" ' + operation + ' ' + args + ') ())))'
        const width = [9, 10, 17, 18, 19].includes(code) ? 4 : 3
        bounds.push({label, opcode: [0xfb, code], width, line: source.length + 1, column: body.indexOf(operation)})
        source.push(`(fn ${label} [(i i32/T)] unit/T`, body, `(export "${label}" ${label})`)
      }
    }
    source.push('(table slots funcref 1)')
    for (const [op, opcode, width, args] of [
      ['get', [0x25], 2, 'i'], ['set', [0x26], 2, 'i (ref/null-func)'],
      ['fill', [0xfc, 17], 3, 'i (ref/null-func) 1'],
      ['copy', [0xfc, 14], 4, 'slots i 0 1'], ['init', [0xfc, 12], 4, 'callbacks 0 i 1'],
    ]) {
      const label = 'table-' + op
      const body = `  (do "🙂" (table/${op} slots ${args}) ()))`
      bounds.push({label, opcode, width, line: source.length + 1, column: body.indexOf('(table/')})
      source.push(`(fn ${label} [(i i32/T)] unit/T`, body, `(export "${label}" ${label})`)
    }
    source.push('(memory src 1)', '(memory dst 1)', '(memory shared 1 1 :shared)', '(memory wide i64/T 1)')
    // Check every immediate, including the memory index, multibyte offsets and lane number.
    for (const [op, args, opcode] of [
      ['fill', 'src i 42 1', [0xfc, 11, 0]],
      ['copy', 'dst src i 0 1', [0xfc, 10, 1, 0]],
      ['init', 'dst raw 0 i 1', [0xfc, 8, 0, 1]],
      ['load-i32', 'dst :offset 130 i', [0x28, 0x42, 1, 0x82, 1]],
      ['store-i32', 'dst :offset 130 i 7', [0x36, 0x42, 1, 0x82, 1]],
      ['load8-lane', 'dst :offset 130 i (i32x4/splat 0) 15', [0xfd, 84, 0x40, 1, 0x82, 1, 15]],
      ['store8-lane', 'dst :offset 130 i (i32x4/splat 0) 15', [0xfd, 88, 0x40, 1, 0x82, 1, 15]],
      ['atomic-load-i32', 'shared :offset 128 i', [0xfe, 16, 0x42, 2, 0x80, 1]],
      ['atomic-store-i32', 'shared :offset 128 i 7', [0xfe, 23, 0x42, 2, 0x80, 1]],
      ['load-byte', 'wide :offset 16384 (i64/from-i32 i)', [0x2d, 0x40, 3, 0x80, 0x80, 1]],
    ]) {
      const label = 'memory-' + op
      const body = `  (do "🙂" (memory/${op} ${args}) ()))`
      bounds.push({label, opcode, width: opcode.length, line: source.length + 1, column: body.indexOf('(memory/')})
      source.push(`(fn ${label} [(i i32/T)] unit/T`, body, `(export "${label}" ${label})`)
    }
    source.push('(fn transfer [(i i32/T) (j i32/T)] unit/T', nestedStore, '(export "transfer" transfer)')
    source.push('(fn narrow [(x (Nullable eq/T))] arrayref', nestedCast, '(export "narrow" narrow)',
      '(fn unit-at [(i i32/T)] i32/T', textRead, '(export "unit-at" unit-at)')
  }
  writeFileSync(file, source.join('\r\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  const bytes = readFileSync(wasm)
  const sidecar = JSON.parse(readFileSync(wasm + '.map'))
  const map = new SourceMap(sidecar)
  const module = new WebAssembly.Module(bytes)
  const api = new WebAssembly.Instance(module, {wasi_snapshot_preview1: {proc_exit() {}}}).exports
  function trap(label, args, line, column, path = 'main.dx') {
    let offset
    assert.throws(() => api[label](...args), error => {
      assert.ok(error instanceof WebAssembly.RuntimeError)
      offset = Number(/wasm-function\[\d+\]:(0x[0-9a-f]+)/.exec(error.stack)[1])
      return true
    })
    const pos = map.findEntry(0, offset)
    assert.equal(pos.originalSource, path)
    assert.deepEqual([pos.generatedColumn, pos.originalLine, pos.originalColumn], [offset, line, column], label)
    return offset
  }
  for (const {label, op, line, column, number} of checks) {
    const offset = trap(label, [number(42), number(0)], line, column)
    const restored = map.findEntry(0, offset + 1)
    assert.deepEqual([restored.generatedColumn, restored.originalLine, restored.originalColumn], [offset + 1, line, 2])
    const min = number(op.startsWith('i32') ? -2147483648 : -(1n << 63n))
    if (op.endsWith('div_s')) assert.equal(trap(label, [min, number(-1)], line, column), offset)
    if (op.endsWith('rem_s')) assert.equal(api[label](min, number(-1)), number(0))
  }
  const listing = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
  const satOffsets = new Map()
  for (const [, hex, op] of listing.matchAll(/^\(;@([\da-f]+)\s+;\) +(i(?:32|64)\.trunc_sat_f(?:32|64)_[su])$/gm)) {
    satOffsets.set(op, Number.parseInt(hex, 16))
  }
  const reference = new WebAssembly.Instance(new WebAssembly.Module(
    execFileSync('wasm-tools', ['parse'], {input: '(module ' + oracle.join('\n') + ')'}))).exports
  for (const {label, number, limit, input, sign, line, column, saturating} of conversions) {
    // Use adjacent source values even where a unit step disappears on rounding.
    const values = new Set([-Infinity, Infinity, NaN, -0.75, 0, 42.75])
    const floats = input === 'f32' ? new Float32Array(1) : new Float64Array(1)
    const bits = input === 'f32' ? new Uint32Array(floats.buffer) : new BigUint64Array(floats.buffer)
    for (const edge of sign === 's' ? [-limit - 1, -limit, limit] : [-1, limit / 2, limit]) {
      floats[0] = edge
      const center = bits[0]
      for (const step of [-1, 0, 1]) {
        bits[0] = center + (input === 'f32' ? step : BigInt(step))
        values.add(floats[0])
      }
    }
    for (const x of values) {
      const message = `${label}(${x})`
      assert.equal(api[label + '-sat'](x), reference[label + '-sat'](x), message)
      let expected
      try {
        expected = reference[label](x)
      } catch (error) {
        assert.ok(error instanceof WebAssembly.RuntimeError)
      }
      if (expected === undefined) trap(label, [x], line, column)
      else assert.equal(api[label](x), expected, message)
      assert.deepEqual(api[label + '-checked'](x),
        expected === undefined ? [0, number(0)] : [1, expected], message)
    }
    const offset = trap(label, [NaN], line, column)
    assert.equal(trap(label, [limit], line, column), offset)
    assert.equal(trap(label, [-Infinity], line, column), offset)
    assert.equal(api[label](42.75), number(42))
    assert.equal(api[label + '-sat'](NaN), number(0))
    assert.ok(satOffsets.has(saturating), saturating)
    const pos = map.findEntry(0, satOffsets.get(saturating))
    assert.deepEqual([pos.originalLine, pos.originalColumn], [line + 3, 2], saturating)
  }
  const conversion = trap('mixed', [NaN], mixed + 1, 4)
  assert.equal(trap('mixed', [0.5], mixed, 2), conversion + 1)
  assert.equal(api.mixed(2.75), 21)
  const inner = trap('nested', [42, 1, 0], outer + 1, 4)
  assert.equal(trap('nested', [42, 0, 1], outer, nested[1].indexOf('(i32/div')), inner + 1)
  assert.equal(api.nested(42, 4, 2), 21)
  trap('apply-rem', [0], 2, closure[2].indexOf('(i32/rem'), 'math.dx')
  assert.equal(api['apply-rem'](3), 3)
  if (standalone) {
    const line = source.indexOf(nestedRead)
    const inner = trap('reads', [0, 1], line, nestedRead.indexOf('(byte-array/get'))
    assert.equal(trap('reads', [1, 0], line, nestedRead.indexOf('(array/get')), inner + 3)
    assert.equal(api.reads(0, 0), 42)
    const storeLine = source.indexOf(nestedStore)
    const load = trap('transfer', [0, -1], storeLine, nestedStore.indexOf('(memory/load'))
    assert.equal(trap('transfer', [-1, 0], storeLine, nestedStore.indexOf('(memory/store')), load + 3)
    const castLine = source.indexOf(nestedCast)
    const cast = trap('narrow', [42], castLine, nestedCast.indexOf('(ref/cast'))
    assert.deepEqual([...bytes.subarray(cast, cast + 2)], [0xfb, 23])
    assert.equal(trap('narrow', [null], castLine, nestedCast.indexOf('(ref/require-non-null')), cast + 3)
    assert.equal(api['unit-at'](1), 98)
    trap('unit-at', [3], source.indexOf(textRead), textRead.indexOf('(text/code-unit-at'))
    for (const {label, opcode, width, line, column} of bounds) {
      api[label](0)
      const offset = trap(label, [-1], line, column)
      assert.deepEqual([...bytes.subarray(offset, offset + opcode.length)], opcode, label)
      for (let i = 1; i <= width; i++) {
        const pos = map.findEntry(0, offset + i)
        assert.deepEqual([pos.originalLine, pos.originalColumn], [line, i === width ? 2 : column], label)
      }
    }
  }
  // Compare every byte, including gaps and bytes after the last body.
  // Terminate the line only for Node, whose reader can misinterpret a final one-field segment at EOF.
  // dX receives the original mappings.
  const reader = new SourceMap({...sidecar, mappings: sidecar.mappings + ';'})
  assert.match(execFileSync(dx, ['locate', '--help'], {encoding: 'utf8'}), /0x-prefixed byte offset/)
  function query(input, offsets, status = 0) {
    const reply = spawnSync(dx, ['locate', ...offsets], {cwd: work, input: JSON.stringify(input), encoding: 'utf8'})
    assert.equal(reply.status, status, reply.stderr)
    assert.equal(status ? reply.stdout : reply.stderr, '')
    return (status ? reply.stderr : reply.stdout).trimEnd().split('\n')
  }
  const offsets = Array.from({length: bytes.length}, (_, i) => i)
  const expected = offsets.map(offset => {
    const pos = reader.findEntry(0, offset)
    return pos.originalSource === undefined ? 'unmapped'
      : `${pos.originalSource}:${pos.originalLine + 1}:${pos.originalColumn + 1}`
  })
  assert.deepEqual(query(sidecar, offsets.map(i => i % 2 ? String(i) : '0x' + i.toString(16))), expected)
  assert.deepEqual(query({...sidecar, mappings: 'AAAA,C'}, ['1', '0', '0X7FFFFFFF']),
    ['unmapped', sidecar.sources[0] + ':1:1', 'unmapped'])
  assert.deepEqual(query({...sidecar, mappings: 'AAAA,AA'}, ['0'], 1),
    ['locate: invalid mappings at UTF-16 offset 7'])
  assert.deepEqual(query({...sidecar, sources: ['a'], mappings: 'AAAA,CCAA'}, ['0', '1'], 1),
    ['locate: unknown source index 1'])
  assert.deepEqual(query(sidecar, ['0x80000000'], 2), ['locate: invalid offset 0x80000000'])
  // A long map must not consume one stack frame per segment.
  assert.deepEqual(query({...sidecar, mappings: 'CAAC,'.repeat(20000) + 'C'}, ['20001', '20000']),
    ['unmapped', sidecar.sources[0] + ':1:20001'])
  const plain = join(work, 'plain.wasm')
  const wat = join(work, 'plain.wat')
  execFileSync(dx, ['build', file, '-o', plain])
  execFileSync(dx, ['build', file, '--format', 'wat', '-o', wat])
  assert.doesNotMatch(readFileSync(wat, 'utf8'), /dx\.trap/)
  const stripped = execFileSync('wasm-tools', ['strip', '-d', '^(name|sourceMappingURL)$', wasm])
  assert.deepEqual(readFileSync(plain), stripped)

  // Keep enough exported functions and record types live to force two-byte function and signature indexes after tree shaking.
  const wide = ['(import std/pair)', '(fn unused [] i32/T 0)']
  for (let i = 0; i < 128; i++) {
    // Distinct field layouts keep the type index wide after structural interning.
    const fields = Array.from({length: 7}, (_, bit) => `(p${bit} ${i & (1 << bit) ? 'i64' : 'i32'}/T)`)
    wide.push(`(table pad${i} funcref 0)`, `(struct R${i} [(n i32/T) ${fields.join(' ')}])`,
      `(fn f${i} [(r R${i})] i32/T (get r n)) (export "f${i}" f${i})`)
  }
  wide.push('(fn divide [(x i32/T)] i32/T (i32// 42 x))', '(export "divide" divide)',
    '(fn caller [(x i32/T)] i32/T', '  (+ 1 (divide x)))',
    '(export "caller" caller)',
    '(fn make [(n i32/T)] (-> i32/T i32/T) (lambda [x] (i32// n x)))',
    '(fn twice [(a i32/T) (b i32/T)] i32/T',
    '  (let f (make 42)',
    '    (+ (f a) (apply f b))))',
    '(export "twice" twice)',
    '(fn native [(x i32/T)] i32/T',
    '  (+ 1 (apply (ref/func divide) x)))',
    '(export "native" native)',
    '(fn lifted [(n i32/T)] i32/T',
    '  (let f (lambda [(x i32/T)] i32/T (i32// n x))',
    '    (+ (f 2) (apply f 0))))',
    '(export "lifted" lifted)',
    '(table slots funcref 3)',
    '(fn wrong [] i32/T 12)',
    '(elements slots 0 [divide wrong])',
    '(fn dispatch [(i i32/T) (n i32/T)] i32/T',
    '  (+ 1 (table/call slots i [i32/T] i32/T n)))',
    '(export "dispatch" dispatch)',
    '(fn tail [(i i32/T)] i32/T',
    '  (do 0 (table/call slots i [i32/T] i32/T 2)))',
    '(export "tail" tail)',
    '(fn split [] (pair/T i32/T i64/T)',
    '  (do 0 (table/call-values slots 2 [] (pair/T i32/T i64/T))))',
    '(export/values "split" split)', '(fn main [] unit/T ())')
  const chainLine = wide.length + 2
  if (standalone) {
    wide.push('(fn/private down [(x i32/T)] i32/T (if (= x 0) (trap) (- x 1)))',
      '(fn/private repeat [(f (FnRef i32/T i32/T)) (x i32/T)] i32/T',
      '  (+ 1 ' + '(apply f '.repeat(12) + 'x' + ')'.repeat(14),
      '(fn chain [(x i32/T)] i32/T (repeat (ref/func down) x))',
      '(export "chain" chain)',
      '(fn named [(x i32/T)] i32/T',
      '  (+ 1 ' + '(apply (ref/func down) '.repeat(12) + 'x' + ')'.repeat(14),
      '(export "named" named)',
      '(fn move [(count i32/T)] unit/T',
      '  (let xs (array/literal R127)',
      '    (array/copy xs 0 xs 0 count)))',
      '(export "move" move)')
  }
  writeFileSync(file, wide.join('\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  const wideBytes = readFileSync(wasm)
  const wideMap = JSON.parse(readFileSync(wasm + '.map'))
  const instance = new WebAssembly.Instance(new WebAssembly.Module(wideBytes),
    {wasi_snapshot_preview1: {proc_exit() {}}})
  const {caller, twice, native, lifted} = instance.exports
  function trapOffset(run, frame, checkTarget = false) {
    let call
    assert.throws(run, error => {
      assert.ok(error instanceof WebAssembly.RuntimeError)
      const frames = [...error.stack.matchAll(/wasm-function\[(\d+)\]:(0x[0-9a-f]+)/g)]
      call = Number(frames[frame][2])
      if (checkTarget) {
        const index = Number(frames[0][1])
        assert.ok(index >= 128 && index < 16384)
        assert.deepEqual([...wideBytes.subarray(call, call + 4)], [0x10, index & 127 | 128, index >> 7, 0x6a])
      }
      return true
    })
    return call
  }
  if (standalone) {
    const {chain, named} = instance.exports
    const locations = new SourceMap(wideMap)
    for (const [run, line, prefix] of [
      [chain, chainLine, '(apply f '],
      [named, wide.indexOf('(fn named [(x i32/T)] i32/T') + 1, '(apply (ref/func down) '],
    ]) {
      assert.equal(run(12), 1)
      for (const x of [0, 5, 10, 11]) {
        const offset = trapOffset(() => run(x), 1)
        assert.equal(wideBytes[offset], 0x14)
        const site = locations.findEntry(0, offset)
        // The inner loop shares a site and the final application has its own instruction.
        assert.deepEqual([site.originalLine, site.originalColumn], [line, x === 11 ? 7 : 7 + prefix.length])
      }
    }
  }
  const callOffsets = []
  const locations = []
  if (standalone) {
    const {move} = instance.exports
    move(0)
    const copy = trapOffset(() => move(1), 0)
    assert.deepEqual([...wideBytes.subarray(copy, copy + 2)], [0xfb, 17])
    assert.ok(wideBytes[copy + 2] >= 128 && wideBytes[copy + 3] < 128)
    assert.deepEqual(wideBytes.subarray(copy + 2, copy + 4), wideBytes.subarray(copy + 4, copy + 6))
    const line = wide.indexOf('    (array/copy xs 0 xs 0 count)))') + 1
    for (let i = 0; i <= 6; i++) {
      callOffsets.push(String(copy + i))
      locations.push(i === 6 ? `main.dx:${line - 1}:3` : `main.dx:${line}:5`)
    }
  }
  function checkCall(call, opcode, body, expression, column) {
    assert.equal(wideBytes[call], opcode)
    // The standalone writer interns callback types and tables in order of first use.
    const first = standalone && wideBytes[call + 1] < 128 ? 1 : 2
    if (first === 2) assert.ok(wideBytes[call + 1] >= 128 && wideBytes[call + 2] < 128)
    const site = `main.dx:${expression}:${column}`
    const indirect = opcode === 0x11 || opcode === 0x13
    const table = standalone ? [0] : [0x80, 1]
    const width = 1 + first + (indirect ? table.length : 0)
    if (indirect) assert.deepEqual([...wideBytes.subarray(call + 1 + first, call + width)], table)
    for (let i = 0; i < width; i++) {
      callOffsets.push('0x' + (call + i).toString(16))
      locations.push(site)
    }
    callOffsets.push(String(call + width))
    locations.push(`main.dx:${body}:3`)
  }
  assert.equal(caller(2), 22)
  const direct = trapOffset(() => caller(0), 1, true)
  const line = wide.indexOf('  (+ 1 (divide x)))') + 1
  checkCall(direct, 0x10, line, line, 8)

  const twiceLine = wide.indexOf('    (+ (f a) (apply f b))))') + 1
  assert.equal(twice(2, 3), 35)
  checkCall(trapOffset(() => twice(0, 3), 1), 0x14, twiceLine - 1, twiceLine, 8)
  checkCall(trapOffset(() => twice(2, 0), 1), 0x14, twiceLine - 1, twiceLine, 14)
  const nativeLine = wide.indexOf('  (+ 1 (apply (ref/func divide) x)))') + 1
  checkCall(trapOffset(() => native(0), 1), 0x14, nativeLine, nativeLine, 8)
  const liftedLine = wide.indexOf('    (+ (f 2) (apply f 0))))') + 1
  checkCall(trapOffset(() => lifted(42), 1), 0x10, liftedLine - 1, liftedLine, 14)
  // Dispatch can fail at the instruction or succeed and trap in the callee.
  const {dispatch, tail, split} = instance.exports
  assert.equal(dispatch(0, 2), 22)
  assert.equal(tail(0), 21)
  const indirect = trapOffset(() => dispatch(0, 0), 1)
  const tailCall = trapOffset(() => tail(1), 0)
  for (const index of [1, 2, 3]) { // wrong signature, empty slot, out of bounds
    assert.equal(trapOffset(() => dispatch(index, 2), 0), indirect)
    assert.equal(trapOffset(() => tail(index), 0), tailCall)
  }
  const dispatchLine = wide.indexOf('  (+ 1 (table/call slots i [i32/T] i32/T n)))') + 1
  checkCall(indirect, 0x11, dispatchLine, dispatchLine, 8)
  const tailLine = wide.indexOf('  (do 0 (table/call slots i [i32/T] i32/T 2)))') + 1
  checkCall(tailCall, 0x13, tailLine, tailLine, 9)
  const splitLine = wide.indexOf('  (do 0 (table/call-values slots 2 [] (pair/T i32/T i64/T))))') + 1
  checkCall(trapOffset(split, 0), 0x13, splitLine, splitLine, 9)
  assert.deepEqual(query(wideMap, callOffsets), locations)
  execFileSync(dx, ['build', file, '-o', plain])
  assert.deepEqual(readFileSync(plain),
    execFileSync('wasm-tools', ['strip', '-d', '^(name|sourceMappingURL)$', wasm]))
} finally {
  rmSync(work, {recursive: true, force: true})
}
