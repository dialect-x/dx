// Exercise the executable path, including fallback when optional tools fail.
import './reference.mjs'
import {cacheDir} from '../tools/cache-dir.mjs'
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx warm cache 🙂-'))
const entry = join(work, 'main.dx')
const leaf = join(work, 'leaf.dx')
const hash = value => createHash('sha256').update(value).digest('hex')
const record = join(cacheDir, 'dx-commands-v1', hash(entry) + '.json')
const assembly = record + '.wasm'
const env = {...process.env, DX_RUN_SAMPLE: 'granted'}
const literal = '--env=unchanged * 🙂'
const invoke = (...flags) => execFileSync(join(root, 'dx'), ['run', ...flags, entry, literal], {env, cwd: work, encoding: 'utf8', stdio: 'pipe'})
const build = format => {
  const path = join(work, 'output.' + format)
  execFileSync(join(root, 'dx'), ['build', entry, '--format', format, '-o', path], {env, cwd: work, stdio: 'pipe', timeout: 30000})
  const bytes = readFileSync(path)
  unlinkSync(path)
  return bytes
}
const shim = (tool, code) => writeFileSync(join(work, tool), '#!/bin/sh\n' + code + '\n', {mode: 0o755})
const update = text => writeFileSync(leaf, '(fn message [] text/T "' + text + '")')
try {
  writeFileSync(entry, `(import std/cli)
(import std/option)
(import wrapper)
(fn main [] unit/T
  (do (cli/println (wrapper/message))
    (cli/println (option/value-or (cli/env "DX_RUN_SAMPLE") "hidden"))
    (cli/println (array/get (cli/args) 0))))`)
  writeFileSync(join(work, 'wrapper.dx'), '(import leaf) (fn message [] text/T (leaf/message))')
  update('first')
  // Whole seconds survive a round trip through utimes without precision loss.
  const timestamp = Math.floor(Date.now() / 1000)
  for (const path of [entry, leaf]) utimesSync(path, timestamp, timestamp)
  const expected = (msg, grant = 'hidden') => msg + '\n' + grant + '\n' + literal + '\n'
  assert.equal(invoke(), expected('first'))
  const supportsFastPath = spawnSync('jq', ['-n', 'empty | stderr']).status === 0 &&
    spawnSync('sha256sum', ['--strict', '--status', '--check'], {input: hash(readFileSync(entry)) + '  ' + entry + '\n'}).status === 0
  // Establish the Node outputs independently of the fast path.
  const assembled = supportsFastPath && spawnSync('wasm-tools', ['--version']).status === 0
  env.PATH = work + ':' + env.PATH
  shim('jq', 'exit 1')
  const wat = build('wat')
  const wasm = assembled && build('wasm')
  unlinkSync(join(work, 'jq'))
  if (assembled) {
    // Source maps select the compiler from Node.
    // The next ordinary run must still hit the same record with Node disabled.
    const compiler = JSON.parse(readFileSync(record)).compiler
    execFileSync(join(root, 'dx'), ['build', entry, '--source-map', '-o', join(work, 'mapped.wasm')],
      {env, cwd: work, stdio: 'pipe', timeout: 30000})
    assert.equal(JSON.parse(readFileSync(record)).compiler, compiler)
  }
  if (supportsFastPath) shim('node', 'exit 71')
  assert.equal(invoke('--env', 'DX_RUN_SAMPLE'), expected('first', 'granted'))
  assert.equal(invoke(), expected('first'))
  if (supportsFastPath) {
    assert.deepEqual(build('wat'), wat)
    if (assembled) assert.deepEqual(build('wasm'), wasm)
    // A standard Moon reply needs only the record parser.
    // A different JSON layout must still work without restarting the Node launcher.
    const result = execFileSync('moon', ['run', 'src/cmd/dx', '--target', 'wasm-gc', '--release',
      '--build-only', '--quiet'], {cwd: root, encoding: 'utf8'})
    const artifact = JSON.parse(result).artifacts_path[0]
    const predicted = join(root, '_build/wasm-gc/release/build/cmd/dx/dx.wasm')
    env.DX_TEST_JQ = execFileSync('sh', ['-c', 'command -v jq'], {encoding: 'utf8'}).trim()
    shim('jq', 'printf . >> parses; exec "$DX_TEST_JQ" "$@"')
    shim('moon', 'printf "%s" "$DX_TEST_REPLY"')
    if (artifact === predicted && !/["\\]/.test(predicted)) {
      env.DX_TEST_REPLY = JSON.stringify({artifacts_path: [artifact]})
      assert.equal(invoke(), expected('first'))
      assert.equal(readFileSync(join(work, 'parses'), 'utf8'), '.')
      unlinkSync(join(work, 'parses'))
    }
    env.DX_TEST_REPLY = JSON.stringify({artifacts_path: [artifact]}, null, 2)
    assert.equal(invoke(), expected('first'))
    assert.equal(readFileSync(join(work, 'parses'), 'utf8'), '..')
    // A run and a build may read the same record at the same time.
    const launch = promisify(execFile)
    const options = {cwd: work, env, encoding: 'utf8', timeout: 30000}
    const output = join(work, 'parallel.wat')
    const [ran] = await Promise.all([
      launch(join(root, 'dx'), ['run', entry, literal], options),
      launch(join(root, 'dx'), ['build', entry, '--format', 'wat', '-o', output], options)
    ])
    assert.equal(ran.stdout, expected('first'))
    assert.deepEqual(readFileSync(output), wat)
    // Drain the entire reply before waiting even when it exceeds a pipe buffer.
    shim('moon', 'printf "%131072s%s" "" "$DX_TEST_REPLY"')
    assert.deepEqual(build('wat'), wat)
    // A successful-looking reply cannot override a failed build.
    shim('moon', 'printf "%s" "$DX_TEST_REPLY"; exit 72')
    assert.throws(() => build('wat'), error => error.status === 72)
    if (assembled) {
      // Hold Moon until assembly starts.
      // Only a matching compiler may expose assembler diagnostics, and neither failure may replace output.
      env.DX_TEST_STARTED = join(work, 'started')
      const target = join(work, 'output.wasm')
      writeFileSync(target, 'previous')
      shim('wasm-tools', `touch "$DX_TEST_STARTED"
echo candidate
echo diagnostic >&2
exit 74`)
      shim('moon', `i=0
until [ -f "$DX_TEST_STARTED" ]; do
  i=$((i+1))
  [ "$i" -lt 500 ] || exit 73
  sleep 0.01
done
printf "%s" "$DX_TEST_REPLY"
exit "$DX_TEST_STATUS"`)
      for (const failed of [true, false]) {
        env.DX_TEST_STATUS = failed ? '72' : '0'
        assert.throws(() => build('wasm'), error =>
          error.status === (failed ? 72 : 74) &&
          String(error.stdout) === (failed ? '' : 'candidate\n') &&
          String(error.stderr) === (failed ? '' : 'diagnostic\n'))
        assert.equal(readFileSync(target, 'utf8'), 'previous')
        unlinkSync(env.DX_TEST_STARTED)
      }
      unlinkSync(join(work, 'wasm-tools'))
      unlinkSync(target)
    }
    unlinkSync(join(work, 'moon'))
    unlinkSync(join(work, 'jq'))
  }
  if (assembled) {
    const cached = readFileSync(assembly)
    const split = cached.indexOf(10)
    const bytes = cached.subarray(split + 1)
    assert.equal(bytes.readUInt32LE(), 0x6d736100)
    assert.equal(cached.toString('utf8', 0, split), JSON.parse(readFileSync(record)).digest + ' ' + hash(bytes))
    // No assembler invocation on a hit.
    // A damaged copy falls back to WAT.
    const engine = execFileSync('sh', ['-c', 'command -v wasmtime'], {encoding: 'utf8'}).trim()
    env.DX_TEST_ENGINE = engine
    shim('wasmtime', 'printf "%s" "$4" > module-path; exec "$DX_TEST_ENGINE" "$@"')
    shim('wasm-tools', 'touch attempted; exit 70')
    assert.equal(invoke(), expected('first'))
    assert.ok(readFileSync(join(work, 'module-path'), 'utf8').endsWith('/command.wasm'))
    assert.throws(() => statSync(join(work, 'attempted')), {code: 'ENOENT'})
    writeFileSync(assembly, cached.subarray(0, -1))
    assert.equal(invoke(), expected('first'))
    statSync(join(work, 'attempted'))
    assert.ok(readFileSync(join(work, 'module-path'), 'utf8').endsWith('/command.wat'))
    unlinkSync(join(work, 'wasmtime'))
    unlinkSync(join(work, 'wasm-tools'))
    assert.equal(invoke(), expected('first'))
    assert.deepEqual(readFileSync(assembly), cached)
  }
  shim('moon', 'echo "build failed" >&2; exit 72')
  assert.throws(invoke, error => error.status === 72 && error.stderr.includes('build failed') && !error.stdout.length)
  unlinkSync(join(work, 'moon'))
  if (supportsFastPath) unlinkSync(join(work, 'node'))
  shim('jq', 'exit 1')
  assert.equal(invoke(), expected('first'))
  unlinkSync(join(work, 'jq'))
  update('other')
  utimesSync(leaf, timestamp, timestamp)
  assert.equal(invoke(), expected('other'))
  // The first edited launch replaces the WAT record.
  // The following hit must reject the still-valid assembly for the previous revision.
  assert.equal(invoke(), expected('other'))
  // A same-size edit with a restored timestamp must also invalidate the entry.
  const source = readFileSync(entry, 'utf8')
  writeFileSync(entry, source.replace('"hidden"', '"masked"'))
  utimesSync(entry, timestamp, timestamp)
  assert.equal(invoke(), expected('other', 'masked'))
  assert.equal(invoke(), expected('other', 'masked'))
  writeFileSync(entry, source)
  utimesSync(entry, timestamp, timestamp)
  assert.equal(invoke(), expected('other'))
  for (const change of [
    data => ({...data, wat: '(module)'}),
    data => ({...data, compiler: '0'.repeat(64), wat: '(module)', digest: hash('(module)')}),
    () => null
  ]) {
    const data = change(JSON.parse(readFileSync(record)))
    writeFileSync(record, data ? JSON.stringify(data) : '{')
    assert.equal(invoke(), expected('other'))
  }
  const withDefault = value => '(fn message [(s text/T :default "' + value + '")] text/T s)'
  writeFileSync(leaf, withDefault('alpha'))
  assert.equal(invoke(), expected('alpha'))
  writeFileSync(leaf, withDefault('bravo'))
  assert.equal(invoke(), expected('bravo'))
  writeFileSync(leaf, '(fn message [] text/T 42)')
  assert.throws(invoke, error => error.status === 1 && error.stderr.includes('function result expects text/T'))
  unlinkSync(leaf)
  assert.throws(invoke, error => error.status !== 0)
  // The assembled output ignores trap annotations, while the text output removes them.
  // The literal marker in the export name must survive.
  writeFileSync(entry, '(fn bad [] unit/T (trap)) (export "unreachable (;dx.trap 7 1;)" bad) (fn main [] unit/T ())')
  const traps = build('wat')
  assert.match(traps.toString(), /"unreachable \(;dx\.trap 7 1;\)"/)
  assert.equal(traps.toString().split('(;dx.trap ').length, 2)
  assert.deepEqual(build('wat'), traps)
  if (assembled) {
    const cached = build('wasm')
    shim('jq', 'exit 1')
    assert.deepEqual(build('wasm'), cached)
    unlinkSync(join(work, 'jq'))
  }
} finally {
  rmSync(work, {recursive: true, force: true})
  rmSync(assembly, {force: true})
  rmSync(record, {force: true})
  rmSync(record.replace(/\.json$/, '.build.json'), {force: true})
}
