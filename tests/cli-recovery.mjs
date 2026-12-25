import assert from 'node:assert/strict'
import {recoveryFixtures, checkFloatRecovery} from './recovery-fixtures.mjs'
import {execFileSync} from 'node:child_process'
import {mkdirSync, readFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {moduleCompiler} from './fixture.mjs'

const compiler = process.argv[3]
const root = resolve(process.argv[2], 'source project')
const compile = moduleCompiler(root, compiler, {precompile: true})

mkdirSync(root, {recursive: true})
const binaryPath = join(root, 'out.wasm')
execFileSync('bash', [fileURLToPath(new URL('./commands/recover-format.sh', import.meta.url)), '--compiler', compiler])
const {recoveredModules, checkContinuations} = recoveryFixtures(root, compiler, compile)

checkContinuations()
checkFloatRecovery(root, recoveredModules, compile)

// The protected body and every legacy handler share a result label.
const legacyTry = `(module
  (import "host" "word" (tag $word (param i32)))
  (import "host" "pair" (tag $pair (param i32 i64)))
  (import "host" "act" (func $act))
  (func (export "choose") (param i32) (result i32)
    block (result i32)
      i32.const 40 i32.const 2
      try (param i32 i32) (result i32)
        call $act i32.add
      catch $word
        local.get 0 br_if 1 i32.const 1 i32.add
      catch $pair
        i32.wrap_i64 i32.add br 0
      catch_all
        i32.const 7
      end
      i32.const 3 i32.add
    end)
  (func (export "nested") (result i32) (local $saved i32)
    try (result i32)
      i32.const 40 throw $word
    catch $word
      local.set $saved
      try (result i32)
        i32.const 2 throw $word
      catch $word
        local.get $saved i32.add
      end
    end)
  (func (export "escape") (result i32)
    try (result i32)
      try (result i32)
        i32.const 41 throw $word
      catch $word
        i32.const 1 i32.add throw $word
      catch_all
        i32.const 0
      end
    catch $word
    end))`
const [legacyOriginal, legacyFull] = recoveredModules(legacyTry)
const [, legacySelection] = recoveredModules(legacyTry, ['choose'])
for (const module of [legacyOriginal, legacyFull, legacySelection]) {
  const word = new WebAssembly.Tag({parameters: ['i32']})
  const pair = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  let thrown
  const api = new WebAssembly.Instance(module, {host: {word, pair, act() {
    if (thrown) throw thrown
  }}}).exports
  assert.equal(api.choose(0), 45)
  thrown = new WebAssembly.Exception(word, [41])
  assert.equal(api.choose(0), 45)
  assert.equal(api.choose(1), 41)
  thrown = new WebAssembly.Exception(pair, [40, 9007199254740994n])
  assert.equal(api.choose(1), 45)
  thrown = new Error('host')
  assert.equal(api.choose(0), 10)
  if (module !== legacySelection) {
    assert.equal(api.nested(), 42)
    assert.equal(api.escape(), 42)
  }
}

execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (func (export "word") (result i32) i32.const 7)
  (func (export "wide") (param i64) (result i64) local.get 0))`})
const providers = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(binaryPath))).exports
for (const module of recoveredModules(`(module
  (import "env" "shared" (func (result i32)))
  (import "env" "shared" (func (param i64) (result i64))))`)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(x => [x.module, x.name, x.kind]),
    [['env', 'shared', 'function'], ['env', 'shared', 'function']])
  let reads = 0
  new WebAssembly.Instance(module, {env: {get shared() { return [providers.word, providers.wide][reads++] }}})
  assert.equal(reads, 2)
  assert.throws(() => new WebAssembly.Instance(module, {env: {}}), WebAssembly.LinkError)
  assert.throws(() => new WebAssembly.Instance(module, {env: {shared: providers.word}}), WebAssembly.LinkError)
}
const mixedImports = `(module
  (import "env" "slot" (global $seed i32))
  (import "env" "slot" (func $observe (param i32)))
  (import "env" "slot" (global $unused (mut i64)))
  (import "env" "done" (func $done))
  (func $init (call $observe (global.get $seed)) (call $done))
  (start $init))`
for (const module of recoveredModules(mixedImports)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => [i.name, i.kind]),
    [['slot', 'global'], ['slot', 'function'], ['slot', 'global'], ['done', 'function']])
  function instantiate(unused) {
    const visits = []
    const fields = [new WebAssembly.Global({value: 'i32'}, 42), n => visits.push(n), unused]
    new WebAssembly.Instance(module, {env: {
      get slot() { visits.push('slot'); return fields.shift() },
      get done() { visits.push('done'); return () => visits.push('start') },
    }})
    return visits
  }
  assert.deepEqual(instantiate(new WebAssembly.Global({value: 'i64', mutable: true}, 7n)),
    ['slot', 'slot', 'slot', 'done', 42, 'start'])
  for (const invalid of [undefined, new WebAssembly.Global({value: 'i64'}, 7n),
    new WebAssembly.Global({value: 'i32', mutable: true}, 7)]) {
    assert.throws(() => instantiate(invalid), WebAssembly.LinkError)
  }
}
