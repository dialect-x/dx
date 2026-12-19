import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {search} from '../tools/search.mjs'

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
  // Vary the matching prefix and both sides of each line ending across every SIMD lane.
  for (const [options, term, text] of [
    [[], 'aaaab', 'aaaaab'],
    [['-i'], 'ASSB', 'aßB'],
    [['-i'], 'SSB', 'ßb'],
  ]) {
    const lines = Array.from({length: 32}, (_, i) => 'x'.repeat(i) + text + 'y'.repeat(31 - i))
    const input = lines.map((line, i) => line + ['\r', '\n', '\r\n'][i % 3] + term.slice(0, -1) + '\nb\n').join('')
    check([...options, term, '-'], 0, lines.map((line, i) => `-:${3 * i + 1}:${line}\n`).join(''), input)
  }
  // The folded prefilter can treat punctuation as a candidate but only letters change case.
  check(['-i', '[', '-'], 0, '-:2:one[\n', '{'.repeat(48) + '\none[\n')
  // End each scan at the end of the first memory page with no output buffer after the input.
  check(['-l', 'needle', '-'], 1, '', 'x'.repeat(65536 - 6))
  check(['-l', 'needle', '-'], 0, '-\n', 'needle' + 'x'.repeat(65536 - 12))

  // A long argument and short output writes must leave later matches intact.
  const term = 'a'.repeat(66000)
  check(['-l', term, '-'], 0, '-\n', 'a'.repeat(100000))
  const huge = term + '🙂' + term
  check([term, '-'], 0, `-:1:${huge}\n-:2:${term}\n`, huge + '\r\n' + term)
  // Cross an output cut with a four-byte scalar and a malformed three-byte prefix.
  const prefix = 'x'.repeat(65532)
  const damaged = Buffer.concat([Buffer.from(prefix + '🙂' + prefix), Buffer.from([0xf0, 0x90, 0x80, 0x21, 0x7a])])
  check(['x', '-'], 0, '-:1:' + damaged.toString() + '\n', damaged)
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
  // The ASCII prefix may end in the middle of a match completed by a Unicode expansion.
  check(['-i', 'ASSB', '-'], 0, '-:2:aAßB🙂\n-:3:ASSBΓ\n', 'x\r\naAßB🙂\rASSBΓ')
  check(['-i', '𐐀i\u0307', '-'], 0, '-:2:x𐐨İ!\n', '🙂\nx𐐨İ!')
  const boundary = 'a'.repeat(65535) + 'K😀'
  check(['-i', 'ak😀', '-'], 0, '-:1:' + boundary + '\n', boundary)
  assert.throws(() => search([...flags, '-i', '\udfff', '-']), /Unpaired UTF-16 surrogate in search term/)
  const broken = Buffer.from([65, 226, 130, 66, 13, 10, 237, 160, 128, 13, 240, 144, 128])
  check(['-i', '�', '-'], 0, '-:1:A�B\n-:2:���\n-:3:�\n', broken)
  check(['�', '-'], 1, '', broken)
  check(['-i', 'a�b', '-'], 0, '-:1:A�B\n', broken)
  check(['-i', 'match', '-'], 1, '', 'MATCH\n\x00')
  check(['-i', '-l', 'aaaab', '.'], 0, 'a b.dx\ntree/z\ntree/🙂 folder/β\nx.txt\n')
  check(['--', '-i', '-'], 0, '-:2:-i\n', '-I\n-i')
  check(['no results'], 1, '')
  check(['missing', 'absent'], 2, '')
  check([''], 2, '')

  // Cross output pages and decimal widths on both sides of a row larger than a page.
  const name = '目录 🙂.txt'
  const lines = Array.from({length: 10001}, () => '🙂needle')
  lines[5000] += 'x'.repeat(65536)
  const file = join(cwd, name)
  writeFileSync(file, lines.join('\r\n'), {flag: 'wx'})
  const rows = path => lines.map((line, i) => `${path}:${i + 1}:${line}`)
  const output = rows('./' + name).join('\n') + '\n'
  check(['needle', './' + name], 0, output)
  check(['-i', 'NEEDLE', './' + name, 'absent'], 2, output)
  const seen = []
  assert.equal(search([...flags, 'needle', file], row => seen.push(row)), lines.length)
  assert.deepEqual(seen, rows(file))
  const closed = spawn(dx, ['search', ...flags, 'needle', name], {cwd})
  closed.stdout.destroy()
  const [status] = await once(closed, 'close')
  assert.equal(status, 0)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
