import {checkCallbackEdits, checkImportEdits} from './session-edits.mjs'
import {compileStandalone} from '../tools/standalone.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed] = process.argv
if (flag !== '--compiler' || !seed || process.argv.length !== 4) {
  throw new Error('Usage: node tests/launcher.mjs --compiler FILE.wasm')
}
const repo = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx launcher '))
const checkout = join(work, 'checkout')
const dx = join(checkout, 'dx')
const app = join(work, 'app')
const provider = join(work, 'provider')
const bin = join(work, 'bin')
const compiler = join(work, 'trusted compiler.wasm')
const env = {PATH: bin, DX_COMPILER: compiler, HOME: work, GIT_CONFIG_NOSYSTEM: '1'}

function invoke(args, {status = 0, input, selected = compiler} = {}) {
  const result = spawnSync(dx, args, {cwd: app, input, encoding: 'utf8', env: {...env, DX_COMPILER: selected}})
  assert.equal(result.status, status, args.join(' ') + '\n' + result.stdout + result.stderr)
  if (status) assert.equal(result.stdout, '')
  else assert.equal(result.stderr, '')
  return status ? result.stderr : result.stdout
}

async function checkSession() {
  const child = spawn(dx, ['check', '--stdio', 'main.dx'], {cwd: app, env, timeout: 90000})
  const closed = once(child, 'close')
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
  let errors = ''
  child.stderr.on('data', chunk => { errors += chunk })
  async function request(line = 'check') {
    child.stdin.write(line + '\n')
    const {value, done} = await lines.next()
    assert.equal(done, false, 'checker exited early ' + errors)
    return JSON.parse(value)
  }
  async function compare(ok) {
    const diagnostic = invoke(['check', 'main.dx'], {status: ok ? 0 : 1}).trimEnd()
    assert.deepEqual(await request(), ok ? {ok} : {ok, diagnostic})
  }
  const dep = join(app, 'answer.dx')
  const original = readFileSync(dep)
  try {
    await compare(true)
    assert.deepEqual(await request('type 3 34'), {ok: true, type: '(-> i32/T)'})
    assert.deepEqual(await request('definition 3 34'), {ok: true, definition: dep + ':1:5'})
    assert.deepEqual(await request('type 99 1'), {ok: true, type: null})
    assert.equal((await request('type 0 1')).ok, false)
    writeFileSync(dep, '(fn get [] i32/T true)')
    assert.ok(invoke(['check', 'main.dx'], {status: 1}).startsWith(dep + ':1:'))
    await compare(false)
    rmSync(dep)
    await compare(false)
    writeFileSync(dep, '(fn get [] text/T "hello")', {flag: 'wx'})
    assert.deepEqual(await request('type 3 34'), {ok: true, type: '(-> text/T)'})
    writeFileSync(dep, original)
    const manifest = join(app, 'dx.lib')
    writeFileSync(manifest, 'invalid', {flag: 'wx'})
    await compare(false)
    rmSync(manifest)
    await compare(true)
    const entry = join(app, 'main.dx')
    const originalEntry = readFileSync(entry)
    const imported = join(app, 'dep.dx')
    writeFileSync(imported, '', {flag: 'wx'})
    await checkImportEdits(entry, imported, compare)
    await checkCallbackEdits(entry, imported, compare, request)
    rmSync(imported)
    writeFileSync(entry, originalEntry)
    await compare(true)
  } finally {
    child.stdin.end()
    const [status] = await closed
    assert.equal(status, 0, errors)
    assert.equal(errors, '')
  }
}

try {
  for (const dir of [checkout, app, provider, bin]) mkdirSync(dir)
  // Exercise the public launcher without MoonBit sources, installed packages or a warm build.
  for (const file of ['dx', 'compiler', 'std', 'tools']) {
    cpSync(join(repo, file), join(checkout, file), {recursive: true, errorOnExist: true, force: false})
  }
  cpSync(resolve(seed), compiler, {errorOnExist: true, force: false})
  for (const tool of ['bash', 'cp', 'git', 'mktemp', 'rm', 'wasmtime']) {
    const path = execFileSync('bash', ['-c', 'type -P "$1"', 'find', tool], {encoding: 'utf8'}).trim()
    symlinkSync(resolve(path), join(bin, tool))
  }
  symlinkSync(process.execPath, join(bin, 'node'))
  const write = (file, text) => writeFileSync(join(app, file), text, {flag: 'wx'})
  write('dx.wasm', 'a project file is not a compiler')
  write('answer.dx', '(fn get [] i32/T 42)\n')
  write('original.dx', '(fn answer [] i32/T 42)\n')
  write('answer.wasm', compileStandalone(compiler, join(app, 'original.dx'), 'module'))
  const recovery = join(checkout, 'tools/wasm-to-dx.mjs')
  const recovered = execFileSync(process.execPath, [recovery, '--compiler', compiler, 'answer.wasm', 'answer'],
    {cwd: app, env: {...env, DX_COMPILER: join(app, 'dx.wasm')}, encoding: 'utf8'})
  assert.match(recovered, /\(export "answer" /)
  write('recovered.dx', recovered)
  const rebuilt = compileStandalone(compiler, join(app, 'recovered.dx'), 'module')
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports.answer(), 42)
  const invalid = spawnSync(process.execPath, [recovery, 'answer.wasm'],
    {cwd: app, env: {...env, DX_COMPILER: 'dx.wasm'}, encoding: 'utf8'})
  assert.equal(invalid.status, 2)
  assert.match(invalid.stderr, /absolute path/)
  write('main.dx', '(import std/cli)\n(import answer)\n(fn main [] unit/T (cli/println (answer/get)))\n')
  write('answer.test.dx', '(import answer)\n(import std/bool)\n(test "answer" (bool/= (= (answer/get) 42) true))\n')
  invoke(['check', 'main.dx'])
  invoke(['build', 'main.dx'])
  assert.ok(WebAssembly.validate(readFileSync(join(app, 'main.wasm'))))
  assert.ok(!existsSync(join(checkout, '_build')))
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  // Wasmtime needs the WASI memory even if no dX instruction accesses it.
  write('exit-only.dx', '(import std/cli) (fn main [] unit/T (cli/exit 42))')
  assert.equal(invoke(['run', 'exit-only.dx'], {status: 42}), '')
  write('no-host.dx', '(import std/cli) (fn main [] unit/T (if false (cli/exit 1) ()))')
  invoke(['build', 'no-host.dx'])
  const noHost = new WebAssembly.Module(readFileSync(join(app, 'no-host.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(noHost), [])
  assert.deepEqual(WebAssembly.Module.exports(noHost), [{name: '_start', kind: 'function'}])
  write('continuation.dx', `(fn/private add [(x i32/T) (y i32/T)] i32/T (+ x y))
(fn main [] unit/T
  (let job (cont/bind (cont/new (ref/func add)) 40)
    (if (= (cont/resume job 2) 42) () (trap))))`)
  invoke(['build', 'continuation.dx'])
  assert.equal(invoke(['run', 'continuation.dx']), '')
  const wide = `(import std/pair)
(import std/i64 :as n)
(fn main [] unit/T
  (let product (n/mul-wide-unsigned (n/literal "-1") (n/literal "2"))
    (if (n/= (get product second) (n/literal "1")) () (trap))))`
  write('wide.dx', wide)
  invoke(['build', 'wide.dx'])
  assert.equal(invoke(['run', 'wide.dx']), '')
  assert.deepEqual(JSON.parse(invoke(['build', '--stdio', 'wide.dx', '-o', 'wide-session.wasm'],
    {input: 'build\n'})), {ok: true})
  assert.deepEqual(readFileSync(join(app, 'wide-session.wasm')), readFileSync(join(app, 'wide.wasm')))
  write('wide-clock.dx', '(import std/clock)\n' + wide.replace('() (trap)', '(do (clock/now) ()) (trap)'))
  assert.match(invoke(['run', 'wide-clock.dx'], {status: 1}), /requires --allow-clock/)
  write('pages.dx', `(memory heap i32/T 1 2 :page-size 1)
(fn main [] unit/T
  (do
    (if (= 1 (memory/grow heap 1)) () (trap))
    (memory/store-byte heap 1 42)
    (if (= 42 (memory/load-byte heap 1)) () (trap))))`)
  assert.equal(invoke(['run', 'pages.dx']), '')
  write('large.dx', `(import std/i64 :as word)
(memory heap word/T 1 2 :shared)
(fn main [] unit/T
  (let address (word/literal "0")
    (do
      (memory/atomic-store-i32 heap address 42)
      (if (= 42 (memory/atomic-load-i32 heap address)) () (trap)))))`)
  assert.equal(invoke(['run', 'large.dx']), '')
  // When Node cannot validate custom pages the fallback must still see the clock.
  write('page-clock.dx', `(import/memory heap "env" "bytes" 1 2 :page-size 1)
(import/table slots "env" "slots" funcref 0 2)
(import/global seed "env" "seed" i32/T)
(import/tag signal "env" "signal" [])
(import/fn now "wasi:clocks/monotonic-clock@0.2.0" "now" [] i64/T)
(fn main [] unit/T (do (now) ()))`)
  invoke(['build', 'page-clock.dx'])
  assert.match(invoke(['run', 'page-clock.dx'], {status: 1}), /requires --allow-clock/)
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  // A warm run needs no compiler process, but it must check the compiler and every source.
  const engine = join(bin, 'wasmtime')
  const wasmtime = realpathSync(engine)
  rmSync(engine)
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  assert.match(invoke(['test', '--list']), /answer\.test\.dx:3:/)
  assert.match(invoke(['test'], {selected: join(app, 'dx.wasm'), status: 1}), /wasmtime/)
  symlinkSync(wasmtime, engine)
  const standard = join(checkout, 'std/bool.dx')
  const original = readFileSync(standard)
  writeFileSync(standard, original + '\n(')
  assert.match(invoke(['test'], {status: 1}), /bool\.dx/)
  writeFileSync(standard, original)
  write('dx.lib', 'invalid')
  assert.match(invoke(['test'], {status: 1}), /dx\.lib/)
  writeFileSync(join(app, 'dx.lib'), '(library "sample")')
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  rmSync(engine)
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  symlinkSync(wasmtime, engine)
  rmSync(join(app, 'dx.lib'))
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  const dependency = join(app, 'answer.dx')
  const outside = join(work, 'outside.dx')
  cpSync(dependency, outside, {errorOnExist: true, force: false})
  rmSync(dependency)
  symlinkSync(outside, dependency)
  assert.match(invoke(['test'], {status: 1}), /answer\.dx/)
  rmSync(dependency)
  cpSync(outside, dependency, {errorOnExist: true, force: false})
  assert.equal(invoke(['type', 'main.dx', '3', '34']), '(-> i32/T)\n')
  assert.equal(invoke(['definition', 'main.dx', '3', '34']), join(app, 'answer.dx') + ':1:5\n')
  assert.equal(invoke(['search', '-l', 'answer/get', 'main.dx']), 'main.dx\n')
  assert.match(invoke(['select', '(form fn get)', 'answer.dx']), /answer.dx:1:1: \(fn get/)
  write('broken.dx', '(fn value [] i32/T 1\n')
  assert.equal(invoke(['fix', 'broken.dx']), '(fn value [] i32/T 1)\n')
  assert.equal(invoke(['locate', '0'], {input: '{"version":3,"sources":["answer.dx"],"mappings":"AAAA"}'}), 'answer.dx:1:1\n')

  const missing = join(work, 'missing.wasm')
  invoke(['check', '--compiler', compiler, 'main.dx'], {selected: missing})
  assert.match(invoke(['check', 'main.dx'], {selected: missing, status: 2}), /DX_COMPILER/)
  assert.match(invoke(['check', 'main.dx'], {selected: 'dx.wasm', status: 2}), /absolute path/)
  assert.match(invoke(['check', '--compiler', missing, 'main.dx'], {status: 2}), /--compiler/)
  await checkSession()
  const built = invoke(['build', '--stdio', 'main.dx', '-o', 'session.wasm'], {input: 'build\n'})
  assert.deepEqual(JSON.parse(built), {ok: true})
  assert.deepEqual(readFileSync(join(app, 'session.wasm')), readFileSync(join(app, 'main.wasm')))
  assert.match(invoke(['build', 'main.dx', '--format', 'wat'], {status: 1}), /requires wasm-tools/)
  const body = '    (do flag "🙂" (trap)))'
  write('fail.dx', ['(fn make [(flag bool/T)] (-> unit/T)', '  (lambda []', body + ')'].join('\r\n'))
  write('trap.dx', '(module/name "demo") (import fail) (fn main [] unit/T (let f (fail/make true) (f)))')
  invoke(['build', '--source-map', 'trap.dx', '-o', 'out #.wasm'])
  const mapped = readFileSync(join(app, 'out #.wasm'))
  const module = new WebAssembly.Module(mapped)
  assert.equal(WebAssembly.Module.customSections(module, 'name').length, 1)
  const [url] = WebAssembly.Module.customSections(module, 'sourceMappingURL')
  assert.equal(Buffer.from(url).subarray(1).toString(), 'out%20%23.wasm.map')
  const payload = JSON.parse(readFileSync(join(app, 'out #.wasm.map')))
  assert.equal(payload.file, 'out #.wasm')
  const trace = invoke(['run', '--source-map', 'trap.dx'], {status: 134})
  assert.match(trace, /demo!fail\/make\/lambda@\d+/)
  const offset = Number(/0: +(0x[0-9a-f]+) - /.exec(trace)[1])
  assert.equal(mapped[offset], 0)
  const map = new SourceMap(payload)
  const site = map.findEntry(0, offset)
  const column = body.indexOf('(trap)')
  assert.deepEqual([site.generatedColumn, site.originalSource, site.originalLine, site.originalColumn],
    [offset, 'fail.dx', 2, column])
  assert.equal(map.findEntry(0, offset + 1).originalColumn, body.indexOf('(do'))
  assert.ok(trace.includes('dX source locations\n  0: fail.dx:3:' + (column + 1) + '\n'), trace)
  invoke(['fmt', '--check', 'main.dx'], {selected: missing})

  const git = (...args) => execFileSync('git', ['-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
    '-c', 'core.hooksPath=/dev/null', ...args], {cwd: provider, env, encoding: 'utf8'}).trim()
  git('init', '-q')
  write('../provider/dx.lib', '(library "numbers" (expose math))')
  write('../provider/math.dx', '(fn get [] i32/T 7)')
  git('add', '.')
  git('commit', '-qm', 'Library')
  const commit = git('rev-parse', 'HEAD')
  write('dx.lib', '(library "app" (depend n (git "../provider" "' + commit + '")))')
  write('client.dx', '(import std/cli) (import n/math) (fn main [] unit/T (cli/println (math/get)))')
  assert.match(invoke(['fetch']), new RegExp(commit))
  rmSync(provider, {recursive: true})
  assert.equal(JSON.parse(invoke(['deps', '--json'])).libraries[1].git.commit, commit)
  assert.equal(invoke(['run', 'client.dx']), '7\n')
  assert.deepEqual(readdirSync(join(checkout, '_build')), ['dx-tests-v1'])
  console.log('Ordinary dX commands passed with DX_COMPILER and no MoonBit toolchain')
} finally {
  rmSync(work, {force: true, recursive: true})
}
