import {standaloneReader} from '../tools/reader.mjs'
import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {protocolLines} from '../tools/standalone-session.mjs'
import {chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {run} from '../tools/select.mjs'

const dir = mkdtempSync(join(tmpdir(), 'dx edit '))
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const path = join(dir, 'code.dx')
const flags = process.argv.slice(2)
const session = standaloneReader(flags[1])

function checkReplacementPermissions() {
  for (const [tool, before, after, mode, ...args] of [
    ['fix', '(f x', '(f x)', 0o751],
    ['select', '(f x)', '(f y)', 0o775, '(replace (atom x) y)'],
  ]) {
    const file = join(dir, tool + ' script.dx')
    writeFileSync(file, before, {flag: 'wx'})
    chmodSync(file, mode)
    const original = statSync(file)
    const siblings = readdirSync(dir).sort()
    function apply(block = false) {
      const bin = mkdtempSync(join(dir, 'repair tools '))
      try {
        if (block) writeFileSync(join(bin, 'chmod'), '#!/bin/sh\nexit 1\n', {flag: 'wx', mode: 0o755})
        return spawnSync('bash', ['-c', 'umask 077; exec "$@"', 'repair', dx, tool, ...flags, '--write', ...args, file], {
          cwd: dir, encoding: 'utf8', env: {...process.env, PATH: bin + ':' + process.env.PATH},
        })
      } finally {
        rmSync(bin, {recursive: true})
      }
    }
    // A failed permission change must leave the source intact and remove the staged file.
    const failed = apply(true)
    assert.equal(failed.status, tool === 'fix' ? 1 : 2)
    assert.equal(failed.stderr, 'cannot set permissions\n')
    assert.equal(statSync(file).ino, original.ino)
    assert.equal(statSync(file).mode, original.mode)
    assert.equal(readFileSync(file, 'utf8'), before)
    assert.deepEqual(readdirSync(dir).sort(), siblings)
    const result = apply()
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(file, 'utf8'), after)
    assert.notEqual(statSync(file).ino, original.ino)
    assert.equal(statSync(file).mode & 0o777, mode)
    assert.deepEqual(readdirSync(dir).sort(), siblings)
  }
}

// Give each directory its own descriptor and keep one reply atomic across all grants.
// The staged reader must see same-length edits without gaining access to sibling files.
async function checkFileSession() {
  const root = mkdtempSync(join(dir, 'files '))
  const name = 'item "with\nspaces".dx'
  const file = join(root, name)
  const nested = mkdtempSync(join(root, 'tree '))
  const other = join(nested, 'other.dx')
  const sibling = join(root, 'hidden.dx')
  writeFileSync(sibling, '(read hidden)', {flag: 'wx'})
  writeFileSync(other, '(read two)', {flag: 'wx'})
  writeFileSync(join(root, 'node'), '#!/bin/sh\nexit 91\n', {mode: 0o755, flag: 'wx'})
  const env = {...process.env, PATH: root + ':' + process.env.PATH, DX_COMPILER: ''}
  const query = '(form read)'
  const child = spawn(dx, ['select', ...flags, '--stdio', name, nested, name],
    {cwd: root, env, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(child, 'close')
  const replies = protocolLines(child.stdout)
  async function receive() {
    const next = await replies.next()
    assert.ok(!next.done)
    return JSON.parse(next.value)
  }
  async function ask() {
    child.stdin.write(query + '\n')
    return receive()
  }
  try {
    const missing = {ok: false, diagnostic: 'Cannot read ' + name}
    assert.deepEqual(await ask(), missing)
    writeFileSync(file, '(read one)', {flag: 'wx'})
    child.stdin.write(query + '\r')
    const first = await receive()
    assert.deepEqual(first.matches.map(hit => hit.path), [name, other, name])
    assert.deepEqual(first.matches.map(hit => hit.text), ['(read one)', '(read two)', '(read one)'])
    writeFileSync(file, '(read new)')
    child.stdin.write('\n(\n' + query + '\n')
    assert.equal((await receive()).ok, false)
    assert.deepEqual((await receive()).matches.map(hit => hit.text), ['(read new)', '(read two)', '(read new)'])
    writeFileSync(file, Buffer.from([255]))
    assert.equal((await ask()).ok, false)
    rmSync(file)
    symlinkSync(sibling, file)
    assert.deepEqual(await ask(), missing)
    rmSync(file)
    writeFileSync(file, '(read end)', {flag: 'wx'})
    assert.equal((await ask()).matches[0].text, '(read end)')
  } finally {
    child.stdin.end()
    assert.equal((await closed)[0], 0)
  }
  // Replace the checked path just as the snapshot begins and reject the link before publication.
  writeFileSync(join(root, 'cp'), `#!/bin/sh
if [ "$3" = "$NAMED" ] && [ ! -e saved ]; then
  mv -- "$NAMED" saved && ln -s hidden.dx "$NAMED" || exit 1
  command -p cp "$@"
  result=$?
  mv -f saved "$NAMED"
  exit "$result"
fi
exec "$REAL_CP" "$@"
`, {mode: 0o755, flag: 'wx'})
  const copy = spawnSync('bash', ['-c', 'type -P cp'], {encoding: 'utf8'})
  const race = spawnSync(dx, ['select', ...flags, '--stdio', name], {
    cwd: root, env: {...env, NAMED: name, REAL_CP: copy.stdout.trim()}, input: query + '\n', encoding: 'utf8',
  })
  assert.equal(race.status, 0, race.stderr)
  assert.deepEqual(JSON.parse(race.stdout), {ok: false, diagnostic: 'Cannot read ' + name})
  rmSync(join(root, 'cp'))
  const bare = spawnSync(dx, ['select', '--stdio', name],
    {cwd: root, env, input: ' '.repeat(4100) + query, encoding: 'utf8'})
  assert.equal(bare.status, 0, bare.stderr)
  assert.deepEqual(JSON.parse(bare.stdout).matches.map(hit => hit.text), ['(read end)'])
  rmSync(root, {recursive: true, force: true})
}

// Exercise the direct reader alongside the launcher checks in tests/commands/tree-tools.sh.
try {
  await checkFileSession()
  writeFileSync(path, '(f [g]) (f {k 1}) (f ("text")) (f ((nested))) (f []) (f "g") (f (🙂))')
  {
    const calls = []
    const traced = {...session, document(label, source, options) {
      calls.push(label)
      return session.document(label, source, options)
    }}
    const result = []
    run(['--forms', '(inside (file "code.dx") (form f) (atom g))', path], traced, line => result.push(line))
    assert.deepEqual(calls, [path])
    assert.deepEqual(result, ['g'])
  }
  const src = [
    '; (fn f (g x))',
    '(fn (f T) [(x T)] T',
    '  (do "(g 🙂)" (g (g x))))',
    '(fn/private h [] i32/T (g 1))',
    '',
  ].join('\r\n')
  writeFileSync(path, src)
  const link = join(dir, 'link.dx')
  symlinkSync(path, link)
  assert.throws(() => run(['--write', '(replace (atom g) z)', link], session), /link/)
  checkReplacementPermissions()
} finally {
  rmSync(dir, {recursive: true, force: true})
}
