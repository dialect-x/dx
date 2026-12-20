import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

function check(name, args, output, error = '', input = '') {
  const result = spawnSync('./dx', ['run', 'app/' + name + '.dx', ...args], {input, encoding: 'utf8', timeout: 30000})
  assert.equal(result.status, error ? 1 : 0, result.stderr)
  assert.equal(result.stdout, output)
  assert.equal(result.stderr, error)
}

const ascii = Array.from({length: 128}, (_, i) => '%' + i.toString(16).padStart(2, '0')).join('')
for (const fields of ['k=a+b&&k=%2b&missing&=yes&~*=x=y', '🍋=café&切=%23%26%3f', 'bytes=' + ascii]) {
  check('query', [fields], new URLSearchParams(fields).toString() + '\n')
}
check('query', ['a=1&b=%ff'], '', 'invalid UTF-8 at offset 6\n')

const id = '014B070A-148F-47B4-aE24-274dbf0224D0'
check('uuid', [id], id.toLowerCase() + '\n')
check('uuid', ['--compact', id], id.toLowerCase().replaceAll('-', '') + '\n')
check('uuid', [id.replace('-', '_')], '', 'expected a hyphen at offset 8\n')

const local = {host: 'localhost', port: 8080}
function config(servers, error = '') {
  check('check-config', [], error ? '' : 'valid\n', error, JSON.stringify({servers}))
}
config([local, {host: '🍋', port: 65535}])
config([], '$["servers"]: expected at least one server\n')
config([local, {...local, port: '80'}], '$["servers"][1]["port"]: expected number, got string\n')
config([local, {...local, port: 0}], '$["servers"][1]["port"]: expected a port from 1 through 65535\n')
const invalid = {host: '', port: -1}
function issues(index) {
  return `$["servers"][${index}]["host"]: expected a nonempty host\n` +
    `$["servers"][${index}]["port"]: expected a port from 1 through 65535\n`
}
config([invalid, local, invalid], issues(0) + issues(2))
const full = issues(0) + issues(1) + issues(2) + issues(3)
config([...Array(4).fill(invalid), local], full)
config(Array(5).fill(invalid), full + '...\n')
config([invalid, {...local, port: '80'}], '$["servers"][1]["port"]: expected number, got string\n')
check('check-config', [], '', 'invalid JSON at offset 1\n', '{')

function report(source, issues, truncated = false) {
  const line = JSON.stringify({issues, truncated}) + '\n'
  const valid = !issues.length
  check('check-config', ['--json'], valid ? line : '', valid ? '' : line, source)
}
report(JSON.stringify({servers: [local]}), [])
report('{', [{path: [], reason: 'invalid JSON at offset 1'}])
report('{"servers":[{"host":"private"}]}', [{path: ['servers', 0, 'port'], reason: 'missing field'}])
report('{"servers":[{"host":"private","port":98765432101234}]}',
  [{path: ['servers', 0, 'port'], reason: 'expected a signed 32-bit integer'}])
report(JSON.stringify({servers: Array(5).fill(invalid)}), Array.from({length: 4}, (_, i) => [
  {path: ['servers', i, 'host'], reason: 'expected a nonempty host'},
  {path: ['servers', i, 'port'], reason: 'expected a port from 1 through 65535'}
]).flat(), true)

const nil = '00000000-0000-0000-0000-000000000000'
const event = {id, at: '2024-02-29T00:30:00+01:00', data: 'old'}
const latest = {id: id.toLowerCase(), at: '2024-02-28T23:30:00.000000001Z', data: {nested: [null, '🍋']}}
const tie = {id, at: '2024-02-29T00:30:00.000000001+01:00', data: 'tied'}
const first = {id: nil, at: '1970-01-01T00:00:00Z', data: false}
const lines = [event, latest, first, tie, event].map(x => JSON.stringify(x)).join('\r\n')
check('latest-event', [], JSON.stringify(first) + '\n' + JSON.stringify(latest) + '\n', '', lines)
check('latest-event', [], '', '', '')
check('latest-event', [], '', 'line 6, column 7: invalid JSON\n', lines + '\n{"🙂🍋":}')
check('latest-event', [], '', 'line 6, $["id"]: validation failed: "expected a hyphen at offset 8"\n',
  lines + '\n' + JSON.stringify({...event, id: id.replace('-', '_')}))
check('latest-event', [], '', 'line 2, $["at"]: expected string, got number\n',
  JSON.stringify(first) + '\n' + JSON.stringify({...event, at: 0}))

// An unfinished scalar starts at the last byte of a 4096-byte read.
const prefix = Buffer.alloc(4095, 0x20)
prefix.write(JSON.stringify(latest) + '\r\n')
check('latest-event', [], '', 'line 2: invalid UTF-8 at byte 4095\n', Buffer.concat([prefix, Buffer.from([0xf0, 0x9f])]))

const work = mkdtempSync(join(tmpdir(), 'dx config '))
try {
  const wasm = join(work, 'check.wasm')
  const root = join(work, 'configs')
  const file = (path, data) => writeFileSync(join(root, path), data, {flag: 'wx'})
  const run = (status, args, grant = true) => {
    const result = spawnSync('wasmtime', ['run', ...(grant ? ['--dir', root + '::.'] : []), wasm, ...args],
      {encoding: 'utf8', timeout: 15000})
    assert.equal(result.status, status, result.stderr)
    assert.equal(result.stdout, '')
    return result.stderr
  }
  execFileSync('./dx', ['build', 'app/check-directory.dx', '-o', wasm])
  mkdirSync(root)
  assert.equal(run(0, []), '')
  for (const name of ['.hidden', 'node_modules', '_build', 'a', 'clean']) {
    mkdirSync(join(root, name))
    file(name + '/config.json', name === 'clean' ? JSON.stringify({servers: [local]}) : '{')
  }
  file('z.json', JSON.stringify({servers: [local, invalid]}))
  file('b.json', Buffer.from([0x7b, 0xff]))
  file('a.json', '{}')
  file('a/quoted"\n.json', '{"servers":[]}')
  file('.ignored.json', '{')
  file('wrong.txt', '{')
  symlinkSync('z.json', join(root, 'alias.json'))
  symlinkSync('..', join(root, 'a/loop'))
  assert.equal(run(0, ['--json', 'clean']), '')
  const events = output => output.trimEnd().split('\n').map(line => JSON.parse(line))
  const progress = (phase, processed, failed) => ({event: 'progress', phase, processed, failed})
  const rows = events(run(1, ['--json']))
  assert.ok(rows.every(row => row.event === 'failure' && row.phase === 'check'))
  assert.deepEqual(events(run(1, ['--progress', '--json'])), [...rows, progress('check', 6, 5)])
  assert.equal(run(0, ['--progress', 'clean']), 'check: 1 processed, 0 failed\n')
  assert.deepEqual(rows.map(row => row.file), ['a/config.json', 'a/quoted"\n.json', 'a.json', 'b.json', 'z.json'])
  assert.deepEqual(rows.map(row => row.issues.map(issue => issue.path)),
    [[[]], [['servers']], [['servers']], [[]], [['servers', 1, 'host'], ['servers', 1, 'port']]])
  assert.equal(rows[0].issues[0].reason, 'invalid JSON at offset 1')
  assert.equal(rows[3].issues[0].reason, 'invalid UTF-8 at byte 1')
  assert.ok(rows.every(row => !row.truncated))
  const plain = run(1, [])
  assert.ok(plain.includes('"a/quoted\\"\\n.json": $["servers"]: expected at least one server\n'), plain)
  assert.ok(plain.endsWith(issues(1).replaceAll('$[', '"z.json": $[')), plain)
  for (const [args, grant, path] of [[['--json', 'missing'], true, 'missing'], [['--json'], false, '.']]) {
    const failure = JSON.parse(run(1, args, grant))
    assert.equal(failure.file, path)
    assert.match(failure.issues[0].reason, /^cannot list directory, I\/O error \d+$/)
  }

  const formatter = join(work, 'formatter.wasm')
  execFileSync('./dx', ['build', 'app/format-json.dx', '-o', formatter])
  const format = (status, args, stdout = '') => {
    const result = spawnSync('wasmtime', ['run', '--dir', root + '::.', formatter, ...args],
      {encoding: 'utf8', timeout: 15000})
    assert.equal(result.status, status, result.stderr)
    assert.equal(result.stdout, stdout)
    if (status === 0 && !args.includes('--progress')) assert.equal(result.stderr, '')
    return result.stderr
  }
  const original = '{"x":1.00e2,"x":"\\u0061"}\r\n'
  const formatted = '{\n  "x": 1.00e2,\n  "x": "\\u0061"\n}\n'
  const target = join(root, '0.json')
  file('0.json', original)
  assert.match(format(1, ['--write']), /"a\/config.json": invalid JSON at UTF-16 offset 1/)
  const blocked = events(format(1, ['--write', '--progress', '--json']))
  assert.deepEqual(blocked.slice(0, -1).map(row => [row.event, row.phase, row.file]),
    [['failure', 'scan', 'a/config.json'], ['failure', 'scan', 'b.json']])
  assert.deepEqual(blocked.at(-1), progress('scan', 7, 2))
  assert.equal(readFileSync(target, 'utf8'), original)
  assert.match(format(2, ['--write', '--check']), /cannot be combined/)
  rmSync(join(root, 'a/config.json'))
  rmSync(join(root, 'b.json'))
  const names = ['0.json', 'a/quoted"\n.json', 'a.json', 'clean/config.json', 'z.json']
  const paths = names.map(name => JSON.stringify(name) + '\n')
  const preview = names.map((name, i) => paths[i] + (i === 0 ? formatted
    : JSON.stringify(JSON.parse(readFileSync(join(root, name), 'utf8')), null, 2) + '\n')).join('')
  format(0, [], preview)
  assert.deepEqual(events(format(0, ['--progress', '--json'], preview)), [progress('scan', 5, 0)])
  assert.equal(format(0, ['--progress'], preview), 'scan: 5 processed, 0 failed\n')
  assert.equal(format(1, ['--check'], paths.join('')), '')
  assert.equal(readFileSync(target, 'utf8'), original)
  const stage = target + '.dx-stage'
  file('0.json.dx-stage', 'occupied')
  assert.match(format(1, ['-w']), /"0.json": cannot create stage/)
  const conflict = events(format(1, ['--write', '--json', '--progress']))
  assert.equal(conflict.length, 3)
  assert.deepEqual(conflict[0], progress('scan', 5, 0))
  assert.equal(conflict[1].event, 'failure')
  assert.equal(conflict[1].phase, 'write')
  assert.equal(conflict[1].file, '0.json')
  assert.deepEqual(conflict[1].issues[0].path, [])
  assert.deepEqual(conflict[2], progress('write', 1, 1))
  assert.equal(readFileSync(stage, 'utf8'), 'occupied')
  assert.equal(readFileSync(target, 'utf8'), original)
  rmSync(stage)
  assert.deepEqual(events(format(0, ['--write', '--json', '--progress'])),
    [progress('scan', 5, 0), progress('write', 5, 0)])
  assert.equal(readFileSync(target, 'utf8'), formatted)
  assert.equal(existsSync(stage), false)
  assert.equal(readFileSync(join(root, '.ignored.json'), 'utf8'), '{')
  const inode = statSync(target).ino
  file('0.json.dx-stage', 'still occupied')
  format(0, ['--check'])
  format(0, ['-w'])
  assert.deepEqual(events(format(0, ['--write', '--json', '--progress'])),
    [progress('scan', 5, 0), progress('write', 0, 0)])
  assert.equal(statSync(target).ino, inode)
  assert.equal(readFileSync(stage, 'utf8'), 'still occupied')

  mkdirSync(join(root, 'batch'))
  const configText = JSON.stringify({servers: [local]})
  for (let i = 0; i < 100; i++) file('batch/' + i + '.json', configText)
  assert.deepEqual(events(run(0, ['--json', '--progress', 'batch'])), [progress('check', 100, 0)])
  file('batch/z.json', configText)
  assert.deepEqual(events(run(0, ['--json', '--progress', 'batch'])),
    [progress('check', 100, 0), progress('check', 101, 0)])
} finally {
  rmSync(work, {recursive: true, force: true})
}
