import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-arithmetic-map-'))
try {
  const file = join(work, 'main.dx')
  const wasm = join(work, 'mapped.wasm')
  const source = ['(import math)', '(fn main [] unit/T ())']
  const checks = []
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
  }
  // Both sites emit the same opcode. The inner operation runs first and
  // its next byte is the outer operation, with no intervening instruction.
  const nested = ['(fn nested [(x i32/T) (y i32/T) (z i32/T)] i32/T',
    '  (do "🙂" (i32/div x', '    (i32// y z))))', '(export "nested" nested)']
  const outer = source.length + 1
  source.push(...nested)
  // The body of the returned closure comes from another file. Its
  // captured divisor and the caller have different source positions.
  const closure = ['(fn make [(y i32/T)] (-> i32/T i32/T)',
    '  (lambda [x]', '    (+ 1 (i32/rem x y))))']
  writeFileSync(join(work, 'math.dx'), closure.join('\r\n'))
  source.push('(fn apply-rem [(y i32/T)] i32/T (let f (math/make y) (f 5)))',
    '(export "apply-rem" apply-rem)')
  writeFileSync(file, source.join('\r\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  const bytes = readFileSync(wasm)
  const map = new SourceMap(JSON.parse(readFileSync(wasm + '.map')))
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
  const inner = trap('nested', [42, 1, 0], outer + 1, 4)
  assert.equal(trap('nested', [42, 0, 1], outer, nested[1].indexOf('(i32/div')), inner + 1)
  assert.equal(api.nested(42, 4, 2), 21)
  trap('apply-rem', [0], 2, closure[2].indexOf('(i32/rem'), 'math.dx')
  assert.equal(api['apply-rem'](3), 3)
  const plain = join(work, 'plain.wasm')
  const wat = join(work, 'plain.wat')
  execFileSync(dx, ['build', file, '-o', plain])
  execFileSync(dx, ['build', file, '--format', 'wat', '-o', wat])
  assert.doesNotMatch(readFileSync(wat, 'utf8'), /dx\.trap/)
  const stripped = execFileSync('wasm-tools', ['strip', '-d', '^(name|sourceMappingURL)$', wasm])
  assert.deepEqual(readFileSync(plain), stripped)
} finally {
  rmSync(work, {recursive: true, force: true})
}
