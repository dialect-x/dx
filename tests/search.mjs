import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx search '))
const flags = process.argv.slice(2)
function check(args, status, output, input) {
  const result = spawnSync(dx, ['search', ...flags, ...args], {cwd, input, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  assert.equal(result.stdout, output)
  if (status === 2) assert.match(result.stderr, args[0] ? /absent/ : /Usage: dx search/)
  else assert.equal(result.stderr, '')
}
try {
  mkdirSync(join(cwd, '.local'))
  mkdirSync(join(cwd, '.claude/skills'), {recursive: true})
  mkdirSync(join(cwd, '_build'))
  for (const path of ['.local/test.dx', '_build/file.dx', 'x.txt', '.claude/skills/help.md']) {
    writeFileSync(join(cwd, path), 'aaaab')
  }
  writeFileSync(join(cwd, 'a b.dx'), 'aaab\r\naaaaab aaaab\r🙂 aaaab\n\naaaab')
  writeFileSync(join(cwd, 'binary'), 'aaaab\x00')
  symlinkSync(cwd, join(cwd, 'cycle'))
  check(['aaaab'], 0, 'a b.dx:2:aaaaab aaaab\na b.dx:3:🙂 aaaab\na b.dx:5:aaaab\nx.txt:1:aaaab\n.claude/skills/help.md:1:aaaab\n')
  check(['-l', 'aaaab', '.'], 0, 'a b.dx\nx.txt\n')
  check(['aaaab', 'x.txt'], 0, 'x.txt:1:aaaab\n')
  check(['🙂', '-'], 0, '-:2:🙂🙂\n', 'a\n🙂🙂')
  check(['.*', '-'], 0, '-:1:.*\n', '.*\nother')
  check(['-l', 'a'.repeat(66000), '-'], 0, '-\n', 'a'.repeat(100000))
  mkdirSync(join(cwd, 'tree/🙂 folder'), {recursive: true})
  writeFileSync(join(cwd, 'tree/🙂 folder/β'), 'a'.repeat(150000) + 'b')
  writeFileSync(join(cwd, 'tree/z'), 'aaaab')
  symlinkSync('z', join(cwd, 'tree/link'))
  check(['-l', 'aaaab', './tree//', 'tree/link', '-'], 0,
    'tree/z\ntree/🙂 folder/β\ntree/link\n-\n', 'aaaab')
  check(['-l', 'a'.repeat(65535), 'tree'], 0, 'tree/🙂 folder/β\n')
  check(['-l', 'aaaab', '.', 'x.txt'], 0,
    'a b.dx\ntree/z\ntree/🙂 folder/β\nx.txt\nx.txt\n')
  check(['-i', 'STRASSE', '-'], 0, '-:2:🙂Straße\n-:3:STRASSE\n', 'x\r\n🙂Straße\rSTRASSE')
  check(['--ignore-case', 'ß', '-'], 0, '-:1:ss\n', 'ss')
  check(['-l', '-i', '𐐀', '-'], 0, '-\n', '𐐨\n𐐨')
  check(['-i', '-l', 'AAAAB', 'tree'], 0, 'tree/z\ntree/🙂 folder/β\n')
  check(['-i', 'é', '-'], 1, '', 'e\u0301')
  check(['--', '-i', '-'], 0, '-:2:-i\n', '-I\n-i')
  check(['no results'], 1, '')
  check(['missing', 'absent'], 2, '')
  check([''], 2, '')
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
