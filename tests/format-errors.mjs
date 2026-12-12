import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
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
      const r = spawnSync(dx, ['fmt', ...flags, 'bad input.dx'], {cwd, encoding: 'utf8'})
      assert.equal(r.status, 1)
      assert.equal(r.stdout, '')
      assert.equal(r.stderr, `bad input.dx:${message}\n`)
      assert.equal(readFileSync(path, 'utf8'), source)
    }
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
