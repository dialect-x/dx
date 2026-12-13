import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCompilerSession} from '../tools/compiler-session.mjs'

const compiler = createCompilerSession(() => { throw new Error('unexpected import') })
const dir = mkdtempSync(join(tmpdir(), 'dx-ranges-'))
const wasm = join(dir, 'ranges.wasm')
function run(input) {
  const result = spawnSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y', wasm],
    {input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024})
  if (result.error) throw result.error
  return result
}

function compare(label, source) {
  const expected = compiler.form_ranges(label, source)
  const result = run(source)
  assert.equal(result.status, 0, label + ' ' + result.stderr)
  const actual = result.stdout.trim()
  if (actual !== expected) {
    const a = JSON.parse(actual)
    const b = JSON.parse(expected)
    assert.equal(a.length, b.length, label)
    for (let i = 0; i < a.length; i++) assert.deepEqual(a[i], b[i], label + ' range ' + i)
  }
  return JSON.parse(actual).length
}

try {
  execFileSync('./dx', ['build', 'compiler/ranges.dx', '-o', wasm])
  compare('empty', ', ; [ignored]')
  compare('mixed', 'a, (😀 [a,a] {:key 1}) ;} ""\r\n[]\u2003true\u0085null\r;end\rx')
  compare('strings', String.raw`"a\";]" "\\" "\uD83D\uDE00" "😀"`)
  compare('deep', '('.repeat(4096) + 'x' + ')'.repeat(4096))
  for (const [source, error, diagnostic] of [
    [')', 'unexpected-close 0', '1:1: unexpected closing delimiter )'],
    ['(😀]', 'unexpected-close 3', '1:3: unexpected closing delimiter ]'],
    ['[\r\n {x', 'unclosed 4 125', '2:2: unclosed delimiter, expected }'],
    ['😀 :', 'empty-keyword 3', "1:3: expected a name after ':'"],
    ['"abc', 'unterminated-string 0', '1:1: invalid string literal'],
    ['"\\q"', 'invalid-string 2', '1:3: invalid string literal'],
  ]) {
    assert.throws(() => compiler.form_ranges('input', source), {message: 'input:' + diagnostic})
    const result = run(source)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr.trim(), error)
  }

  for (const folder of ['compiler', 'std', 'tools', 'examples', 'tests', 'tests/fixtures', 'bench']) {
    const files = readdirSync(folder).filter(file => file.endsWith('.dx')).sort()
    // Batch Wasmtime launches by directory, keeping each file independently readable.
    const source = files.map(file => {
      const path = join(folder, file)
      const text = readFileSync(path, 'utf8')
      compiler.form_ranges(path, text)
      return text
    }).join('\n')
    console.log(folder, files.length, 'files,', compare(folder, source), 'ranges')
  }
} finally {
  rmSync(dir, {recursive: true, force: true})
}
