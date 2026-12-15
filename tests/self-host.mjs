import './reference.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {parseArgs} from 'node:util'
import {checkPhases} from './self-host-phases.mjs'
import {createCompilerSession, queryPosition} from '../tools/compiler-session.mjs'
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare} from './seed.mjs'
import {readFile} from '../tools/check-source.mjs'

const features = ['-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
const {values: {jobs: limit, timings, 'save-command': destination}} = parseArgs({options: {
  jobs: {type: 'string'}, timings: {type: 'boolean'}, 'save-command': {type: 'string'},
}})
const jobs = Number(limit ?? 1)
if (![1, 2, 3].includes(jobs) || destination === '' || (jobs > 1 && (destination || !process.env.DX_TEST_LOCK))) {
  throw new Error('Usage: node tests/self-host.mjs [--timings] [--save-command OUTPUT.wasm]')
}

function reportTime(name, start) {
  if (timings) console.error(`self-host ${name} ${((performance.now() - start) / 1000).toFixed(2)}s`)
}

async function timed(name, task) {
  const start = performance.now()
  try {
    return await task()
  } finally {
    reportTime(name, start)
  }
}

function phase(name, program, ...args) {
  return () => timed(name, async () => {
    const child = spawn(program, args, {stdio: 'inherit'})
    const [code, signal] = await once(child, 'close')
    if (code !== 0) throw new Error(`${name} failed (${signal ?? code})`)
  })
}

function rebuildCommand(cwd) {
  const bootstrap = join(cwd, 'bootstrap.wasm')
  execFileSync('./dx', ['build', 'compiler/lookup.dx', '-o', bootstrap])
  const command = join(cwd, 'lookup.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', command, bootstrap])
  const first = readFileSync(command)
  const rebuilt = join(cwd, 'rebuilt.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', rebuilt, command])
  const second = readFileSync(rebuilt)
  assert.equal(second.compare(first), 0, 'the standalone compiler changed its own command bytes')
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(second))
  assert.deepEqual(exports.map(item => item.name).sort(), ['_start', 'memory'])
  for (const input of ['(fn main [] i32/T 1)', '(fn main [(x i32/T)] unit/T ())']) {
    const bad = spawnSync('wasmtime', [...features, rebuilt, 'build'], {input, encoding: 'utf8'})
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, '')
    assert.match(bad.stderr, /a command requires \(fn main/)
  }
  console.log(`dX rebuilt its standalone WASI command byte for byte (${second.length} bytes)`)
  return rebuilt
}

function checkScripts(command, cwd) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  const script = join(cwd, 'external script')
  mkdirSync(script)
  const write = (name, source) => writeFileSync(join(script, name), source, {flag: 'wx'})
  write('local.dx', '(fn code [] i32/T 17)')
  write('main.dx', `(import local)
(import std/cli)
(fn main [] unit/T
  (do
    (match (cli/read-file-text "local.dx")
      ((Ok _) (trap))
      ((Err _) ()))
    (match (cli/args)
      ((:array arg) (cli/println arg))
      (_ (trap)))
    (match (cli/read-stdin-text)
      ((Ok input) (cli/println input))
      ((Err _) (trap)))
    (cli/exit (local/code))))`)
  function invoke(mode, args, expected) {
    const result = spawnSync(launcher, [mode, '--compiler', command, ...args],
      {cwd: script, input: 'stream', encoding: 'utf8'})
    assert.equal(result.status, expected, result.stderr)
    return result
  }
  write('transform.dx', `(import std/text)
(import std/cli)
(fn edit [(input text/T)] text/T :effects []
  (text/replace input "a" "b"))
(fn main [] unit/T (cli/print (edit "abc")))`)
  assert.equal(invoke('run', ['transform.dx'], 0).stdout, 'bbc')
  assert.equal(invoke('effects', ['transform.dx', 'edit'], 0).stdout, '(effects)\n')
  assert.equal(invoke('effects', ['transform.dx', 'missing'], 1).stdout, '')
  invoke('effects', ['transform.dx'], 2)
  const access = `(import/fn read "env" "read" [] i32/T)
(fn helper [] i32/T (read))
(fn run [] i32/T (helper))`
  write('access.dx', access)
  assert.equal(invoke('effects', ['access.dx', 'run'], 0).stdout,
    '(effects\n  (import/fn "env" "read" (path "run" "helper" "read")))\n')
  write('bounded.dx', access.replace('(helper)', ':effects [] (helper)'))
  assert.match(invoke('check', ['bounded.dx'], 1).stderr, /run -> helper -> read -> env\.read/)
  write('host.dx', `(import std/cli)
(fn helper [] text/T
  (match (cli/read-file-text "input") ((Ok s) s) (_ "")))
(fn edit [] text/T :effects [] (helper))
(fn main [] unit/T ())`)
  for (const mode of ['check', 'build']) {
    const failed = invoke(mode, ['host.dx'], 1)
    assert.match(failed.stderr, /host\.dx:4:20: cannot verify :effects \[\]: edit -> helper -> cli\/read-file-text .* -> wasi_snapshot_preview1\.path_open/)
  }
  const mapped = `(import std/array)
(import std/text)
(import std/cli)
(enum Mode (Change bool/T) (Keep))
(fn clean [(s text/T)] text/T (text/replace s "a" "b"))
(fn keep [(s text/T)] text/T s)
(fn edit [(items (array/T text/T)) (mode Mode) (flag bool/T)] (array/T text/T) :effects []
  (let transform (match mode
    ((Change active) :when active (let choose (if flag clean keep) choose))
    ((Change _) (do () keep))
    ((Keep) keep))
    (array/map items transform)))
(fn main [] unit/T
  (let items (array/literal _ "abc")
    (cli/print (text/format
      (array/get (edit items (variant _ Change true) true) 0)
      (array/get (edit items (variant _ Change true) false) 0)
      (array/get (edit items (variant _ Change false) true) 0)
      (array/get (edit items (variant _ Keep) true) 0)))))`
  write('mapped.dx', mapped)
  write('plain-map.dx', mapped.replace(' :effects []', ''))
  assert.equal(invoke('run', ['mapped.dx'], 0).stdout, 'bbcabcabcabc')
  for (const name of ['mapped', 'plain-map']) invoke('build', [name + '.dx'], 0)
  assert.deepEqual(readFileSync(join(script, 'mapped.wasm')), readFileSync(join(script, 'plain-map.wasm')))
  const constrained = `(fn/private invoke [(f (-> i32/T :effects []))] i32/T :effects [] (f))
(fn run [(n i32/T)] i32/T (invoke (lambda [] (+ n 1))))`
  write('constrained.dx', constrained)
  write('ordinary.dx', constrained.replaceAll(' :effects []', ''))
  write('alias.dx', constrained.replace('(invoke (lambda [] (+ n 1)))',
    '(let local invoke (apply local (lambda [] (+ n 1))))'))
  write('strengthened.dx', constrained.replaceAll(' :effects []', '').replace('(invoke (lambda [] (+ n 1)))',
    '(let (local (-> (-> i32/T :effects []) i32/T)) invoke (local (lambda [] (+ n 1))))'))
  for (const name of ['constrained', 'ordinary', 'alias', 'strengthened']) {
    invoke('build', ['--module', name + '.dx', '-o', name + '.wasm'], 0)
  }
  const constrainedBytes = readFileSync(join(script, 'constrained.wasm'))
  for (const name of ['ordinary', 'alias', 'strengthened']) {
    assert.deepEqual(constrainedBytes, readFileSync(join(script, name + '.wasm')))
  }
  const constrainedModule = new WebAssembly.Module(constrainedBytes)
  assert.equal(new WebAssembly.Instance(constrainedModule).exports.run(41), 42)
  // Trace construction, the condition and the single call separately.
  write('eager.dx', `(import/fn mark "env" "mark" [i32/T] i32/T)
(fn/private left [] i32/T (mark 4))
(fn/private right [] i32/T (mark 5))
(fn eager [(flag bool/T)] i32/T :effects [mark]
  (apply (select (do (mark 1) left) (do (mark 2) right) (do (mark 3) flag))))
(fn lazy [(flag bool/T)] i32/T :effects [mark]
  (apply (if (do (mark 3) flag) (do (mark 1) left) (do (mark 2) right))))
(fn discard [(flag bool/T)] i32/T :effects [mark]
  (do (select (do (mark 1) left) (do (mark 2) right) (do (mark 3) flag)) 0))`)
  invoke('build', ['--module', 'eager.dx', '-o', 'eager.wasm'], 0)
  const events = []
  const eagerModule = new WebAssembly.Module(readFileSync(join(script, 'eager.wasm')))
  const choices = new WebAssembly.Instance(eagerModule, {env: {mark(n) {
    events.push(n)
    return n
  }}}).exports
  for (const flag of [0, 1]) {
    const result = flag ? 4 : 5
    assert.equal(choices.eager(flag), result)
    assert.deepEqual(events.splice(0), [1, 2, 3, result])
    assert.equal(choices.lazy(flag), result)
    assert.deepEqual(events.splice(0), [3, flag ? 1 : 2, result])
    assert.equal(choices.discard(flag), 0)
    assert.deepEqual(events.splice(0), [1, 2, 3])
  }

  const higher = `(fn/private invoke [(f (-> i32/T :effects []))] i32/T (f))
(fn/private pass [(k (-> (-> i32/T :effects []) i32/T)) (n i32/T)] i32/T
  (apply k (lambda [] (+ n 1))))
(fn run [(n i32/T)] i32/T (pass invoke n))`
  write('higher.dx', higher)
  write('plain-higher.dx', higher.replaceAll(' :effects []', ''))
  for (const name of ['higher', 'plain-higher']) {
    invoke('build', ['--module', name + '.dx', '-o', name + '.wasm'], 0)
  }
  const helperBytes = readFileSync(join(script, 'higher.wasm'))
  assert.deepEqual(helperBytes, readFileSync(join(script, 'plain-higher.wasm')))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(helperBytes)).exports.run(41), 42)
  for (const [kind, argument, call] of [['->', 'read', '(f)'], ['FnRef', '(ref/func read)', '(apply f)']]) {
    for (const mode of ['', 'optional', 'default']) {
      const modifier = mode === 'default' ? ':default (variant _ None)' : ':optional'
      const supplied = mode === 'default' ? `(variant option/T Some ${argument})` : argument
      const permitted = mode ? `(import std/option)
(import/fn read "env" "read" [] i32/T)
(fn/private use [(callback (option/T (${kind} i32/T :effects [read])) ${modifier})] i32/T :effects [read]
  (match callback ((Some f) ${call}) ((None) 0)))
(fn run [] i32/T :effects [read] (+ (use) (use :callback ${supplied})))` : `(import/fn read "env" "read" [] i32/T)
(fn/private use [(f (${kind} i32/T :effects [read]))] i32/T :effects [read] ${call})
(fn run [] i32/T :effects [read] (use ${argument}))`
      const base = (mode ? mode + '-' : '') + (kind === 'FnRef' ? 'native-permitted' : 'permitted')
      write(base + '.dx', permitted)
      const plain = permitted.replaceAll(' :effects [read]', '')
      write('plain-' + base + '.dx', mode === 'default'
        ? plain.replace(' ' + modifier, '').replace('(use)', '(use (variant option/T None))')
        : plain)
      for (const name of [base, 'plain-' + base]) {
        invoke('build', ['--module', name + '.dx', '-o', name + '.wasm'], 0)
      }
      const bytes = readFileSync(join(script, base + '.wasm'))
      assert.deepEqual(bytes, readFileSync(join(script, 'plain-' + base + '.wasm')))
      const module = new WebAssembly.Module(bytes)
      assert.equal(new WebAssembly.Instance(module, {env: {read: () => 42}}).exports.run(), 42)
      write('export-' + base + '.dx', permitted + '\n(export "use" use)')
      assert.match(invoke('check', ['export-' + base + '.dx'], 1).stderr, /cannot export a function requiring a bounded callback/)
    }
  }

  // A producer pays for construction once and the chosen callback runs only on demand.
  const producer = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn/private make [(flag bool/T)] (-> i32/T :effects [read]) :effects [tick]
  (let x (tick)
    (if flag (return (lambda [] (+ x (read)))) (lambda [] x))))
(fn run [(flag bool/T)] i32/T :effects [tick read] (apply (make flag)))
(fn skip [] i32/T :effects [tick] (do (make true) 0))`
  function producerModule(base, source) {
    write(base + '.dx', source)
    write('plain-' + base + '.dx', source.replaceAll(/ :effects \[[^\]]*\]/g, ''))
    for (const name of [base, 'plain-' + base]) {
      invoke('build', ['--module', name + '.dx', '-o', name + '.wasm'], 0)
    }
    const bytes = readFileSync(join(script, base + '.wasm'))
    assert.deepEqual(bytes, readFileSync(join(script, 'plain-' + base + '.wasm')))
    return new WebAssembly.Module(bytes)
  }
  const producerEvents = []
  const consumer = new WebAssembly.Instance(producerModule('producer', producer), {env: {
    read() { producerEvents.push('read'); return 7 },
    tick() { producerEvents.push('tick'); return 11 },
  }}).exports
  assert.equal(consumer.skip(), 0)
  assert.equal(consumer.run(0), 11)
  assert.equal(consumer.run(1), 18)
  assert.deepEqual(producerEvents, ['tick', 'tick', 'tick', 'read'])

  const nativeProducer = `(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))
(import/fn tick "env" "tick" [] i32/T)
(fn/private local [] (pair/T i32/T i32/T) (pair/make 42 7))
(fn/private make [(flag bool/T)] (FnRef [i32/T i32/T] :effects [fetch]) :effects [tick]
  (do (tick) (if flag (return (ref/values fetch)) (ref/values local))))
(fn run [(flag bool/T)] i32/T :effects [tick fetch]
  (let p (apply (make flag)) (- (get p first) (get p second))))
(fn skip [] i32/T :effects [tick] (do (make true) 0))`
  const nativeEvents = []
  const nativeImports = {env: {
    fetch() { nativeEvents.push('fetch'); return [21, 4] },
    tick() { nativeEvents.push('tick'); return 11 },
  }}
  const nativeConsumer = new WebAssembly.Instance(producerModule('native-producer', nativeProducer), nativeImports).exports
  assert.equal(nativeConsumer.skip(), 0)
  assert.equal(nativeConsumer.run(0), 35)
  assert.equal(nativeConsumer.run(1), 17)
  assert.deepEqual(nativeEvents, ['tick', 'tick', 'tick', 'fetch'])

  const optionalProducer = `(import std/option)
(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))
(import/fn tick "env" "tick" [] i32/T)
(fn/private make [(flag bool/T)] (option/T (FnRef [i32/T i32/T] :effects [fetch])) :effects [tick]
  (if flag (return (variant _ Some (ref/values fetch))) (do (tick) (variant _ None))))
(fn run [(flag bool/T)] i32/T :effects [tick fetch]
  (match (make flag)
    ((Some f) (let p (apply f) (- (get p first) (get p second))))
    ((None) 0)))
(fn skip [] i32/T :effects [tick] (do (make true) 0))`
  nativeEvents.length = 0
  const optionalConsumer = new WebAssembly.Instance(producerModule('optional-producer', optionalProducer), nativeImports).exports
  assert.equal(optionalConsumer.skip(), 0)
  assert.equal(optionalConsumer.run(0), 0)
  assert.equal(optionalConsumer.run(1), 17)
  assert.deepEqual(nativeEvents, ['tick', 'fetch'])

  const fieldProducer = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(struct Hooks [(run (-> i32/T :effects [read]))])
(fn/private make [] Hooks :effects [tick]
  (let x (tick) (new Hooks (lambda [] (+ x (read))))))
(fn/private invoke [(h Hooks)] i32/T :effects [read]
  (let {run f} h (f)))
(fn skip [] i32/T :effects [tick] (do (make) 0))
(fn run [] i32/T :effects [read tick] (invoke (make)))
(fn replace [] i32/T :effects [read tick] (invoke (with (make) {run read})))`
  const fieldEvents = []
  const hooks = new WebAssembly.Instance(producerModule('field-producer', fieldProducer), {env: {
    read() { fieldEvents.push('read'); return 7 },
    tick() { fieldEvents.push('tick'); return 11 },
  }}).exports
  assert.equal(hooks.skip(), 0)
  assert.deepEqual(fieldEvents, ['tick'])
  assert.equal(hooks.run(), 18)
  assert.equal(hooks.replace(), 7)
  assert.deepEqual(fieldEvents, ['tick', 'tick', 'read', 'tick', 'read'])
  write('export-field.dx', fieldProducer + '\n(export "invoke" invoke)')
  assert.match(invoke('check', ['export-field.dx'], 1).stderr, /cannot export a function with checked callback fields/)
  write('public-field.dx', fieldProducer.replace('fn/private invoke', 'fn invoke'))
  assert.match(invoke('build', ['--module', 'public-field.dx', '-o', 'field.wasm'], 1).stderr,
    /cannot export a function with checked callback fields/)

  const optionalFields = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (option/T (-> i32/T :effects [read])) :optional)
  (native (option/T (FnRef i32/T :effects [read])) :default (variant _ None))])
(fn/private make [(n i32/T)] Hooks :effects []
  (new Hooks {run (lambda [] (+ n (read)))}))
(fn/private invoke [(h Hooks)] i32/T :effects [read]
  (+ (match (get h run) ((Some f) (f)) ((None) 0))
    (match (get h native) ((Some g) (apply g)) ((None) 0))))
(fn skip [] i32/T :effects [] (do (make 9) 0))
(fn absent [] i32/T :effects [read] (invoke (new Hooks {})))
(fn run [] i32/T :effects [read] (invoke (make 9)))
(fn replace [] i32/T :effects [read]
  (invoke (with (make 9) {run (variant _ None) native (variant _ Some (ref/func read))})))`
  let optionalReads = 0
  const optionalHooks = new WebAssembly.Instance(producerModule('optional-fields', optionalFields),
    {env: {read() { optionalReads++; return 7 }}}).exports
  assert.equal(optionalHooks.skip(), 0)
  assert.equal(optionalHooks.absent(), 0)
  assert.equal(optionalReads, 0)
  assert.equal(optionalHooks.run(), 16)
  assert.equal(optionalHooks.replace(), 7)
  assert.equal(optionalReads, 2)

  const fieldWrites = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(struct Hooks [(mut run (-> i32/T :effects [read]))
  (mut native (option/T (FnRef i32/T :effects [tick])) :optional)])
(fn/private install [(h Hooks) (n i32/T)] unit/T :effects []
  (let alias h
    (do
      (set alias run (lambda [] (+ n (read))))
      (set alias native (variant _ Some (ref/func tick))))))
(fn run [] i32/T :effects [read tick]
  (let h (new Hooks {run (lambda [] 1)})
    (do
      (install h 3)
      (let {run f native opt} h
        (do
          (set h run (lambda [] 4))
          (set h native (variant _ None))
          (+ (f) (+ (apply (get h run)) (match opt ((Some g) (apply g)) ((None) 0)))))))))
(fn skip [] i32/T :effects []
  (do (install (new Hooks {run (lambda [] 1)}) 2) 0))`
  const writeEvents = []
  const writtenHooks = new WebAssembly.Instance(producerModule('field-writes', fieldWrites), {env: {
    read() { writeEvents.push('read'); return 7 },
    tick() { writeEvents.push('tick'); return 11 },
  }}).exports
  assert.equal(writtenHooks.skip(), 0)
  assert.deepEqual(writeEvents, [])
  assert.equal(writtenHooks.run(), 25)
  assert.deepEqual(writeEvents, ['read', 'tick'])

  const payloadSource = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(enum Event (Run (-> i32/T :effects [read]) (FnRef i32/T :effects [tick])) (Idle))
(fn/private make [(n i32/T)] Event :effects []
  (variant _ Run (lambda [] (+ n (read))) (ref/func tick)))
(fn/private pass [(k (-> (-> i32/T :effects [read]) (FnRef i32/T :effects [tick]) Event))] Event
  (k read (ref/func tick)))
(fn/private use [(e Event)] i32/T :effects [read tick]
  (match e
    ((Run f g) (+ (f) (apply g)))
    ((Idle) 0)))
(fn skip [] i32/T :effects [] (do (make 3) 0))
(fn run [] i32/T :effects [read tick] (use (make 3)))
(fn forward [] i32/T :effects [read tick] (use (pass (variant/fn Event Run))))`
  const payloadEvents = []
  const payloadHooks = new WebAssembly.Instance(producerModule('payload', payloadSource), {env: {
    read() { payloadEvents.push('read'); return 7 },
    tick() { payloadEvents.push('tick'); return 11 },
  }}).exports
  assert.equal(payloadHooks.skip(), 0)
  assert.deepEqual(payloadEvents, [])
  assert.equal(payloadHooks.run(), 21)
  assert.equal(payloadHooks.forward(), 18)
  assert.deepEqual(payloadEvents, ['read', 'tick', 'read', 'tick'])
  write('export-payload.dx', payloadSource + '\n(export "use" use)')
  assert.match(invoke('check', ['export-payload.dx'], 1).stderr, /cannot export a function with checked callback fields or payloads/)
  write('public-payload.dx', payloadSource.replace('fn/private use', 'fn use'))
  assert.match(invoke('build', ['--module', 'public-payload.dx', '-o', 'payload-export.wasm'], 1).stderr,
    /cannot export a function with checked callback fields or payloads/)

  const constructorAliases = `(import/fn read "env" "read" [] i32/T)
(enum (Event A) (Run A (-> i32/T :effects [read])) (Idle))
(fn/private (use A) [(e (Event A))] i32/T :effects [read]
  (match e ((Run _ f) (f)) ((Idle) 0)))
(fn/private pass [(k (-> i32/T (-> i32/T :effects [read]) (Event i32/T)))] (Event i32/T)
  (k 3 read))
(fn skip [] i32/T :effects []
  (let make (variant/fn (Event i32/T) Run)
    (do (make 1 (lambda [] (read))) 0)))
(fn run [] i32/T :effects [read]
  (let/* [
    (make (variant/fn Event Run))
    (alias make)
    (first (make true (lambda [] 2)))
    (second (apply alias 1 read))
    (third (pass alias))]
    (+ (use first) (+ (use second) (use third)))))`
  let aliasReads = 0
  const aliasHooks = new WebAssembly.Instance(producerModule('constructor-aliases', constructorAliases),
    {env: {read() { aliasReads++; return 7 }}}).exports
  assert.equal(aliasHooks.skip(), 0)
  assert.equal(aliasReads, 0)
  assert.equal(aliasHooks.run(), 16)
  assert.equal(aliasReads, 2)

  // Widening hides the signature while preserving a valid typed operand for emission.
  write('widen.dx', `(fn/private value [] i32/T 42)
(global callback funcref (as funcref (ref/func value)))
(table callbacks non-null-funcref 1 :init (as non-null-funcref (ref/func value)))
(fn check [] bool/T (ref/is-null (global/get callback)))
(fn local [] bool/T (let (f funcref) (ref/func value) (ref/is-null f)))
(fn erased [] non-null-funcref (as non-null-funcref (ref/func value)))`)
  invoke('build', ['--module', 'widen.dx', '-o', 'widen.wasm'], 0)
  const widened = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(script, 'widen.wasm')))).exports
  assert.equal(widened.check(), 0)
  assert.equal(widened.local(), 0)
  assert.equal(widened.erased()(), 42)
  write('export-helper.dx', higher + '\n(export "pass" pass)')
  assert.match(invoke('check', ['export-helper.dx'], 1).stderr, /cannot export a function requiring a bounded callback/)
  write('public.dx', constrained.replace('fn/private', 'fn'))
  assert.match(invoke('build', ['--module', 'public.dx', '-o', 'public.wasm'], 1).stderr,
    /cannot export a function requiring a bounded callback/)
  write('explicit.dx', constrained + '\n(export "call" invoke)')
  assert.match(invoke('check', ['explicit.dx'], 1).stderr, /cannot export a function requiring a bounded callback/)
  write('bad-callback.test.dx', `(import/fn read "env" "read" [] i32/T)
${constrained}
(test "unsafe" (= (invoke read) 42))`)
  assert.match(invoke('check', ['bad-callback.test.dx'], 1).stderr, /callback argument 'f' must be host-independent/)
  const range = `(import std/iter)
(fn sum [] i32/T :effects []
  (iter/fold (iter/range 0 10) 0 (lambda [total item] (+ total item))))`
  const scan = `(import std/iter)
(fn sum [] i32/T :effects []
  (let items (iter/scan (iter/range 1 5) 0 (lambda [total n] (+ total n)))
    (iter/fold items 0 (lambda [total n] (+ total n)))))`
  for (const [base, source, expected] of [['range', range, 45], ['scan', scan, 20]]) {
    write(base + '.dx', source)
    write('plain-' + base + '.dx', source.replace(' :effects []', ''))
    assert.equal(invoke('effects', ['plain-' + base + '.dx', 'sum'], 0).stdout, '(effects)\n')
    for (const name of [base, 'plain-' + base]) {
      invoke('build', ['--module', name + '.dx', '-o', name + '.wasm'], 0)
    }
    const bytes = readFileSync(join(script, base + '.wasm'))
    assert.deepEqual(bytes, readFileSync(join(script, 'plain-' + base + '.wasm')))
    const sumModule = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.imports(sumModule), [])
    assert.equal(new WebAssembly.Instance(sumModule).exports.sum(), expected)
  }
  const ordered = `(import std/array)
(import std/cli)
(import std/order)
(import std/datetime)
(import std/tzif)
(import std/zoned)
(import std/timestamp)
(import std/result)
(fn resolve [(zone tzif/T) (wall datetime/T)] (result/T text/T zoned/Error) :effects []
  (result/map (zoned/try-resolve zone wall) timestamp/format))
(fn search [(xs (array/T i32/T))] i32/T :effects []
  (array/upper-bound xs 3))
(fn main [] unit/T (cli/print (search (array/literal i32/T 1 3 3 4))))`
  write('ordered.dx', ordered)
  assert.equal(invoke('run', ['ordered.dx'], 0).stdout, '3')
  write('ordered-host.dx', `(import std/equal)
${ordered}
(struct Item [(value i32/T)] :derive [equal/Eq])
(import/fn signal "host" "signal" [] unit/T)
(fn compare [(a Item) (b Item)] order/T
  (do (signal) (order/compare (get a value) (get b value))))
(impl order/Ord Item (compare compare))
(fn bad [(xs (array/T Item))] i32/T :effects []
  (array/upper-bound xs (new Item 3)))`)
  for (const mode of ['check', 'build']) {
    assert.match(invoke(mode, ['ordered-host.dx'], 1).stderr,
      /bad -> array\/upper-bound .* -> order\/compare -> compare -> signal -> host\.signal/)
  }
  const delegation = `(import std/cli)
(fn (invoke A) [(f (-> A A)) (x A)] A :effects [(call f)]
  (let alias f (alias x)))
(fn (forward A) [(g (-> A A)) (x A)] A :effects [(call g)]
  (invoke g x))
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn edit [] i32/T :effects [] (forward inc 41))
(fn main [] unit/T (cli/print (edit)))`
  write('delegation.dx', delegation)
  write('plain-delegation.dx', delegation.replace(/ :effects \[[^\]]*\]/g, ''))
  assert.equal(invoke('type', ['delegation.dx', '2', '55'], 0).stdout, '(-> A A)\n')
  assert.match(invoke('definition', ['delegation.dx', '2', '55'], 0).stdout, /delegation\.dx:2:18\n$/)
  assert.equal(invoke('run', ['delegation.dx'], 0).stdout, '42')
  for (const name of ['delegation', 'plain-delegation']) invoke('build', [name + '.dx'], 0)
  assert.deepEqual(readFileSync(join(script, 'delegation.wasm')), readFileSync(join(script, 'plain-delegation.wasm')))
  const projection = `(import std/cli)
(struct (Hooks A) [(run (-> A A)) (unused (-> A A))])
(fn (invoke A) [(h (Hooks A)) (x A)] A :effects [(call (get h run))]
  (apply (get h run) x))
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn edit [] i32/T :effects [] (invoke (new Hooks inc inc) 41))
(fn main [] unit/T (cli/print (edit)))`
  write('projection.dx', projection)
  write('plain-projection.dx', projection.replace(/ :effects \[[^\]]*\]/g, ''))
  assert.equal(invoke('effects', ['projection.dx', 'invoke'], 0).stdout,
    '(effects\n  (callback "h" "run" (path "invoke")))\n')
  assert.equal(invoke('run', ['projection.dx'], 0).stdout, '42')
  for (const name of ['projection', 'plain-projection']) invoke('build', [name + '.dx'], 0)
  assert.deepEqual(readFileSync(join(script, 'projection.wasm')), readFileSync(join(script, 'plain-projection.wasm')))
  write('forward.dx', `(import std/cli)
(fn invoke [(f (-> text/T text/T)) (s text/T)] text/T :effects [(call f)] (f s))
(fn forward [(g (-> text/T text/T)) (s text/T)] text/T :effects [(call g)] (invoke g s))
(fn read [(path text/T)] text/T
  (match (cli/read-file-text path) ((Ok s) s) (_ "")))
(fn edit [] text/T :effects [] (forward read "input"))
(fn main [] unit/T ())`)
  for (const mode of ['check', 'build']) {
    const failed = invoke(mode, ['forward.dx'], 1)
    assert.match(failed.stderr, /forward\.dx:6:20: cannot verify :effects \[\]: edit -> forward -> invoke -> read -> cli\/read-file-text .* -> wasi_snapshot_preview1\.path_open/)
  }
  const transform = `(import std/cli)
(import std/text)
(trait Edit (edit [Self] text/T))
(impl Edit text/T (edit change))
(fn change [(s text/T)] text/T (text/replace s "a" "b"))
(fn run [(s text/T)] text/T :effects [] (method Edit edit s))
(fn main [] unit/T (cli/print (run "abc")))`
  write('trait-edit.dx', transform)
  assert.equal(invoke('run', ['trait-edit.dx'], 0).stdout, 'bbc')
  write('trait-read.dx', transform.replace('(text/replace s "a" "b")',
    '(match (cli/read-file-text s) ((Ok value) value) (_ ""))'))
  assert.match(invoke('check', ['trait-read.dx'], 1).stderr,
    /cannot verify :effects \[\]: run -> change -> cli\/read-file-text .* -> wasi_snapshot_preview1\.path_open/)
  for (const choice of ['if', 'choose']) {
    write(`factory-${choice}.dx`, `(enum (Step A B) (Seed A) (Next (-> A B)))
(fn (next B A) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn (choose T) [(flag bool/T) (a T) (b T)] T (if flag a b))
(fn first [(flag bool/T)] bool/T
  (let step (${choice} flag (next (lambda [x] (> x 0))) (variant Step Seed 42))
    (match step
      ((Seed x) (= x 42))
      ((Next f) (f 1)))))
(fn last [(flag bool/T)] i32/T
  (let step (${choice} flag (variant Step Seed true) (next (lambda [x] (if x 42 0))))
    (match step
      ((Seed x) (if x 1 0))
      ((Next f) (f true)))))
(test "factories infer inputs in either arm"
  (and (first true) (first false) (= (last true) 1) (= (last false) 42)))`)
    invoke('test', [`factory-${choice}.dx`], 0)
  }
  write('returned.dx', `(enum (Step A B) (Seed A) (Next (-> A B)))
(global (mut visits) i32/T 0)
(fn (next A B) [(f (-> A B))] (Step A B)
  (do
    (global/set visits (+ (global/get visits) 1))
    (variant _ Next f)))
(fn factory [(flag bool/T)] i32/T
  (let step
    (if flag
      (let g (next (lambda [x] (+ x 1))) g)
      (variant Step Seed 40))
    (match step
      ((Seed n) n)
      ((Next f) (f 41)))))
(fn direct [(flag bool/T)] i32/T
  (let step
    (if flag
      (variant Step Seed true)
      (let/* [
        (g 42)
        (g (do () (variant Step Next (lambda [x] (if x g 0)))))]
        g))
    (match step
      ((Seed b) (if b 1 0))
      ((Next f) (f true)))))
(test "a returned local keeps the sibling input and evaluates once"
  (and (= (factory false) 40)
    (= (global/get visits) 0)
    (= (factory true) 42)
    (= (global/get visits) 1)
    (= (direct true) 1)
    (= (direct false) 42)))`)
  invoke('test', ['returned.dx'], 0)
  assert.equal(invoke('type', ['returned.dx', '21', '54'], 0).stdout, 'bool/T\n')
  for (const [line, column, binder] of [[21, 56, 20], [22, 9, 21]]) {
    assert.equal(invoke('definition', ['returned.dx', String(line), String(column)], 0).stdout,
      join(script, 'returned.dx') + ':' + binder + ':10\n')
  }
  write('partial.dx', `(enum (Step A B) (Seed A) (Next (-> A B)))
(type/alias (Flip B A) (Step A B))
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn choose [(flag bool/T)] bool/T
  (let step
    (if flag
      (variant Step Seed 42)
      (let/* [
        (g 41)
        ((g (Flip _ _)) (do () (next (lambda [x] (> x g)))))]
        g))
    (match step
      ((Seed n) (= n 42))
      ((Next f) (and (f 42) (! (f 41)))))))
(test "the seed supplies the parameter and the body supplies the result"
  (and (choose true) (choose false)))`)
  invoke('test', ['partial.dx'], 0)
  for (const [column, type] of [[19, 'bool/T'], [21, 'i32/T'], [47, 'i32/T']]) {
    assert.equal(invoke('type', ['partial.dx', '10', String(column)], 0).stdout, type + '\n')
  }
  for (const [line, column, target] of [[10, 55, '9:10'], [11, 9, '10:11']]) {
    assert.equal(invoke('definition', ['partial.dx', String(line), String(column)], 0).stdout,
      join(script, 'partial.dx') + ':' + target + '\n')
  }
  write('ascribed.dx', `(enum (Step A B) (Seed A) (Next (-> A B)))
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn run [(flag bool/T)] i32/T
  (let step
    (if flag
      (as (Step _ _) (next (lambda [x] (+ x 1))))
      (variant Step Seed 40))
    (match step
      ((Seed n) n)
      ((Next f) (f 41)))))
(test "a sibling guides a partially ascribed initializer"
  (and (= (run true) 42) (= (run false) 40)))
(test "an outer type guides the inner array annotation"
  (= (array/length (as (array/T bool/T) (as (array/T _) (array/literal _)))) 0))`)
  invoke('test', ['ascribed.dx'], 0)
  const pending = '(keep '.repeat(24) + '(next (lambda [x] x))' + ')'.repeat(24)
  write('pending.dx', `(enum (Step A B) (Next (-> A B)))
(fn (keep T) [(x T)] T x)
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn (choose T) [(a T) (b T)] T a)
(fn answer [] i32/T
  (let step (choose ${pending} (next (lambda [y] y))) 0))`)
  assert.match(invoke('check', ['pending.dx'], 1).stderr, /cannot infer the type of lambda parameter 'x'/)
  // The callback signature needs a result type while its body must still emit unreachable.
  write('choose.dx', `(import std/cli)
(fn (invoke A) [(step (-> A A)) (x A)] A
  (step x))
(fn main [] unit/T
  (let/* [
    (ok (match (cli/args) ((:array) true) (_ false)))
    (step (if ok (lambda [x] (+ x 1)) (lambda [(n i32/T)] (trap))))
    (alias step)]
    (cli/println (if (= (invoke alias 41) 42) "ok" "wrong"))))`)
  assert.equal(invoke('run', ['choose.dx'], 0).stdout, 'ok\n')
  const trap = invoke('run', ['--source-map', 'choose.dx', 'fail'], 134)
  assert.match(trap.stderr, /unreachable/)
  assert.match(trap.stderr, /choose\.dx:7:59\b/)
  const call = '(fn use [] i32/T (let _ "🙂" (m/code)))'
  const shadow = '(fn shadow [(use (-> i32/T))] i32/T (use))'
  const pair = '(fn pair [] (p/T i32/T bool/T) (p/make 1 true))'
  write('query.dx', ['(import local :as m)', '(import std/pair :as p)', call, shadow, pair].join('\r\n'))
  const reference = createCompilerSession(readFile)
  for (const [line, source, name] of [[3, call, 'm/code'], [4, shadow, 'use'], [5, pair, 'p/make']]) {
    const column = [...source.slice(0, source.lastIndexOf(name))].length + 1
    for (const mode of ['definition', 'type']) {
      const expected = queryPosition(reference, join(script, 'query.dx'), mode, line, column)
      assert.ok(expected, name)
      assert.equal(invoke(mode, ['query.dx', String(line), String(column)], 0).stdout, expected + '\n')
    }
  }
  assert.match(invoke('definition', ['query.dx', '3', '1'], 1).stderr, /no definition at this position/)
  invoke('type', ['query.dx', '0', '1'], 2)
  const deepProjection = '(get '.repeat(4001) + 'x' + ' next)'.repeat(4000) + ' run)'
  const useLink = `(fn use [(x Link)] i32/T :effects [(call ${deepProjection})] (apply ${deepProjection}))`
  write('reads.dx', `(struct Link [(next Link) (run (-> i32/T))])
${useLink}

(struct Cell [(mut value i32/T)])
(struct Box [(cell Cell)])
(fn once [] i32/T
  (let cell (new Cell 0)
    (get (get (do (set cell value (+ (get cell value) 1)) (new Box cell)) cell) value)))
(fn early [] i32/T (get (get (as Box (return 42)) cell) value))`)
  for (const index of [useLink.indexOf('next'), useLink.indexOf('next', useLink.indexOf('apply'))]) {
    assert.match(invoke('definition', ['reads.dx', '2', String(index + 1)], 0).stdout, /reads\.dx:1:16\n$/)
  }
  assert.equal(invoke('effects', ['reads.dx', 'use'], 0).stdout,
    '(effects\n  (callback "x"' + ' "next"'.repeat(4000) + ' "run" (path "use")))\n')
  invoke('build', ['--module', 'reads.dx', '-o', 'reads.wasm'], 0)
  const reads = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(script, 'reads.wasm'))))
  assert.equal(reads.exports.once(), 1)
  assert.equal(reads.exports.early(), 42)
  const deep = '(fn deep [(x i32/T)] i32/T ' + '(i32/+ '.repeat(12_000) + 'x' + ' 1)'.repeat(12_000) + ')'
  write('deep.dx', deep)
  const leaf = String(deep.lastIndexOf('x') + 1)
  assert.match(invoke('definition', ['deep.dx', '1', leaf], 0).stdout, /deep\.dx:1:12\n$/)
  assert.equal(invoke('type', ['deep.dx', '1', leaf], 0).stdout, 'i32/T\n')
  for (const [name, open, close, flag] of [
    ['left.dx', '(if flag ', ' 0)', 'true'],
    ['right.dx', '(if flag 0 ', ')', 'false'],
  ]) {
    const head = '(fn deep [(flag bool/T) (leaf i32/T)] i32/T '
    const start = head + open.repeat(1024)
    write(name, start + 'leaf' + close.repeat(1024) + ')\n' +
      `(fn main [] unit/T (if (= (deep ${flag} 42) 42) () (trap)))`)
    invoke('run', [name], 0)
    const position = [name, '1', String(start.length + 1)]
    assert.equal(invoke('type', position, 0).stdout, 'i32/T\n')
    assert.equal(invoke('definition', position, 0).stdout, join(script, name) + ':1:' + (head.indexOf('leaf') + 1) + '\n')
  }
  // Alternate constructor spellings and put the next child between observable payloads.
  const levels = 1024
  const opens = []
  const closes = []
  for (let i = 0; i < levels; i++) {
    const head = i === 0 ? '(Chain i32/T)' : '_'
    opens.push(`(variant ${head} Next (variant _ Next (apply (variant/fn _ Next) (variant _ Pair (mark log ${i}) `)
    closes.push(` (mark log ${2 * levels - 1 - i})))))`)
  }
  const trace = [
    '(struct Log [(mut count i32/T)])',
    '(fn mark [(log Log) (want i32/T)] i32/T',
    '  (if (= (get log count) want) (do (set log count (+ want 1)) want) (trap)))',
  ]
  const chain = [
    '(enum (Chain T) (End) (Next (Chain T)) (Pair T (Chain T) T))',
    ...trace,
    '(fn length [(x (Chain i32/T)) (n i32/T)] i32/T',
    '  (match x',
    '    ((End) n)',
    '    ((Next tail) (length tail (+ n 1)))',
    '    ((Pair _ tail _) (length tail (+ n 1)))))',
    '(fn run [(stop bool/T)] i32/T :effects []',
    '  (let log (new Log 0)',
    '    (let count (length ' + opens.join('') + '(if stop (return (get log count)) (variant _ End))' +
      closes.reverse().join('') + ' 0)',
    `      (if (= (get log count) ${2 * levels}) count (trap)))))`,
  ]
  write('chain.dx', chain.join('\n'))
  // Share one checker session per deep file across all cursor queries.
  function checkPositions(name, lines, index, cases) {
    const queries = []
    const expected = []
    for (const [token, line, type] of cases) {
      const position = (index + 1) + ' ' + (lines[index].lastIndexOf(token) + 1)
      queries.push('type ' + position, 'definition ' + position)
      const definition = join(script, name) + ':' + line + ':' + (lines[line - 1].indexOf(token) + 1)
      expected.push({ok: true, type}, {ok: true, definition})
    }
    const result = spawnSync(launcher, ['check', '--compiler', command, '--stdio', name],
      {cwd: script, input: queries.join('\n') + '\n', encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.stdout.trim().split('\n').map(line => JSON.parse(line)), expected)
  }
  checkPositions('chain.dx', chain, 11, [['End', 1, '(-> (Chain i32/T))']])
  invoke('build', ['--module', 'chain.dx', '-o', 'chain.wasm'], 0)
  const module = new WebAssembly.Module(readFileSync(join(script, 'chain.wasm')))
  const {run} = new WebAssembly.Instance(module).exports
  assert.equal(run(0), 4 * levels)
  assert.equal(run(1), levels)

  // Evaluate named fields in written order and read them back in declaration order.
  const pairs = 4096
  const links = [
    '(enum (Chain T) (End) (Next (Link T)))',
    '(struct (Link T) [(after T) (weight i32/T :default 1) (tail (Chain T)) (before T)])',
    ...trace,
    '(fn length [(x (Chain i32/T)) (n i32/T)] i32/T',
    '  (match x',
    '    ((End) n)',
    '    ((Next link)',
    `      (if (and (= (get link after) (- ${2 * pairs - 1} n)) (= (get link before) n))`,
    '        (length (get link tail) (+ n (get link weight))) (trap)))))',
    '(fn run [(stop bool/T)] i32/T :effects []',
    '  (let log (new Log 0)',
    '    (length',
  ]
  const nested = Array.from({length: pairs}, (_, i) =>
    `(variant _ Next (new {before (mark log ${i}) tail `).join('') +
    '(if stop (return (- 0 (get log count))) (variant _ End))' +
    Array.from({length: pairs}, (_, i) => ` after (mark log ${pairs + i})}))`).join('')
  const source = [...links, nested, '      0)))']
  write('links.dx', source.join('\n'))
  checkPositions('links.dx', source, links.length, [
    ['tail', 2, '(Chain i32/T)'],
    ['End', 1, '(-> (Chain i32/T))'],
  ])
  invoke('build', ['--module', 'links.dx', '-o', 'links.wasm'], 0)
  const linked = new WebAssembly.Module(readFileSync(join(script, 'links.wasm')))
  const length = new WebAssembly.Instance(linked).exports.run
  assert.equal(length(0), pairs)
  assert.equal(length(1), -pairs)

  const prefix = '(fn shadow [(x bool/T)] i32/T ' + '(let/* [(y x) ((x _) (do () () '.repeat(1024)
  const local = '(let x 42 x)'
  const body = prefix + local + '))] (let z x z))'.repeat(1024) + ')'
  write('bindings.dx', body + '\n(fn main [] unit/T (if (= (shadow true) 42) () (trap)))')
  invoke('run', ['bindings.dx'], 0)
  const use = String(prefix.length + local.lastIndexOf('x') + 1)
  const binder = prefix.length + local.indexOf('x') + 1
  assert.equal(invoke('type', ['bindings.dx', '1', use], 0).stdout, 'i32/T\n')
  assert.equal(invoke('definition', ['bindings.dx', '1', use], 0).stdout, join(script, 'bindings.dx') + ':1:' + binder + '\n')
  const writes = '(fn writes [(cell Cell)] unit/T ' + '(set cell value '.repeat(4000) + '()' + ')'.repeat(4000) + ')'
  const generic = '(fn wrap [(n i32/T)] i32/T ' + '(keep '.repeat(4000) + 'n' + ')'.repeat(4000) + ')'
  const exit = generic.replace('wrap', 'stop').replace('n)', '(as i32/T (return n)))')
  write('nested.dx', ['(struct Cell [(mut value unit/T)])', '(fn (keep A) [(x A)] A x)', writes, generic, exit].join('\n'))
  assert.equal(invoke('type', ['nested.dx', '3', String(writes.lastIndexOf('value') + 1)], 0).stdout, 'unit/T\n')
  assert.equal(invoke('type', ['nested.dx', '4', String(generic.lastIndexOf('n') + 1)], 0).stdout, 'i32/T\n')
  assert.match(invoke('definition', ['nested.dx', '5', String(exit.lastIndexOf('keep') + 1)], 0).stdout, /nested\.dx:2:6\n$/)
  const forwarded = '(keep '.repeat(4000) + 'f' + ')'.repeat(4000)
  write('forwarded.dx', `(fn (keep A) [(x A)] A x)
(fn run [(f (-> i32/T))] i32/T :effects [(call f)] (apply ${forwarded}))`)
  assert.equal(invoke('effects', ['forwarded.dx', 'run'], 0).stdout,
    '(effects\n  (callback "f" (path "run")))\n')
  write('expression.dx', '(import local) (+ (local/code) 25)')
  invoke('check', ['expression.dx'], 0)
  write('math.dx', '(fn + [(x i32/T) (y i32/T)] i32/T (i32/+ x y)) (fn get [] i32/T 40)')
  write('operator.dx', '(import math :as m) (m/+ (m/get) 2)')
  invoke('check', ['operator.dx'], 0)
  write('bad-type.dx', '(struct (a/S A) [(value A)])')
  write('uses-type.dx', '(import bad-type)')
  assert.match(invoke('check', ['uses-type.dx'], 1).stderr, /bad-type\.dx:1:10: invalid declaration name 'a\/S'/)
  write('reserved.dx', '(fn main [] unit/T ())\n(fn/private (if A) [(x A)] A x)')
  for (const mode of ['check', 'build']) {
    assert.match(invoke(mode, ['reserved.dx'], 1).stderr, /reserved\.dx:2:14: invalid declaration name 'if'/)
  }
  write('mixed.dx', '(fn main [] unit/T ()) 42')
  assert.match(invoke('check', ['mixed.dx'], 1).stderr, /expected a declaration/)
  assert.equal(invoke('check', ['main.dx'], 0).stdout, '')
  invoke('build', ['main.dx'], 0)
  assert.ok(WebAssembly.validate(readFileSync(join(script, 'main.wasm'))))
  assert.equal(invoke('run', ['main.dx', '--two words'], 17).stdout, '--two words\nstream\n')
  write('typo.dx', '(fn n [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))')
  write('consumer.dx', '(import typo) (fn answer [] i32/T (typo/n))')
  assert.match(invoke('check', ['consumer.dx'], 1).stderr.trim(),
    /typo\.dx:2:32: unbound name 'amout'\. Did you mean 'amount'\?$/)
  write('shape.dx', '(struct (Box A) [(mut count A) (court A)])')
  write('writer.dx', '(import shape :as s)\n(fn n [(box (s/Box i32/T))] unit/T\n  (set box coust 42))')
  write('caller.dx', '(import writer) (fn answer [] unit/T (writer/n))')
  assert.match(invoke('check', ['caller.dx'], 1).stderr.trim(),
    /writer\.dx:3:12: record '\(s\/Box i32\/T\)' has no field 'coust'\. Did you mean 'count'\?$/)
  write('checks.dx', '(fn main [] unit/T ())\n(test "bad" missing)')
  const diagnostic = invoke('check', ['checks.dx'], 1).stderr.trim()
  assert.match(diagnostic, /checks\.dx:2:13: unbound name 'missing'/)
  const session = spawnSync(launcher, ['check', '--compiler', command, '--stdio', 'checks.dx'],
    {cwd: script, input: 'check\ncheck\n', encoding: 'utf8'})
  assert.equal(session.status, 0, session.stderr)
  assert.deepEqual(session.stdout.trim().split('\n').map(line => JSON.parse(line)),
    [{ok: false, diagnostic}, {ok: false, diagnostic}])
  invoke('build', ['checks.dx'], 0)
  write('seed.test.dx', '(import checks)\n(fn id [(x i32/T)] i32/T x)\n(test "seed" [n] (= (id n) n))')
  invoke('check', ['seed.test.dx'], 0)
  assert.equal(invoke('type', ['seed.test.dx', '3', '22'], 0).stdout, '(-> i32/T i32/T)\n')
  assert.match(invoke('definition', ['seed.test.dx', '3', '25'], 0).stdout, /seed\.test\.dx:3:15\n$/)
  for (const [file, test, error] of [
    ['wrong-type.dx', '(test "type" 42)', /test expects bool\/T/],
    ['duplicate.dx', '(test "both" true) (test "both" false)', /duplicate test/],
    ['bad-seed.dx', '(test "seed" [a b] true)', /expected .*seed/],
  ]) {
    write(file, test)
    assert.match(invoke('check', [file], 1).stderr, error)
  }
  write('bad.dx', '(fn main [] unit/T missing)')
  for (const mode of ['check', 'build', 'run']) {
    const result = invoke(mode, ['bad.dx'], 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /bad\.dx:1:.*missing/)
  }
  for (const output of ['main.dx', command, '.']) invoke('build', ['main.dx', '-o', output], 2)
  invoke('build', ['main.dx', '--format', 'wat'], 0)
  assert.equal(invoke('run', ['--source-map', 'main.dx', 'mapped'], 17).stdout, 'mapped\nstream\n')
  const timer = `(import std/clock :as timer)
(fn main [] unit/T :effects [timer/read-nanoseconds]
  (do (timer/now) ()))`
  write('timer.dx', timer)
  write('plain-timer.dx', timer.replace(' :effects [timer/read-nanoseconds]', ''))
  assert.equal(invoke('type', ['timer.dx', '2', '35'], 0).stdout, '(-> i64/T)\n')
  assert.match(invoke('definition', ['timer.dx', '2', '35'], 0).stdout, /std\/clock\.dx:\d+:12\n$/)
  assert.match(invoke('run', ['timer.dx'], 1).stderr, /requires --allow-clock/)
  invoke('run', ['--allow-clock', 'timer.dx'], 0)
  for (const name of ['timer', 'plain-timer']) invoke('build', [name + '.dx'], 0)
  assert.deepEqual(readFileSync(join(script, 'timer.wasm')), readFileSync(join(script, 'plain-timer.wasm')))
  // An unused allowance must not keep the imported clock in the command.
  write('unused-timer.dx', timer.replace('(do (timer/now) ())', '()'))
  invoke('build', ['unused-timer.dx'], 0)
  const unused = new WebAssembly.Module(readFileSync(join(script, 'unused-timer.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(unused), [])
  write('unlisted.dx', `(import/fn read "env" "read" [] i32/T)
(import/fn write "env" "write" [] i32/T)
(fn helper [] i32/T (read))
(fn wide [] i32/T :effects [read write] (helper))
(fn main [] unit/T :effects [write] (do (helper) ()))`)
  for (const mode of ['check', 'build']) {
    assert.match(invoke(mode, ['unlisted.dx'], 1).stderr,
      /cannot verify :effects \[write\]: main -> helper -> read -> env\.read/)
  }
}

const bootstrap = createCompilerSession(readFile)
const diagnostics = []
for (const invalid of [
  '(fn answer [] i32/T false)',
  '(fn answer [] i32/T (+ 1 nope))',
  '(fn answer [] i32/T 1]',
  '(fn answer [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))',
  '(fn answer [(a𐐀b i32/T)] i32/T a🙂b)',
  '(fn answer [(count i32/T) (court i32/T)] i32/T coust)',
  '(fn answer [] i32/T (do (let count 1 count) cont))',
  '(fn answer [] i32/T (let/* [(total 1) (count ttoal)] count))',
  '(fn answer [(count i32/T)] (-> i32/T) (lambda [] cont))',
  '(fn answer [(count i32/T)] (-> i32/T i32/T) (lambda [count] cont))',
  '(fn answer [(count (-> i32/T))] (-> i32/T i32/T) (lambda [count] (cont)))',
  '(fn answer [(count (FnRef i32/T))] i32/T (cont))',
  '(fn answer [(count (-> i32/T))] i32/T ((cont)))',
  '(fn answer [(count (-> i32/T))] i32/T ((cont i32/T)))',
  '(fn (id A) [(x A)] A x) (fn answer [] i32/T (let identity id ((identty i32/T) 42)))',
  '(fn answer [(count i32/T)] i32/T (apply cont))',
  '; 🙂\n(fn answer [] i32/T false)',
]) {
  assert.throws(() => bootstrap.compile(invalid, '{}'), diagnostic => {
    diagnostics.push([invalid, diagnostic.message])
    return true
  })
}

const tool = 'tools/json-sexp.dx'
const conversion = readFile(tool)
const cases = [
  [readFile('tests/scanner-corpus.json'), 0],
  // Split a four-byte scalar across the command's 4096-byte read boundary.
  ['"' + 'a'.repeat(4094) + '🙂"', 0],
  ['{"x":1.00,"x":[false,null,"🙂",9007199254740993]}', 0],
  ['["🙂",]', 1],
  ['{"x":'.repeat(66) + '0' + '}'.repeat(66), 1],
].map(([input, status]) => {
  const result = spawnSync('./dx', ['run', tool], {input, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return {input, status, output: status ? result.stderr : result.stdout}
})

const scanner = {'tools/search.dx': readFile('tools/search.dx'), 'tools/repository.dx': readFile('tools/repository.dx')}
const term = 'memory/'
const hits = execFileSync('./dx', ['search', term, 'tools/search.dx'], {encoding: 'utf8'})

async function checkSessions(command, cwd) {
  const {seed, sources, standardLibrary} = await timed('prepare', () => prepare(command, cwd))
  const sessionStart = performance.now()
  const input = {sources, standardLibrary, diagnostics, conversion, cases, scanner, term, hits}
  writeFileSync(join(cwd, 'input.json'), JSON.stringify(input), {flag: 'wx'})
  const check = fileURLToPath(new URL('./self-host-check.mjs', import.meta.url))
  execFileSync(process.execPath, [check, command], {cwd, env: {PATH: ''}, stdio: 'inherit'})
  function buildTool(path, name) {
    const bytes = execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', path, 'build'])
    writeFileSync(join(cwd, name), bytes, {flag: 'wx'})
  }
  buildTool('tools/find-files.dx', 'find.wasm')
  mkdirSync(join(cwd, 'tree', 'sub'), {recursive: true})
  for (const file of ['one.dx', 'sub/two.dx', 'other.txt', '.hidden.dx']) {
    writeFileSync(join(cwd, 'tree', file), '', {flag: 'wx'})
  }
  const listed = execFileSync('wasmtime', [...features, '--dir', '.', 'find.wasm', '--suffix', '.dx', 'tree'],
    {cwd, encoding: 'utf8'})
  assert.equal(listed, 'tree/one.dx\ntree/sub/two.dx\n')
  const report = 'tools/test-report.dx'
  buildTool(report, 'report.wasm')
  for (const args of [['list'], ['list', '-fnames', 'protocols'], ['show', 'csv'], ['show', 'missing']]) {
    const expected = spawnSync('./dx', ['run', report, ...args], {encoding: 'utf8'})
    const actual = spawnSync('wasmtime', [...features, 'report.wasm', ...args], {cwd, encoding: 'utf8'})
    assert.equal(expected.status, args.includes('missing') ? 2 : 0, expected.stderr)
    assert.equal(actual.status, expected.status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  const checked = new Set()
  function buildExample(name) {
    const path = `app/${name}.dx`
    buildTool(path, name + '.wasm')
    assert.ok(WebAssembly.validate(readFileSync(join(cwd, name + '.wasm'))), path)
    checked.add(name)
    return path
  }
  for (const [name, calls] of [
    ['measure', [
      [['-u', 'bytes', '🙂'], 0], [['--unit=utf16', '🙂'], 0], [['--help'], 0],
      [['--dx-complete', '--unit='], 0], [['--unit=wrong', 'x'], 2],
    ]],
    ['greet', [[[], 0], [['-lLfr'], 0], [['--language=es'], 2]]],
    ['scale', [
      [['-v', '0.1', '-v', '2'], 0], [['--factor=-1.5', '--value=2'], 0], [['-v', 'bad'], 2],
    ]],
    ['in-range', [
      [['--min=0.5', '--max=2'], 0, '0.25\n0.5\n1.5\n2\n2.1\n'],
      [['--min=1'], 1, '2\ninvalid\n'], [['--min=2', '--max=1'], 2],
    ]],
    ['json-total', [
      [[], 0, '{"payments":[{"paid":true,"cents":17},{"paid":false,"cents":9}]}\n'],
      [[], 1, '{"payments":[]}\n{"payments":[{}]}\n'], [[], 1, '{\n'],
    ]],
  ]) {
    const path = buildExample(name)
    for (const [args, status, input = ''] of calls) {
      const expected = spawnSync('./dx', ['run', path, ...args], {input})
      const actual = spawnSync('wasmtime', [...features, name + '.wasm', ...args], {cwd, input})
      assert.equal(expected.status, status, expected.stderr.toString())
      assert.equal(actual.status, status, actual.stderr.toString())
      assert.deepEqual(actual.stdout, expected.stdout)
      assert.deepEqual(actual.stderr, expected.stderr)
    }
  }
  // The HTTP router must run without any host permissions, including for malformed queries.
  assert.equal(execFileSync('./dx', ['effects', '--compiler', command, 'app/http-server.dx', 'router/route'],
    {encoding: 'utf8'}), '(effects)\n')
  // Use identical deterministic hosts without granting access to a real clock or child process.
  const time = buildExample('time')
  execFileSync('./dx', ['build', time, '-o', join(cwd, 'reference.wasm')])
  writeFileSync(join(cwd, 'clock.wat'), `(module (global $tick (mut i64) (i64.const 0))
    (func (export "now") (result i64)
      (global.set $tick (i64.add (global.get $tick) (i64.const 2500000)))
      (global.get $tick)))`, {flag: 'wx'})
  writeFileSync(join(cwd, 'process.wat'),
    '(module (func (export "run") (param i32 i32) (result i32) (i32.const 0)))', {flag: 'wx'})
  for (const [limit, status] of [['1ms', 1], ['3ms', 0]]) {
    for (const file of ['reference.wasm', 'time.wasm']) {
      const result = spawnSync('wasmtime', ['run', ...features,
        '--preload', 'wasi:clocks/monotonic-clock@0.2.0=clock.wat', '--preload', 'dx_process_v1=process.wat',
        file, '--max', limit, '/example'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, status, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr, '2.5 ms\n' + (status ? 'time: exceeded 1 ms\n' : ''))
    }
  }
  function exampleModule(name) {
    const output = join(cwd, name + '.wasm')
    execFileSync('./dx', ['build', '--compiler', command, '--module', 'app/' + name + '.dx', '-o', output])
    checked.add(name)
    return new WebAssembly.Module(readFileSync(output))
  }
  const plugin = exampleModule('extension')
  assert.deepEqual(WebAssembly.Module.imports(plugin), [])
  const {memory, transform} = new WebAssembly.Instance(plugin).exports
  const data = new Uint8Array(memory.buffer)
  assert.equal(data.length, 65536)
  assert.equal(transform(-1), -1)
  assert.equal(transform(data.length + 1), -1)
  data[0] = 0xff
  assert.equal(transform(1), -2)
  data.set(Buffer.from('a->b'))
  assert.equal(Buffer.from(data.slice(0, transform(4))).toString(), 'a→b')
  if (destination) {
    exampleModule('compression')
    exampleModule('supervise')
    for (const file of readdirSync('app')) {
      if (file.endsWith('.dx') && !file.endsWith('.test.dx') && !checked.has(file.slice(0, -3))) buildExample(file.slice(0, -3))
    }
    // An imported standard module checks only reachable bodies.
    // Check each entry directly to cover private helpers and its own namespace.
    const modules = readdirSync('std').filter(file => file.endsWith('.dx'))
    for (const file of modules) {
      execFileSync('./dx', ['check', '--compiler', command, join('std', file)])
    }
    console.log(`Validated ${checked.size} examples and ${modules.length} standard modules with the release compiler`)
  }
  const locate = 'tools/locate.dx'
  buildTool(locate, 'locate.wasm')
  for (const [input, status] of [
    ['{"version":3,"sources":["a🙂.dx"],"mappings":"AAAA"}', 0],
    ['{"version":3,"sources":[17],"mappings":"AAAA"}', 1],
    ['{"version":3,"sources":[]}', 1],
    ['{"version":2147483648}', 1],
    ['[]', 1],
    ['{', 1],
  ]) {
    const options = {input, encoding: 'utf8'}
    const expected = spawnSync('./dx', ['run', locate, '0', '0x2'], options)
    const actual = spawnSync('wasmtime', [...features, 'locate.wasm', '0', '0x2'], {...options, cwd})
    assert.equal(expected.status, status, expected.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  buildTool(tool, 'command.wasm')
  for (const {input, output, status} of cases) {
    const cli = spawnSync('wasmtime', [...features, 'command.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(cli.status, status, cli.stderr)
    assert.equal(cli.stdout, status ? '' : output)
    assert.equal(cli.stderr, status ? output : '')
    const result = spawnSync('wasmtime', ['-W', 'gc=y,function-references=y,tail-call=y',
      '--invoke', 'main', 'json.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(result.status, status, result.stderr)
    // Wasmtime prints the unit result on normal return and nothing on proc_exit.
    assert.equal(result.stdout, status ? '' : output + '0\n')
    if (status) assert.equal(result.stderr, output)
  }
  reportTime('sessions', sessionStart)
  console.log(`dX rebuilt its compile entry twice byte for byte (${seed.length} bytes) and passed session checks`)
}

const cwd = mkdtempSync(join(tmpdir(), 'dx seed '))
try {
  const command = await timed('rebuild', () => rebuildCommand(cwd))
  await checkPhases({
    traits: phase('traits', 'tests/commands.sh', '--compiler', command, 'derived-traits', 'packed-view'),
    runtime: phase('runtime', 'tests/run-wasm.sh', '--compiler', command, '--cross'),
    scripts: () => timed('scripts', () => checkScripts(command, cwd)),
    launcher: phase('launcher', 'tests/commands.sh', '--compiler', command, 'local-compiler', 'launcher',
      'build-session', 'source-map', 'arithmetic-map', 'search', 'search-cache', 'select', 'git-graph', 'git-libraries'),
    compare: phase('compare', 'tests/commands.sh', '--compare', command),
    suites: phase('suites', process.execPath, 'tests/self-host-suite.mjs', command, join(cwd, 'suites')),
    sessions: () => checkSessions(command, cwd),
  }, jobs)
  if (destination) writeFileSync(destination, readFileSync(command), {flag: 'wx'})
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
