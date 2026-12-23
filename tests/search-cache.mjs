// Exercise real builds without mutating the working compiler or its cache.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {closeSync, openSync, constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {promisify} from 'node:util'
import {copyForEdits} from './editable-copy.mjs'

// Exercise the default cache of the disposable checkout.
delete process.env.DX_CACHE_DIR
const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx search cache '))
const dx = join(work, 'dx')
const compiler = process.env.DX_COMPILER
const cache = join(work, '_build', 'dx-run-v1')
const args = ['search', 'needle', 'tree']
const options = {cwd: work, encoding: 'utf8'}
const expected = 'tree/file:1:needle\n'
const run = () => execFileSync(dx, args, options)

// Start both matchers with an empty cache and no JavaScript host.
function checkColdTools(entry, env) {
  if (process.arch !== 'x64' || spawnSync('bash', ['-c', 'type -P wasm-tools']).status !== 0) return
  const input = '(fn needle [] unit/T ())\n'
  const cold = (args, cache) => spawnSync(entry, args, {...options, input, env: {...env, DX_CACHE_DIR: cache}})
  const search = ['search', 'needle', '-']
  const cache = mkdtempSync(join(work, 'cold search '))
  const stdin = join(cache, 'stdin')
  writeFileSync(stdin, input, {flag: 'wx'})
  function rejected(diagnostic) {
    const fd = openSync(stdin, 'r')
    try {
      const result = spawnSync(entry, search, {...options, stdio: [fd, 'pipe', 'pipe'], env: {...env, DX_CACHE_DIR: cache}})
      assert.equal(result.status, 2, result.stderr)
      assert.match(result.stderr, diagnostic)
      assert.equal(result.stdout, '')
      assert.equal(readFileSync(fd, 'utf8'), input)
    } finally {
      closeSync(fd)
    }
  }
  function line(number) {
    const result = cold(search, cache)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, '-:' + number + ':' + input)
  }
  const pipeline = join(work, 'compiler/pipeline.dx')
  const source = readFileSync(pipeline, 'utf8')
  utimesSync(pipeline, 1, 1)
  line(1)
  // A same-size edit late in the proof must invalidate the tool even with restored timestamps.
  try {
    assert.ok(source.startsWith('('))
    writeFileSync(pipeline, ')' + source.slice(1))
    utimesSync(pipeline, 1, 1)
    rejected(/pipeline\.dx/)
  } finally {
    writeFileSync(pipeline, source)
  }
  line(1)
  const tool = join(work, 'tools/search.dx')
  const original = readFileSync(tool, 'utf8')
  try {
    writeFileSync(tool, original.replace('start start 1 0', 'start start 2 0'))
    utimesSync(tool, 1, 1)
    line(2)
    writeFileSync(tool, '(')
    utimesSync(tool, 1, 1)
    rejected(/search\.dx/)
  } finally {
    writeFileSync(tool, original)
  }
  line(1)
  // A worker can print all the expected bytes and still report failure.
  const bin = mkdtempSync(join(work, 'failed checksum '))
  const sum = execFileSync('bash', ['-c', 'type -P sha256sum'], {encoding: 'utf8', env}).trim()
  writeFileSync(join(bin, 'sha256sum'), `#!/bin/sh
"$SUM" "$@" || exit 1
for path do
  if [ "$path" = "$FAIL_INPUT" ]; then exit 1; fi
done
`, {flag: 'wx', mode: 0o755})
  const runtime = execFileSync('bash', ['-c', 'type -P wasmtime'], {encoding: 'utf8', env}).trim()
  writeFileSync(join(bin, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" --entry lookup.dx build ") echo 'uncached build' >&2; exit 1 ;;
esac
exec "$RUNTIME" "$@"
`, {flag: 'wx', mode: 0o755})
  for (const file of [join(work, 'lib/dx.wasm'), tool, pipeline]) {
    const failed = spawnSync(entry, search, {...options, input,
      env: {...env, DX_CACHE_DIR: cache, PATH: bin + ':' + env.PATH, SUM: sum, FAIL_INPUT: file, RUNTIME: runtime}})
    assert.equal(failed.status, 2, failed.stderr)
    assert.match(failed.stderr, /uncached build/)
    assert.equal(failed.stdout, '')
  }
  // A warm formatter still executes Wasmtime but needs no host reader or compiler.
  const preview = mkdtempSync(join(work, 'cold format '))
  const format = ['fmt', '--check', '-']
  const first = cold(format, preview)
  assert.equal(first.status, 0, first.stderr)
  const engine = mkdtempSync(join(work, 'format runtime '))
  writeFileSync(join(engine, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" check <stdin> "|*" needle - "|*" forms (form fn needle) - ") exec "$RUNTIME" "$@" ;;
  *) echo 'unexpected compiler launch' >&2; exit 92 ;;
esac
`, {flag: 'wx', mode: 0o755})
  const second = spawnSync(entry, format, {...options, input: '(do\n1)', env: {...env,
    DX_CACHE_DIR: preview, RUNTIME: runtime, PATH: engine + ':' + env.PATH}})
  assert.equal(second.status, 1, second.stderr)
  assert.equal(second.stderr, '<stdin>\n')
  // A selected command gets its own proof and must observe replacement of the compiler.
  const selected = join(work, 'selected.wasm')
  copyFileSync(compiler, selected, constants.COPYFILE_EXCL)
  const args = ['search', '--compiler', selected, 'needle', '-']
  const query = ['select', '--compiler', selected]
  const match = '(atom needle)'
  const form = '(form fn needle)'
  const select = (...args) => cold([...query, ...args], cache)
  const firstQuery = select('--forms', form, '-')
  assert.equal(firstQuery.status, 0, firstQuery.stderr)
  assert.equal(firstQuery.stdout, input)
  const cached = spawnSync(entry, [...query, '--forms', form, '-'], {...options, input, env: {...env,
    DX_CACHE_DIR: cache, RUNTIME: runtime, PATH: engine + ':' + env.PATH}})
  assert.equal(cached.status, 0, cached.stderr)
  assert.equal(cached.stdout, input)
  assert.equal(select('--spans', match, '-').stdout, '(span "-" 4 10)\n')
  assert.deepEqual(JSON.parse(select('--json', match, '-').stdout),
    {path: '-', line: 1, column: 5, start: 4, end: 10, text: 'needle'})
  assert.equal(select('--source', '(replace (atom needle) next)', '-').stdout, input.replace('needle', 'next'))
  const path = 'tree/file'
  // Exercise directory grants with and without an explicit compiler while Node is blocked.
  const roots = ['tree', 'tree', '-', 'tree']
  for (const flags of [[], ['--compiler', selected]]) {
    const list = cold(['select', ...flags, '--forms', '(file "file")', ...roots], cache)
    assert.equal(list.status, 0, list.stderr)
    assert.equal(list.stdout, '"tree/file"\n'.repeat(3))
  }
  const ordered = select(match, path, '-', path)
  assert.equal(ordered.status, 0, ordered.stderr)
  assert.equal(ordered.stdout, 'tree/file:1:1: needle\n-:1:5: needle\ntree/file:1:1: needle\n')
  const missing = select(match, path, 'absent.dx')
  assert.equal(missing.status, 2)
  assert.equal(missing.stdout, 'tree/file:1:1: needle\n')
  assert.match(missing.stderr, /absent\.dx/)
  assert.equal(select('(atom absent)', path, '-').status, 1)
  assert.equal(select('--forms', '(remove (atom needle))', '-').stderr, '--forms requires a read-only query\n')
  const built = cold(args, cache)
  assert.equal(built.status, 0, built.stderr)
  assert.equal(built.stdout, '-:1:' + input)
  const run = () => spawnSync(entry, args, {...options, input: 'first\nneedle', env: {...env,
    DX_CACHE_DIR: cache, RUNTIME: runtime, PATH: engine + ':' + env.PATH}})
  const reused = run()
  assert.equal(reused.status, 0, reused.stderr)
  assert.equal(reused.stdout, '-:2:needle\n')
  writeFileSync(selected, 'different compiler')
  const rejectedSelector = select('--forms', form, '-')
  assert.equal(rejectedSelector.status, 2, rejectedSelector.stderr)
  assert.equal(rejectedSelector.stdout, '')
  const stale = run()
  assert.equal(stale.status, 2, stale.stderr)
  assert.equal(stale.stdout, '')
  assert.match(stale.stderr, /unexpected compiler launch/)
  const result = cold(['select', '--forms', '(form fn needle)', '-'], mkdtempSync(join(work, 'cold select ')))
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, input)
}

// A hint miss must leave the canonical proof usable without Node.
function checkToolKey() {
  if (process.platform !== 'linux' || spawnSync('bash', ['-c', 'type -P sha256sum']).status !== 0) return
  const env = {...process.env, DX_COMPILER: ''}
  const entry = realpathSync(dx)
  const probe = ['search', 'needle', 'tree/file']
  const search = () => execFileSync(entry, probe, {...options, env})
  assert.equal(search(), expected)
  const hint = join(work, '_build', 'dx-run-v1', 'search.dx.key')
  const saved = readFileSync(hint, 'utf8')
  assert.match(saved, /^[0-9a-f]{64} /)
  const bin = mkdtempSync(join(work, 'no host '))
  writeFileSync(join(bin, 'node'), `#!/bin/sh
exit 91
`, {flag: 'wx', mode: 0o755})
  env.PATH = bin + ':' + env.PATH
  checkColdTools(entry, env)
  assert.equal(search(), expected)
  const session = ['search', '--stdio', 'tree', '--', 'file']
  assert.equal(execFileSync(entry, session, {...options, env, input: 'needle\nmissing\n'}),
    '{"ok":true,"matches":["tree/file:1:needle"]}\n{"ok":true,"matches":[]}\n')
  writeFileSync(hint, '0'.repeat(64) + saved.slice(64))
  assert.equal(search(), expected)
  // An uppercase key names a different cache file even with nocasematch enabled.
  writeFileSync(hint, saved.slice(0, 64).toUpperCase() + saved.slice(64))
  assert.equal(execFileSync('bash', ['-O', 'nocasematch', entry, ...probe], {...options, env}), expected)
}

async function checkModules(warm) {
  const entry = join(work, 'sample.dx')
  const source = `(module/exports explicit)
(fn a [] i32/T 1)
(fn b [] i32/T 2)
(fn main [] unit/T ())
(export "first" a)
`
  writeFileSync(entry, source, {flag: 'wx'})
  const {compileStandalone, toolModule} = await import(pathToFileURL(join(work, 'tools/standalone.mjs')))
  const verify = () => {
    for (const names of [undefined, ['a', 'b'], ['b', 'a'], ['a']]) {
      const module = toolModule(compiler, entry, names)
      assert.deepEqual(WebAssembly.Module.exports(module).map(item => item.name), names ?? ['first'])
    }
  }
  verify()
  const build = ['build', 'sample.dx']
  execFileSync(dx, build, options)
  const wasm = readFileSync(join(work, 'sample.wasm'))
  assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).some(item => item.name === '_start'))
  const path = process.env.PATH
  try {
    process.env.PATH = warm.env.PATH
    verify()
    execFileSync(dx, build, warm)
    assert.deepEqual(readFileSync(join(work, 'sample.wasm')), wasm)
  } finally {
    process.env.PATH = path
  }

  // Exercise the reader module cache independently of the launcher's WASI command cache.
  const reader = file => [join(work, 'tools/select.mjs'), '--compiler', file, '(form fn a)', 'sample.dx']
  const select = reader(compiler)
  assert.equal(execFileSync(process.execPath, select, options), 'sample.dx:2:1: (fn a [] i32/T 1)\n')
  writeFileSync(entry, '(fn a [] i32/T 42)\n')
  const selected = 'sample.dx:1:1: (fn a [] i32/T 42)\n'
  assert.equal(execFileSync(process.execPath, select, warm), selected)

  // An explicit seed can reuse the selected reader when the bundled seed is byte-identical.
  mkdirSync(join(work, 'lib'))
  const seed = join(work, 'lib/dx.wasm')
  const seeded = reader(seed)
  writeFileSync(seed, readFileSync(compiler), {flag: 'wx'})
  checkToolKey()
  assert.equal(execFileSync(process.execPath, seeded, warm), selected)
  // A small command replays a real reader build without another full compiler startup.
  const report = compileStandalone(compiler, join(work, 'tools/span.dx'), 'module-inputs')
  const replay = join(work, 'replay.dx')
  writeFileSync(replay, `(import std/cli) (fn main [] unit/T (cli/print ${JSON.stringify(report.toString())}))`, {flag: 'wx'})
  writeFileSync(seed, compileStandalone(compiler, replay, 'build'))
  assert.match(spawnSync(process.execPath, seeded, warm).stderr, /compiler invoked/)
  assert.equal(execFileSync(process.execPath, seeded, options), selected)
  assert.equal(execFileSync(process.execPath, select, warm), selected)
  assert.equal(execFileSync(process.execPath, seeded, warm), selected)

  for (const file of ['tools/span.dx', 'tools/selector-command.dx', 'std/reader.dx', 'std/selector.dx', 'std/selector-input.dx', 'std/sexp.dx']) {
    const input = join(work, file)
    const original = readFileSync(input)
    writeFileSync(input, Buffer.concat([original, Buffer.from('\n; changed\n')]))
    for (const args of [select, seeded]) {
      const result = spawnSync(process.execPath, args, warm)
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /compiler invoked/)
    }
    writeFileSync(input, original)
  }
}

function edit(file, before, after, check) {
  const path = join(work, file)
  const original = readFileSync(path, 'utf8')
  assert.ok(before && original.includes(before), `Missing edit in ${file}: ${before}`)
  writeFileSync(path, original.replace(before, after))
  check()
  writeFileSync(path, original)
  assert.equal(run(), expected)
}
try {
  copyFileSync(join(root, 'dx'), dx, constants.COPYFILE_EXCL)
  copyForEdits(join(root, 'std'), join(work, 'std'), ['text.dx', 'reader.dx', 'selector.dx', 'selector-input.dx', 'sexp.dx'])
  copyForEdits(join(root, 'tools'), join(work, 'tools'), ['search.dx', 'repository-path.dx', 'span.dx', 'selector-command.dx'])
  copyForEdits(join(root, 'compiler'), join(work, 'compiler'), ['pipeline.dx'])
  mkdirSync(join(work, 'tree'))
  for (const name of ['file', '.hidden', '_build']) writeFileSync(join(work, 'tree', name), 'needle')
  assert.equal(run(), expected)
  edit('tools/search.dx', 'start start 1 0', 'start start 2 0', () => {
    assert.equal(run(), 'tree/file:2:needle\n')
  })
  edit('tools/repository-path.dx', '"_build"', '"_other"', () => {
    assert.equal(run(), 'tree/_build:1:needle\n' + expected)
  })
  // Locate the public predicate independently of its private search helpers.
  const prefix = execFileSync(dx, ['select', '--forms', '(form fn starts-with)', 'std/text.dx'], options).trimEnd()
  edit('std/text.dx', prefix, '(fn starts-with [(s text/T) (p text/T)] bool/T false)', () => {
    assert.equal(run(), 'tree/.hidden:1:needle\n' + expected)
  })
  assert.equal(run(), expected)
  const bin = join(work, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" needle directory tree ") exec "$RUNTIME" "$@" ;;
  *) echo "compiler invoked" >&2; exit 1 ;;
esac
`, {flag: 'wx', mode: 0o755})
  const runtime = execFileSync('bash', ['-c', 'type -P wasmtime'], {encoding: 'utf8'}).trim()
  const warm = {...options, env: {...process.env, RUNTIME: runtime, PATH: bin + ':' + process.env.PATH}}
  const verified = process.platform === 'linux' && process.arch === 'x64' &&
    spawnSync('bash', ['-c', 'type -P sha256sum wasm-tools']).status === 0
  edit('tree/file', 'needle', 'another needle', () => {
    assert.equal(execFileSync(dx, args, verified ? warm : options), 'tree/file:1:another needle\n')
  })
  const other = join(work, 'other.wasm')
  writeFileSync(other, 'different compiler', {flag: 'wx'})
  const result = spawnSync(dx, args, {...warm, env: {...warm.env, DX_COMPILER: other}})
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /compiler invoked/)
  await checkModules(warm)
  rmSync(join(work, '_build'), {recursive: true})
  const launches = await Promise.all(Array.from({length: 3}, () => promisify(execFile)(dx, args, options)))
  for (const {stdout} of launches) assert.equal(stdout, expected)
  if (verified) {
    const files = readdirSync(cache).filter(name => name.endsWith('.wasm'))
    assert.equal(files.length, 1)
    writeFileSync(join(cache, files[0]), 'broken')
    assert.equal(run(), expected)
  }
  writeFileSync(join(work, 'lib/dx.wasm'), readFileSync(compiler))
  const moduleUrl = pathToFileURL(join(work, 'tools/test-discovery.mjs')).href
  const prepared = (wanted, env) => {
    const script = `import {preparedDiscovery} from ${JSON.stringify(moduleUrl)}
      if (Boolean(preparedDiscovery()) !== ${wanted}) throw Error('wrong discovery cache state')`
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {...options, env})
  }
  prepared(false, warm.env)
  execFileSync(process.execPath, ['tools/seed.mjs', '--prepare'], options)
  prepared(true, warm.env)
  const helper = join(work, 'tools/repository-path.dx')
  const original = readFileSync(helper, 'utf8')
  assert.match(original, /"_build"/)
  writeFileSync(helper, original.replace('"_build"', '"_other"'))
  utimesSync(helper, 1, 1)
  prepared(false, warm.env)
  writeFileSync(helper, original)
  prepared(true, warm.env)
  const suite = 'tree/example.test.dx'
  writeFileSync(join(work, suite), '(test "prepared discovery" true)', {flag: 'wx'})
  const test = ['test', '--list', 'tree']
  const listing = execFileSync(dx, test, options)
  assert.equal(execFileSync(dx, test, warm), listing)
} finally {
  rmSync(work, {recursive: true, force: true})
}
