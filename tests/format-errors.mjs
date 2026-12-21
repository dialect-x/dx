import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const fmt = process.env.DX_COMPILER ? ['fmt', '--compiler', process.env.DX_COMPILER] : ['fmt']
const cwd = mkdtempSync(join(tmpdir(), 'dx-fmt-'))
try {
  const path = join(cwd, 'bad input.dx')
  for (const [source, message] of [
    ['  (fn f [] i32/T 1\n(fn g [] i32/T 2)', "1:3: unclosed '('"],
    ['; comment )\r\n\r\n  ("🙂" [x})', "3:10: expected ']', found '}'"],
    ['  ]', "1:3: unexpected ']'"],
    ['(()))', "1:5: unexpected ')'"],
    ['  (fn f [] text/T\r  "oops)', '2:3: unterminated string'],
  ]) {
    writeFileSync(path, source)
    for (const flags of [[], ['--check']]) {
      const r = spawnSync(dx, [...fmt, ...flags, 'bad input.dx'], {cwd, encoding: 'utf8'})
      assert.equal(r.status, 1)
      assert.equal(r.stdout, '')
      assert.equal(r.stderr, `bad input.dx:${message}\n`)
      assert.equal(readFileSync(path, 'utf8'), source)
    }
  }
  writeFileSync(path, ']')
  const pipe = (input, ...options) => spawnSync(dx, [...fmt, ...options, '-'], {cwd, input, encoding: 'utf8'})
  for (const [input, output] of [['(f\nx)', '(f\n  x)'], ['(f\n  x)', '(f\n  x)'], ['', '']]) {
    const result = pipe(input)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, output)
    const checked = pipe(input, '--check')
    assert.equal(checked.status, input === output ? 0 : 1)
    assert.equal(checked.stdout, '')
    assert.equal(checked.stderr, input === output ? '' : '<stdin>\n')
  }
  const guide = join(cwd, 'guide.MD')
  const markdown = '📄\r\n~~~lisp\r\n(f\r\nx)\r\n~~~\n~~~dx\n(g\nx)\n~~~\n~~~js\n(h\nx)\n~~~'
  writeFileSync(guide, markdown, {flag: 'wx'})
  for (const first of [true, false]) {
    const labels = first ? ['guide.MD', 'bad input.dx'] : ['bad input.dx', 'guide.MD']
    const result = spawnSync(dx, [...fmt, '--check', ...labels], {cwd, encoding: 'utf8'})
    assert.equal(result.status, 1)
    const error = "bad input.dx:1:1: unexpected ']'\n"
    assert.equal(result.stderr, first ? 'guide.MD\n' + error : error + 'guide.MD\n')
  }
  const rejected = spawnSync(dx, [...fmt, 'guide.MD', 'bad input.dx'], {cwd, encoding: 'utf8'})
  assert.equal(rejected.status, 1)
  assert.equal(readFileSync(guide, 'utf8'), markdown)
  const formatted = spawnSync(dx, [...fmt, 'guide.MD'], {cwd, encoding: 'utf8'})
  assert.equal(formatted.status, 0, formatted.stderr)
  assert.equal(readFileSync(guide, 'utf8'), markdown.replace(/([fg]\r?\n)x/g, '$1  x'))
  const broken = pipe(']')
  assert.equal(broken.status, 1)
  assert.equal(broken.stdout, '')
  assert.equal(broken.stderr, "<stdin>:1:1: unexpected ']'\n")
  const valid = join(cwd, 'valid.dx')
  const before = '(f\nx)'
  writeFileSync(valid, before, {flag: 'wx'})
  for (const args of [
    [], ['--check'], ['valid.dx', '--check'], ['valid.dx', '--unknown'], ['-', 'valid.dx'], ['valid.dx', '-'],
    ['--check', 'valid.dx', 'bad input.dx', '--unknown'], ['--check', 'valid.dx', 'bad input.dx', '-'],
  ]) {
    const result = spawnSync(dx, [...fmt, ...args], {cwd, encoding: 'utf8'})
    assert.equal(result.status, 2)
    assert.match(result.stderr, /dx fmt .*FILE\.\.\./)
    assert.equal(readFileSync(valid, 'utf8'), before)
  }
  for (const flags of [[], ['--check']]) {
    const result = spawnSync(dx, [...fmt, ...flags, 'missing.dx', 'bad input.dx', 'valid.dx'], {cwd, encoding: 'utf8'})
    assert.equal(result.status, 1)
    const lines = result.stderr.trimEnd().split('\n')
    assert.match(lines[0], /^missing\.dx: .*ENOENT/)
    assert.equal(lines[1], "bad input.dx:1:1: unexpected ']'")
    assert.deepEqual(lines.slice(2), flags.length ? ['valid.dx'] : [])
    assert.equal(readFileSync(valid, 'utf8'), before)
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
