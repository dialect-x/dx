import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {bootstrapCache, bootstrapJobs, concurrentWasmJobs, runChecks, runPool} from './bootstrap-worker.mjs'
import {moduleExamples} from './application.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {copyForEdits} from './editable-copy.mjs'

const {values: {candidate, native, mutate, 'check-jobs': checkJobs, 'engine-cache': cache, 'native-wasm': nativeWasm, 'commands-only': commandsOnly,
  'shared-adapter': suppliedAdapter, 'keep-adapter': keepAdapter, 'save-command': saveCommand}, positionals} = parseArgs({
  allowPositionals: true, options: {
    candidate: {type: 'boolean'}, native: {type: 'boolean'}, mutate: {type: 'boolean'}, 'native-wasm': {type: 'boolean'}, 'commands-only': {type: 'boolean'},
    'shared-adapter': {type: 'string'}, 'check-jobs': {type: 'string'}, 'engine-cache': {type: 'string'}, 'keep-adapter': {type: 'string'}, 'save-command': {type: 'string'},
  },
})
const [seed, ...groups] = positionals
const outputs = [keepAdapter, saveCommand].filter(path => path !== undefined)
const includeNative = native || nativeWasm || commandsOnly
const jobs = bootstrapJobs(checkJobs)
const engine = bootstrapCache(cache)
if (!seed || outputs.includes('') || (native && nativeWasm) ||
    (mutate && !native && !commandsOnly) || (suppliedAdapter !== undefined && (!commandsOnly || !suppliedAdapter)) ||
    (commandsOnly ? candidate || native || nativeWasm || outputs.length : groups.length > 0)) {
  throw new Error('Usage: node tests/bootstrap.mjs SEED.wasm [--candidate] [--check-jobs N] [--engine-cache DIR] [--native [--mutate] | --native-wasm] [--keep-adapter FILE.wasm] [--save-command FILE.wasm] | COMPILER.wasm --commands-only [--shared-adapter FILE.wasm] [--mutate] [--check-jobs N] [--engine-cache DIR] [GROUP ...]')
}

if (new Set(outputs.map(path => resolve(path))).size !== outputs.length) {
  throw new Error('Choose distinct command and adapter outputs')
}
for (const path of outputs) {
  if (lstatSync(path, {throwIfNoEntry: false})) throw new Error('Output already exists: ' + path)
}

function timed(label, build) {
  const start = performance.now()
  build()
  console.log(label + ' ' + ((performance.now() - start) / 1000).toFixed(3) + 's')
}

// Compare against the in-memory API with no external commands on PATH.
// Keep the checkout switch synchronous and restore both settings even on source errors.
function buildInMemory(cwd, output, seed, adapter = false) {
  const directory = process.cwd()
  const path = process.env.PATH
  try {
    process.chdir(cwd)
    process.env.PATH = ''
    if (lstatSync(output, {throwIfNoEntry: false})) throw new Error('Output already exists: ' + output)
    const module = new WebAssembly.Module(readFileSync(seed))
    if (!isAdapter(module)) throw new Error('Expected an import-free in-memory compiler seed')
    const host = createCompiler(module, moduleSnapshot('std'))
    const sources = host.snapshot(moduleSnapshot('compiler'))
    const result = adapter ? sources.compile('compiler/adapter.dx') : sources.buildCommand('compiler/lookup.dx')
    if (result.error) throw new Error(result.error)
    const compiled = new WebAssembly.Module(result.bytes)
    if (adapter) assert.ok(isAdapter(compiled), 'Expected an import-free compiler module')
    else assert.ok(hasFunction(compiled, '_start'), 'Expected a WASI compiler command')
    writeFileSync(output, result.bytes, {flag: 'wx'})
  } finally {
    process.chdir(directory)
    if (path === undefined) delete process.env.PATH
    else process.env.PATH = path
  }
}

function hasFunction(module, name) {
  return WebAssembly.Module.exports(module).some(item => item.kind === 'function' && item.name === name)
}

function isAdapter(module) {
  return WebAssembly.Module.imports(module).length === 0 &&
    hasFunction(module, 'build-command') && hasFunction(module, 'compile-module')
}

const repo = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx clean bootstrap '))
async function verify() {
  const cwd = join(work, 'checkout')
  const bin = join(work, 'bin')
  const guides = '.claude/skills/dx/references'
  const hostChecks = new Set([
    'application', 'editor', 'frontend', 'propagation', 'in-memory', 'compile-snapshot', 'session-edits', 'compiler-tools', 'self-host-check', 'self-host-suite', 'rebuild',
  ].map(name => join(repo, 'tests', name + '.mjs')))
  hostChecks.add(join(repo, 'tests/scanner-corpus.json'))
  for (const file of ['effect.sh', 'effect-mutation.sh', 'effect-replay.sh', 'effect-environment.wast', 'effect-exchange.wast']) {
    hostChecks.add(join(repo, 'verify', file))
  }
  hostChecks.add(join(repo, 'bench/callback-input.sh'))
  hostChecks.add(join(repo, 'tools/offline/help.wasm'))
  hostChecks.add(join(repo, 'tests/leaf-corpus.json'))
  if (includeNative) {
    hostChecks.add(join(repo, 'tests/csv-reference.py'))
    hostChecks.add(join(repo, 'tests/decimal-reference.py'))
    hostChecks.add(join(repo, 'tests/command-groups.txt'))
    const manifest = join(repo, 'tests/command-inputs.txt')
    hostChecks.add(manifest)
    // Command fixtures include host assets whose extensions the source filter does not recognize.
    for (const line of readFileSync(manifest, 'utf8').trimEnd().split('\n')) {
      const [input] = line.split(' ')
      hostChecks.add(join(repo, input))
    }
    hostChecks.add(join(repo, 'tests/wasm-groups.txt'))
    // The Wasm runner and the V8 boundary checks share templates and case tables.
    const wasmFixtures = join(repo, 'tests/wasm')
    for (const name of readdirSync(wasmFixtures, {recursive: true})) {
      if (/\.(txt|was?t\.in)$/.test(name)) hostChecks.add(join(wasmFixtures, name))
    }
  }
  // Quoted data imports are source inputs to the self-hosted test suites.
  const fixtures = join(repo, 'tests/fixtures')
  for (const name of readdirSync(fixtures, {recursive: true})) {
    if (/\.(csv|json)$/.test(name)) hostChecks.add(join(fixtures, name))
  }
  mkdirSync(bin)
  mkdirSync(cwd)
  // Copy source inputs only, including local edits for pre-commit verification.
  const files = [
    'dx', 'install.sh', 'LICENSE', 'unicode-license.txt', 'AUTHORS.md', 'README.md',
    '.claude-plugin/marketplace.json', 'plugins/dx-language/plugin.json', 'plugins/dx-language/skills/dx/SKILL.md',
    'plugins/vscode/README.md',
    'docs/guide/cli.md', 'docs/guide/component.md', 'docs/guide/first-package.md', 'docs/guide/inspection.md', 'docs/guide/installation.md', 'docs/guide/library.md', 'docs/guide/method-effects.md',
    'docs/guide/package-updates.md', 'docs/guide/wasm.md', 'docs/spec/components.md',
    'releases/v0.15.0.md',
  ]
  if (includeNative) files.push('Cargo.toml', 'Cargo.lock', 'rustfmt.toml', 'releases/v0.5.0.md')
  for (const path of [...files, 'tools', 'compiler', 'std', 'support', 'examples', 'tests', 'verify', ...(includeNative ? ['bench', 'wit', 'host'] : []), guides]) {
    const options = {
      recursive: true, errorOnExist: true, force: false,
      filter: file => files.includes(path) || statSync(file).isDirectory() || file.endsWith('.dx') ||
        (['support', 'bench', 'verify'].includes(path) && basename(file) === 'dx.lock') ||
        file.endsWith('.md') || hostChecks.has(file) ||
        (path === 'tools' && /\.(mjs|sh|wat|txt)$/.test(file)) ||
        (includeNative && ['wit', 'support'].includes(path) && file.endsWith('.wit')) ||
        (includeNative && path === 'host' && (/\.(rs|wgsl|html|mjs|json)$/.test(file) || basename(file) === 'Cargo.toml')) ||
        (includeNative && ['tests', 'verify'].includes(path) && file.endsWith('.wast')) ||
        (includeNative && path === 'tests' && file.endsWith('.wat')) ||
        (includeNative && (path === 'tools' || path === 'tests') && /\.(bash|fish|zsh)$/.test(file)) ||
        (includeNative && ['tools', 'examples', 'host', 'tests'].includes(path) && /\.(c|h)$/.test(file)) ||
        (includeNative && (path === 'tests' || path === 'verify') && /\.(mjs|sh)$/.test(file)),
    }
    const source = join(repo, path)
    const target = join(cwd, path)
    if (path === 'compiler') copyForEdits(source, target, ['adapter.dx'], options.filter)
    else cpSync(source, target, options)
  }
  // Catch omitted inputs before building the compiler or starting any command groups.
  if (includeNative) {
    for (const file of hostChecks) {
      const input = relative(repo, file)
      assert.ok(existsSync(join(cwd, input)), 'Missing bootstrap input ' + input)
    }
  }
  // A missing library manifest can silently turn a package test into a loose file test.
  for (const root of ['support', 'examples', 'tests/fixtures/component']) {
    const packages = readdirSync(join(repo, root), {recursive: true})
    for (const name of packages.filter(name => basename(name) === 'lib.dx' || name.endsWith('.test.dx'))) {
      assert.ok(existsSync(join(cwd, root, name)), 'Missing bootstrap input ' + join(root, name))
    }
  }
  symlinkSync(process.execPath, join(bin, 'node'))
  function linkTool(tool, directory = bin) {
    const path = execFileSync('bash', ['-c', 'type -P "$1"', 'find', tool], {encoding: 'utf8'}).trim()
    symlinkSync(resolve(path), join(directory, tool))
  }
  for (const tool of ['bash', 'chmod', 'cp', 'mktemp', 'mv', 'rm', 'wasmtime']) linkTool(tool)
  // The macOS launcher publishes compiler output with Perl's rename.
  if (process.platform === 'darwin') linkTool('perl')
  const env = {HOME: work, PATH: bin, ...engine}
  function run(command, ...args) {
    execFileSync(command, args, {cwd, env, stdio: 'inherit'})
  }
  function rebuild(seedFile, name, fromAdapter = false) {
    const output = join(work, name + '.wasm')
    timed(name + ' command', () => {
      if (fromAdapter) buildInMemory(cwd, output, seedFile)
      else bootstrap('--command', output, seedFile)
    })
    return output
  }
  function install(compiler) {
    mkdirSync(join(cwd, 'lib'))
    writeFileSync(join(cwd, 'lib/dx.wasm'), readFileSync(compiler), {flag: 'wx'})
  }
  if (commandsOnly) {
    const compiler = resolve(seed)
    install(compiler)
    enableNative()
    return checkCommands(compiler, suppliedAdapter && resolve(suppliedAdapter))
  }
  const direct = includeNative && process.platform === 'linux' && process.arch === 'x64'
  const verified = join(work, 'verified compilers')
  const path = join(work, 'without node')
  mkdirSync(path)
  const required = ['bash', 'cp', 'link', 'mkdir', 'mktemp', 'rm', 'sed', 'wasmtime',
    process.platform === 'darwin' ? 'shasum' : 'sha256sum']
  if (direct) required.push('awk', 'cat', 'chmod', 'cmp', 'dirname', 'grep', 'ln', 'mkfifo', 'mv', 'od', 'wasm-tools')
  for (const tool of required) linkTool(tool, path)
  const shell = {cwd, env: {...env, PATH: path}, encoding: 'utf8'}
  const bootstrap = (...args) => execFileSync('bash', ['tools/bootstrap.sh', ...args], {...shell, stdio: 'inherit'})
  const input = resolve(seed)
  const command = WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(input)))
    .some(item => item.kind === 'function' && item.name === '_start')
  let compiler, standaloneSeed
  if (direct) {
    writeFileSync(join(path, 'curl'), '#!/bin/bash\necho damaged\n', {mode: 0o755, flag: 'wx'})
    const bad = spawnSync('bash', ['tools/bootstrap.sh', verified], shell)
    assert.equal(bad.status, 1, bad.stderr)
    assert.match(bad.stderr, /Compiler seed checksum mismatch/)
    assert.equal(existsSync(verified), false)
    // Only an adapter seed needs the in-memory host to produce the initial WASI command.
    const initial = command ? input : rebuild(input, 'first', true)
    timed('Native compiler pair', () => bootstrap(verified, initial))
    compiler = join(verified, 'dx.wasm')
    standaloneSeed = join(verified, 'adapter.wasm')
    // The directory build compares its second and third generations.
    // With an adapter seed, also compare the second generation counted from the original input.
    if (!command || candidate) {
      const previous = candidate ? input : join(work, 'second.wasm')
      if (!candidate) bootstrap('--command', previous, initial)
      assert.ok(readFileSync(previous).equals(readFileSync(compiler)), 'Compiler rebuild changed the Wasm bytes')
    }
    const conflict = spawnSync('bash', ['tools/bootstrap.sh', verified], shell)
    assert.equal(conflict.status, 1)
    assert.match(conflict.stderr, /Output already exists/)
  } else {
    const first = rebuild(input, 'first', !command)
    // An older seed may produce different bytes until the checkout's own emitter runs.
    const previous = candidate ? input : rebuild(first, 'second')
    compiler = candidate ? first : rebuild(previous, 'third')
    assert.ok(readFileSync(previous).equals(readFileSync(compiler)), 'Compiler rebuild changed the Wasm bytes')
    standaloneSeed = join(work, 'standalone-seed.wasm')
  }
  console.log('Compiler reproduced byte for byte')
  install(compiler)
  // Build from the clean tree before the test runner can populate any caches.
  const examples = ['examples', 'tests/fixtures/cli'].flatMap(root =>
    readdirSync(join(cwd, root)).filter(name => name.endsWith('.dx') && !name.endsWith('.test.dx'))
      .map(name => join(root, name))).sort()
  assert.equal(new Set(examples.map(file => basename(file))).size, examples.length, 'Duplicate example output name')
  const directory = join(work, 'examples')
  mkdirSync(directory)
  const adapter = join(work, 'adapter.wasm')
  const start = performance.now()
  async function build(name, command, ...args) {
    const child = spawn(command, args, {cwd, env, stdio: 'inherit'})
    const [code, signal] = await once(child, 'close')
    assert.equal(code, 0, `Building ${name} failed with ${signal ?? code}`)
  }
  async function buildExample(input) {
    const name = basename(input)
    const base = name.slice(0, -3)
    const output = join(directory, base + '.wasm')
    const flags = name === 'hello.dx' ? ['--source-map'] : moduleExamples.has(base) ? ['--module'] : []
    await build(name, './dx', 'build', ...flags, input, '-o', output)
    if (name === 'hello.dx') {
      const greeting = execFileSync('wasmtime', [output, 'bootstrap'], {cwd, env, encoding: 'utf8'})
      assert.equal(greeting, 'bootstrap\n')
    }
  }
  assert.ok(examples.includes('examples/hello.dx'))
  const warm = [() => buildExample('examples/hello.dx')]
  if (!direct) warm.push(async () => {
    const since = performance.now()
    const child = spawn('bash', ['tools/bootstrap.sh', '--module', standaloneSeed, compiler], {...shell, stdio: 'inherit'})
    const [code] = await once(child, 'close')
    assert.equal(code, 0, 'Portable adapter bootstrap failed')
    console.log('Command to adapter ' + ((performance.now() - since) / 1000).toFixed(3) + 's')
  })
  await runPool(warm, jobs, task => task())
  // Drain all readers before the failure test edits compiler/adapter.dx.
  const pending = examples.filter(input => input !== 'examples/hello.dx').map(input => () => buildExample(input))
  pending.unshift(() => build('launcher adapter', './dx', 'build', '--module', 'compiler/adapter.dx', '-o', adapter))
  if (direct) pending.unshift(async () => {
    const single = spawn('bash', ['tests/bootstrap-command.sh', compiler, standaloneSeed, join(verified, 'bootstrap.wasm')], {...shell, stdio: 'inherit'})
    const [status] = await once(single, 'close')
    assert.equal(status, 0, 'Single compiler bootstrap without Node failed')
  })
  await runPool(pending, jobs, task => task())
  if (direct) {
    // Exercise the same decoder without rebuilding both compilers for each bad frame.
    const unpack = join(work, 'unpack.wasm')
    const scratch = join(work, 'incomplete helpers')
    mkdirSync(scratch)
    const flags = ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y', '--dir', '.']
    writeFileSync(unpack, execFileSync('wasmtime', [...flags, compiler, '--std', '--entry',
      'tools/unpack-builds.dx', 'build'], {cwd, env}), {flag: 'wx'})
    const good = Buffer.from('8\n\0asm\x01\0\0\0')
    for (const [input, error] of [
      ['', /Invalid build frame/], ['08\n', /Invalid build frame/], ['-0\n', /Invalid build frame/],
      ['9999999999\n', /Invalid build frame/], ['9\nshort', /Truncated build/],
      ['1\nx', /Invalid Wasm/], ['-6\nfailed', /failed/],
      [Buffer.concat([good, good]), /Trailing build data/],
    ]) {
      const bad = spawnSync('wasmtime', [...flags, unpack, 'first.wasm', 'second.wasm'],
        {cwd: scratch, env, input: Buffer.concat([good, Buffer.from(input)]), encoding: 'utf8'})
      assert.equal(bad.status, 1, bad.stderr)
      assert.match(bad.stderr, error)
    }
    const packaged = join(work, 'packaged helpers')
    timed('Package helpers', () => execFileSync('bash', ['tools/distribute.sh', compiler, packaged], shell))
    const list = readFileSync(join(cwd, 'tools/eval-helpers.txt'), 'utf8').trimEnd().split('\n')
    assert.deepEqual(list, list.toSorted())
    const names = list.map(name => 'eval-' + name + '.wasm').sort()
    assert.deepEqual(readdirSync(verified).filter(name => name.startsWith('eval-')).sort(), names)
    for (const name of names) {
      const bytes = readFileSync(join(verified, name))
      assert.deepEqual(bytes, readFileSync(join(packaged, 'lib', name)), name)
      const helper = new WebAssembly.Module(bytes)
      assert.deepEqual(WebAssembly.Module.imports(helper).filter(entry => entry.module !== 'wasi_snapshot_preview1'),
        [{module: 'expr', name: 'value', kind: 'function'}])
    }
  }
  const workers = Math.min(jobs, pending.length)
  const elapsed = ((performance.now() - start) / 1000).toFixed(3)
  console.log(`Example and adapter builds with ${workers} ${workers === 1 ? 'worker' : 'workers'} ${elapsed}s`)
  run('node', 'tests/application.mjs', compiler, directory)
  console.log(`Built ${examples.length} examples`)
  // Exercise sibling imports without adding wasm-tools to the portable path.
  const ferry = join(work, 'ferry.wasm')
  run('./dx', 'build', '--workspace', '.', '--module', 'examples/dusk/ferry.dx', '-o', ferry)
  assert.ok(WebAssembly.validate(readFileSync(ferry)), 'Invalid ferry module')
  assert.ok(readFileSync(standaloneSeed).equals(readFileSync(adapter)), 'Bootstrap and launcher modules differ')
  const fromMemory = join(work, 'from-memory.wasm')
  const isolated = {cwd, env: {PATH: ''}, stdio: 'inherit'}
  assert.throws(() => buildInMemory(cwd, adapter, 'missing.wasm'), /Output already exists/)
  assert.throws(() => buildInMemory(cwd, fromMemory, 'missing.wasm'), /ENOENT/)
  const empty = join(work, 'empty.wasm')
  writeFileSync(empty, Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0), {flag: 'wx'})
  assert.throws(() => buildInMemory(cwd, fromMemory, empty), /Expected an import-free in-memory compiler seed/)
  assert.equal(existsSync(fromMemory), false)
  const next = join(work, 'next-adapter.wasm')
  const entry = join(cwd, 'compiler/adapter.dx')
  const original = readFileSync(entry)
  try {
    appendFileSync(entry, '\n(fn broken [] i32/T missing-bootstrap-name)\n')
    assert.throws(() => buildInMemory(cwd, next, adapter, true), /compiler\/adapter\.dx:\d+:\d+: unbound name 'missing-bootstrap-name'/)
    assert.equal(existsSync(next), false)
  } finally {
    writeFileSync(entry, original)
  }
  timed('Adapter to adapter', () => buildInMemory(cwd, next, adapter, true))
  assert.ok(readFileSync(next).equals(readFileSync(adapter)), 'In-memory compiler did not reproduce its own module')
  timed('Adapter to command', () => buildInMemory(cwd, fromMemory, next))
  assert.ok(readFileSync(fromMemory).equals(readFileSync(compiler)), 'In-memory seed changed the compiler command')
  const memoryCommand = join(work, 'memory.wasm')
  execFileSync(process.execPath, ['tests/in-memory.mjs', adapter, memoryCommand], isolated)
  const reference = join(work, 'hello.wasm')
  run('./dx', 'build', 'examples/hello.dx', '-o', reference)
  assert.ok(readFileSync(memoryCommand).equals(readFileSync(reference)), 'Command changed in memory')
  const greeting = execFileSync('wasmtime', [memoryCommand, 'in memory 🙂'], {cwd, env, encoding: 'utf8'})
  assert.equal(greeting, 'in memory 🙂\n')
  // Schedule the long suites first once the source mutation and compiler comparisons are complete.
  const checks = [
    ['discovery', 'node', 'tests/self-host-suite.mjs', compiler, join(work, 'suites')],
    ['dusk', './dx', 'test', '--workspace', '.', 'examples/dusk/harbor.dx'],
    ['documentation', './dx', 'test', '--markdown', 'README.md', guides, 'tests/fixtures/cli/in-range.dx', 'std/comment.dx'],
    ['tools', 'node', 'tests/compiler-tools.mjs', next, compiler],
    ['propagation', 'node', 'tests/propagation.mjs', next, compiler],
    ['editor', 'node', 'tests/editor.mjs', adapter, compiler],
    ['compile-snapshot', 'node', 'tests/compile-snapshot.mjs', adapter],
    ['frontend', 'node', 'tests/frontend.mjs', next],
  ]
  // Overlap Wasm only when it has at least as many slots as the portable suites.
  const overlap = includeNative ? concurrentWasmJobs(jobs, checks.length) : 0
  const portable = {...env}
  const wasm = ['tests/run-wasm.sh', '--compiler', compiler, '--jobs', String(overlap || jobs)]
  if (overlap) {
    enableNative()
    checks.push(['wasm', '/usr/bin/env', `PATH=${env.PATH}`, `WASMTIME_C_API=${env.WASMTIME_C_API}`, ...wasm])
  }
  await runChecks(checks, jobs, {cwd, env: portable, work})
  if (includeNative && !overlap) {
    enableNative()
    run(...wasm)
  }
  if (native) checkCommands(compiler, adapter)
  if (keepAdapter) {
    writeFileSync(keepAdapter, readFileSync(adapter), {flag: 'wx'})
    console.log('Saved verified adapter to ' + keepAdapter)
  }
  if (saveCommand) {
    writeFileSync(saveCommand, readFileSync(compiler), {flag: 'wx'})
    console.log('Saved verified command to ' + saveCommand)
  }

  function enableNative() {
    // Keep wasm-tools and the system toolchain outside the portable suites' PATH.
    const tools = join(work, 'native')
    mkdirSync(tools)
    linkTool('wasm-tools', tools)
    env.PATH += ':' + tools + ':/usr/bin:/bin'
    env.WASMTIME_C_API = resolve(process.env.WASMTIME_C_API ||
      join(process.env.XDG_DATA_HOME || join(process.env.HOME, '.local/share'), 'dx/wasmtime-v48.0.11'))
  }

  function checkCommands(compiler, shared) {
    // Nested homes can reuse an explicit engine cache or the one populated in this checkout.
    if (process.platform === 'linux') env.XDG_CACHE_HOME ??= join(work, '.cache')
    run('tests/commands.sh', '--compiler', compiler, '--native', '--timings', '--jobs', String(jobs),
      ...(shared ? ['--shared-adapter', shared] : []), ...(mutate ? ['--mutate'] : []), ...groups)
  }
}

try {
  await verify()
} finally {
  rmSync(work, {recursive: true, force: true})
}
