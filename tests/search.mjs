import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {search} from '../tools/search.mjs'
import {protocolLines} from '../tools/standalone-session.mjs'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx search '))
const flags = process.argv.slice(2)
function check(args, status, output, input, diagnostic = /absent/) {
  const result = spawnSync(dx, ['search', ...flags, ...args], {cwd, input, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  assert.equal(result.stdout, output)
  if (status === 2) assert.match(result.stderr, diagnostic)
  else assert.equal(result.stderr, '')
}
async function checkSession() {
  const child = spawn(dx, ['search', ...flags, '--stdio', '.', '--', 'x.txt', 'live'], {cwd, timeout: 15000})
  const closed = once(child, 'close')
  const replies = protocolLines(child.stdout)
  async function ask(input) {
    child.stdin.write(input)
    const line = await replies.next()
    assert.ok(!line.done)
    return JSON.parse(line.value)
  }
  const path = join(cwd, 'live')
  try {
    // An error drops partial matches from x.txt and keeps the protocol open.
    const error = await ask('aaaab\r')
    assert.equal(error.ok, false)
    assert.match(error.diagnostic, /live/)
    assert.ok(!('matches' in error))
    writeFileSync(path, 'aaaab\r\n--stdio\n  🙂  ', {flag: 'wx'})
    assert.deepEqual(await ask('\naaaab\n'), {ok: true, matches: ['x.txt:1:aaaab', 'live:1:aaaab']})
    assert.deepEqual(await ask('--stdio\n'), {ok: true, matches: ['live:2:--stdio']})
    assert.deepEqual(await ask('  🙂  \n'), {ok: true, matches: ['live:3:  🙂  ']})
    assert.equal((await ask('\n')).ok, false)
    writeFileSync(path, 'other\r\n--stdio\n  🙂  ')
    assert.deepEqual(await ask('aaaab\n'), {ok: true, matches: ['x.txt:1:aaaab']})
    assert.deepEqual(await ask('a'.repeat(65536) + '\n'), {ok: true, matches: []})
    assert.deepEqual(await ask('other\n'), {ok: true, matches: ['live:1:other']})
    rmSync(path)
    mkdirSync(path)
    writeFileSync(join(path, 'new'), 'other', {flag: 'wx'})
    assert.deepEqual(await ask('other\n'), {ok: true, matches: ['live/new:1:other']})
    child.stdin.end()
    assert.ok((await replies.next()).done)
    assert.deepEqual(await closed, [0, null])
  } finally {
    child.kill()
    await closed
  }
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
  // A bare help flag is the search term even without an explicit compiler argument.
  writeFileSync(join(cwd, 'flags.txt'), 'dx --help\n', {flag: 'wx'})
  const literal = spawnSync(dx, ['search', '--help'], {cwd, encoding: 'utf8'})
  assert.equal(literal.status, 0, literal.stderr)
  assert.equal(literal.stdout, 'flags.txt:1:dx --help\n')
  assert.equal(literal.stderr, '')
  rmSync(join(cwd, 'flags.txt'))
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
  check(['--', '--stdio', '-'], 0, '-:1:--stdio\n', '--stdio')
  check(['--stdio', 'absent'], 2, '')
  check(['--stdio', 'x.txt'], 2, '', undefined, /DIR -- PATH/)
  for (const args of [[], ['-'], [''], ['/x.txt']]) {
    check(['--stdio', '.', '--', ...args], 2, '', undefined, /relative paths/)
  }
  const reply = matches => JSON.stringify({ok: true, matches}) + '\n'
  check(['-i', '-l', '--stdio'], 0, reply(['a b.dx', 'tree/z', 'tree/🙂 folder/β', 'x.txt', '.claude/skills/help.md']) +
    reply([]), 'AAAAB\r\nno results')
  writeFileSync(join(cwd, '-'), 'Straße', {flag: 'wx'})
  check(['-i', '--stdio', '.'], 0, reply(['-:1:Straße']) + reply([]), 'STRASSE\né\n')
  check(['-l', '--stdio', './tree//', 'tree'], 0, reply(['tree/z', 'tree/🙂 folder/β', 'tree/z', 'tree/🙂 folder/β']), 'aaaab')
  check(['--stdio', 'tree', '--', 'z', 'z'], 0, reply(['tree/z:1:aaaab', 'tree/z:1:aaaab']), 'aaaab')
  check(['--stdio', 'tree', '--', '../x.txt'], 0,
    JSON.stringify({ok: false, diagnostic: 'Cannot read tree/../x.txt'}) + '\n', 'aaaab')
  await checkSession()

  // A NUL in any lane rejects the entire file even after a complete matching line.
  mkdirSync(join(cwd, 'lanes'))
  for (let i = 0; i < 64; i++) {
    const bytes = Buffer.alloc(128, 97)
    bytes[5] = 10
    bytes[64 + i] = 0
    writeFileSync(join(cwd, 'lanes', String(i)), bytes, {flag: 'wx'})
  }
  writeFileSync(join(cwd, 'lanes', 'text'), 'aaaaa\n' + 'b'.repeat(122), {flag: 'wx'})
  check(['-l', '--stdio', 'lanes'], 0, reply(['lanes/text']), 'aaaaa')

  // Escape a repeated path once and replace malformed UTF-8 beside a JSON escape.
  const quoted = 'a"\\\t🙂'
  const controls = Array.from({length: 31}, (_, i) => i + 1).filter(c => c !== 10 && c !== 13)
  const malformed = Buffer.from([0xf0, 0x90, 0x80, 0x22, 0xed, 0xa0, 0x80, 0x5c, ...controls])
  const lead = 'hit' + 'x'.repeat(65536 - Buffer.byteLength(JSON.stringify(quoted)) - 7)
  const mixed = Buffer.concat([Buffer.from(lead), malformed, Buffer.from('\r\nhit🙂\nlast hit')])
  writeFileSync(join(cwd, quoted), mixed, {flag: 'wx'})
  const quotedRows = mixed.toString().split(/\r?\n/).map((line, i) => `${quoted}:${i + 1}:${line}`)
  check(['--stdio', '.', '--', 'x.txt', quoted, quoted], 0,
    reply([...quotedRows, ...quotedRows]) + reply([]) + reply(['x.txt:1:aaaab']), 'hit\nnone\naaaab')
  check(['-i', '-l', '--stdio', '.', '--', quoted], 0, reply([quoted]), 'HIT')
  check(['--stdio', '.', '--', quoted, 'absent'], 0,
    JSON.stringify({ok: false, diagnostic: 'Cannot read absent'}) + '\n', 'hit')
  check(['no results'], 1, '')
  check(['missing', 'absent'], 2, '')
  check([''], 2, '', undefined, /Usage: dx search/)

  // Cross output pages and decimal widths on both sides of a row larger than a page.
  const name = '目录 🙂.txt'
  const lines = Array.from({length: 10001}, () => '🙂needle')
  lines[5000] += 'x'.repeat(65536)
  const file = join(cwd, name)
  writeFileSync(file, lines.join('\r\n'), {flag: 'wx'})
  const rows = path => lines.map((line, i) => `${path}:${i + 1}:${line}`)
  const output = rows('./' + name).join('\n') + '\n'
  check(['needle', './' + name], 0, output)
  check(['--stdio', '.', '--', './' + name], 0, reply(rows('./' + name)) + reply([]), 'needle\nabsent')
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
