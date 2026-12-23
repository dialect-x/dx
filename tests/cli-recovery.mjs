import assert from 'node:assert/strict'
import {checkValuesRecovery, recoveryFixtures, checkFloatRecovery} from './recovery-fixtures.mjs'
import {execFileSync, spawnSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root, file, compileFile, run, launch, selected as compiler} from './cli-fixture.mjs'
import {moduleCompiler} from './fixture.mjs'
import {compilerArgs} from '../tools/standalone.mjs'
import {compilerSession} from '../tools/standalone-session.mjs'
import {standaloneReader} from '../tools/reader.mjs'

assert.equal(run(`
  (fn/private scale [(x i32/T)] i32/T (* x 5))
  (fn answer [] i32/T (- (scale 9) 3))`), 42)
const compile = moduleCompiler(root, compiler, {precompile: true})
const reverseCli = (...names) => launch('recover', join(root, 'out.wasm'), ...names)
const missing = reverseCli('answer', 'missing')
assert.equal(missing.status, 1)
assert.equal(missing.stdout, '')
assert.equal(missing.stderr, 'unknown export missing\n')
const recovered = reverseCli('answer')
assert.equal(recovered.status, 0, recovered.stderr)
assert.equal(run('--file', file('recovered.dx', recovered.stdout)), 42)
{
  const dx = fileURLToPath(new URL('../dx', import.meta.url))
  const options = {cwd: root, env: {...process.env, DX_COMPILER: compiler}}
  file('pipe source.dx', '(fn answer [] i32/T 42)\n(fn other [] i32/T 0)')
  for (const format of ['wasm', 'wat']) {
    const pipeline = spawnSync('bash', ['-o', 'pipefail', '-c',
      `"$1" build --module "pipe source.dx" --format "$2" -o - | "$1" recover ${format === 'wat' ? '--wat ' : ''}- answer | "$1" build --module - -o -`,
      'pipe', dx, format], options)
    assert.equal(pipeline.status, 0, pipeline.stderr.toString())
    assert.equal(pipeline.stderr.length, 0)
    const api = new WebAssembly.Instance(new WebAssembly.Module(pipeline.stdout)).exports
    assert.equal(api.answer(), 42)
    assert.equal(api.other, undefined)
  }
  const failed = spawnSync('bash', ['-o', 'pipefail', '-c',
    '"$1" build --module "pipe source.dx" -o - | "$1" recover - missing | "$1" build --module - -o -',
    'pipe', dx], options)
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout.length, 0)
  assert.match(failed.stderr.toString(), /unknown export missing/)
  assert.match(failed.stderr.toString(), /<stdin>: empty source stream/)
  const malformed = spawnSync(dx, ['recover', '--wat', '-'], {...options, encoding: 'utf8', input: '(module (func bogus))'})
  assert.equal(malformed.status, 1)
  assert.equal(malformed.stdout, '')
  assert.match(malformed.stderr, /bogus/)
  const source = '(module (func (export "--wat") (result i32) i32.const 42))'
  const named = launch('recover', '--wat', file('no-extension', source), '--wat')
  assert.equal(named.status, 0, named.stderr)
  assert.match(named.stdout, /\(export "--wat" /)
}
{
  const flag = '--custom-descriptors'
  const source = `(module
    (type $t (struct))
    (func (export "make") (result structref) struct.new $t)
    (func (export "${flag}") (param structref) (result i32)
      (block (result arrayref)
        local.get 0 br_on_cast 0 structref arrayref
        drop i32.const 0 return)
      drop i32.const 1)
    (func (export "fail") (param structref) (result i32)
      (block (result (ref struct))
        local.get 0 br_on_cast_fail 0 structref arrayref
        drop i32.const 1 return)
      drop i32.const 0))`
  const input = file('casts.wasm', execFileSync('wasm-tools', ['parse'], {input: source}))
  const strict = launch('recover', input)
  assert.equal(strict.status, 1)
  assert.equal(strict.stdout, '')
  assert.match(strict.stderr, /unsupported operand type/)
  const binary = launch('recover', flag, input)
  assert.equal(binary.status, 0, binary.stderr)
  const wat = file('casts.txt', source)
  for (const flags of [['--wat', flag], [flag, '--wat']]) {
    const text = launch('recover', ...flags, wat)
    assert.equal(text.status, 0, text.stderr)
    assert.equal(text.stdout, binary.stdout)
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(binary.stdout))).exports
  for (const branch of [api[flag], api.fail]) {
    assert.equal(branch(null), 1)
    assert.equal(branch(api.make()), 0)
  }
  const selected = launch('recover', flag, input, flag)
  assert.equal(selected.status, 0, selected.stderr)
  assert.match(selected.stdout, /\(export "--custom-descriptors" /)
  assert.doesNotMatch(selected.stdout, /\(export "fail" /)
  for (const args of [[flag], [flag, flag, input]]) assert.equal(launch('recover', ...args).status, 2)
}
const shared = file('shared.wat', `(module
  (global $count (mut i32) (i32.const 5))
  (func $bump (param i32) (result i32)
    (global.set $count (i32.add (global.get $count) (local.get 0)))
    (global.get $count))
  (func $one (export "one") (export "uno") (result i32) (call $bump (i32.const 1)))
  (func (export "two") (result i32) (call $bump (i32.const 2)))
  (func $init (drop (call $bump (i32.const 3)))) (start $init)
  (func (export "unused") unreachable))`)
const binaryPath = join(root, 'out.wasm')
{
  // A quoted export contains binding syntax that the formatter must leave alone.
  const wat = file('branch and loop.wat', `(module
      ;; This comment disappears during assembly.
      (type $base (sub (struct (field i32))))
      (type $leaf (sub final $base (struct (field i32) (field i32))))
      (func (export "choose") (param i32) (result i32) (local (ref null $base))
        i32.const 41 i32.const 0 struct.new $leaf
        i32.const 42 struct.new $base
        local.get 0 select (result (ref $base)) local.set 1
        block (result (ref $base))
          local.get 1 ref.as_non_null
          local.get 0 br_if 0 drop i32.const 42 struct.new $base
        end struct.get $base 0)
      (func (export "pair (let/* [") (param i32) (result i32 i32)
        local.get 0 loop (param i32) (result i32 i32)
          i32.const 1 i32.sub local.tee 0 local.get 0 br_if 0
          i32.const 42
        end))`)
  const input = execFileSync('wasm-tools', ['parse', wat])
  writeFileSync(binaryPath, input)
  const reader = standaloneReader(compiler)
  for (const names of [[], ['choose']]) {
    const result = reverseCli(...names)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\(let\/\* \[\n    \(/)
    assert.equal(reader.format('recovered.dx', result.stdout), result.stdout)
    const text = launch('recover', wat, ...names)
    assert.equal(text.status, 0, text.stderr)
    assert.equal(text.stdout, result.stdout)
    assert.equal(text.stderr, '')
    for (const bytes of [input, compile(text.stdout)]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(api.choose(1), 41)
      assert.equal(api.choose(0), 42)
      if (!names.length) assert.deepEqual(api['pair (let/* ['](4), [0, 42])
      else if (bytes !== input) assert.equal(api['pair (let/* ['], undefined)
    }
  }
  const unknown = launch('recover', wat, 'choose', 'missing')
  assert.equal(unknown.status, 1)
  assert.equal(unknown.stdout, '')
  assert.equal(unknown.stderr, 'unknown export missing\n')
  const bad = launch('recover', file('broken module.wat', '(module\n  (func bogus))'))
  assert.equal(bad.status, 1)
  assert.equal(bad.stdout, '')
  assert.match(bad.stderr, /broken module\.wat:2:\d+/)
  assert.match(bad.stderr, /bogus/)
  for (const [source, message] of [
    ['(module (func (export "dup")) (func (export "dup")))', 'duplicate Wasm export dup'],
    ['(module (export "bad" (func 42)))', 'unknown Wasm function index 42'],
  ]) {
    const invalid = launch('recover', file('invalid interface.wat', source))
    assert.equal(invalid.status, 1)
    assert.equal(invalid.stdout, '')
    assert.equal(invalid.stderr, message + '\n')
  }
}
const {reverse, recoveredModules, checkContinuations} = recoveryFixtures(root, compiler, compile)

// Each edit of the same recovered file can use one Wasmtime compiler session.
// Keep distinct entry files and the launcher round trips on their one-shot paths.
const privateEntry = 'private-functions.dx'
const session = compilerSession(compilerArgs(compiler, {root, file: privateEntry}, 'session', [], {builder: true}))
await using builds = {request: session.request, [Symbol.asyncDispose]: session.finish}
async function buildRecovered(source, path = privateEntry) {
  const entry = file(path, source)
  if (path !== privateEntry) return new WebAssembly.Module(compileFile('--file', entry))
  const reply = await builds.request('module')
  assert.equal(reply.ok, true, reply.diagnostic)
  const bytes = Buffer.from(reply.wasm, 'base64')
  file('out.wasm', bytes)
  return new WebAssembly.Module(bytes)
}

{
  // A UTF-8 sequence in the label and a surrogate pair in the source cross transfer pages.
  const label = 'λx' + '🙂'.repeat(16384)
  const input = `(module (func (export "") (export "${label}") (result i32) i32.const 42))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input})
  assert.deepEqual(reverse(label, ''), {
    status: 0, stderr: '',
    stdout: `(fn/private f0 [] i32/T\n  42)\n(export "${label}" f0)\n(export "" f0)\n`,
  })
  assert.deepEqual(reverse('', label + '!'), {status: 1, stdout: '', stderr: `unknown export ${label}!\n`})
}
{
  const header = [0, 97, 115, 109, 1, 0, 0, 0]
  for (const [bytes, message] of [
    [[], 'unexpected end of Wasm input at byte 0'],
    [[0], 'unexpected end of Wasm input at byte 0'],
    [[1, 2, 3, 4], 'invalid Wasm magic at byte 0'],
    [header.slice(0, 6), 'unexpected end of Wasm input at byte 4'],
    [[...header.slice(0, 4), 2, 0, 0, 0], 'unsupported Wasm version at byte 4'],
    [[...header, 1, 128, 128, 128, 128, 128], 'Wasm section length exceeds five bytes at byte 13'],
    [[...header, 1, 128, 128, 128, 128, 16], 'Wasm section length exceeds u32 at byte 13'],
    [[...header, 1, 2, 0], 'truncated Wasm section payload at byte 10'],
    [[...header, 14, 0], 'unknown Wasm section at byte 8'],
    [[...header, 1, 1, 0, 1, 1, 0], 'duplicate or out-of-order Wasm section at byte 11'],
  ]) {
    writeFileSync(binaryPath, Buffer.from(bytes))
    for (const names of [[], ['answer']]) {
      assert.deepEqual(reverse(...names), {status: 1, stdout: '', stderr: message + '\n'})
    }
  }
}
checkContinuations()
{
  let bytes = execFileSync('wasm-tools', ['parse'], {input: `(module
    (import "host" "supply" (func $supply (result i32 i64)))
    (func (export "run") (result i32)
      call $supply i32.wrap_i64 i32.add))`})
  for (let pass = 0; pass < 2; pass++) {
    writeFileSync(binaryPath, bytes)
    const recovered = reverse('run')
    assert.equal(recovered.status, 0, recovered.stderr)
    bytes = compileFile('--file', file('import-binding.dx', recovered.stdout))
    const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
    const [, index] = wat.match(/\(export "run" \(func (\d+)\)\)/)
    const body = wat.split(`  (func (;${index};)`)[1].split('\n  )')[0]
    assert.match(body, /\bcall 0\b/)
    assert.doesNotMatch(body, /struct\.new/)
    let calls = 0
    const host = {supply() { calls++; return [19, 4294967319n] }}
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
    assert.equal(api.run(), 42)
    assert.equal(calls, 1)
  }
}
for (const [result, produce, consume] of [
  ['i64', 'i64.const 23', 'i32.wrap_i64'],
  ['(ref null $a)', 'i32.const 23 array.new_fixed $a 1', 'i32.const 0 array.get $a'],
]) {
  const types = `(type $a (array (mut i32))) (type $f (func (result i32 ${result})))`
  const provider = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (func (export "supply") (type $f) i32.const 19 ${produce}))`})
  const {supply} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  let bytes = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (table (export "slots") 1 funcref)
    (func (export "run") (result i32)
      i32.const 0 call_indirect (type $f) ${consume} i32.add))`})
  for (let pass = 0; pass <= (2); pass++) {
    if (pass) {
      writeFileSync(binaryPath, bytes)
      const recovered = pass === 1 ? reverse() : reverse('slots', 'run')
      assert.equal(recovered.status, 0, recovered.stderr)
      if (result !== 'i64') assert.match(recovered.stdout, /\(type\/alias\/private \S+ \(array\/T i32\/T\)\)/)
      bytes = compileFile('--file', file('table-binding.dx', recovered.stdout))
      assert.doesNotMatch(execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'}), /struct\.new/)
    }
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.throws(() => api.run(), WebAssembly.RuntimeError)
    api.slots.set(0, supply)
    assert.equal(api.run(), 42)
  }
}
{
  // Equivalent groups can share a signature, but same-shaped siblings occupy distinct slots.
  const group = '(rec (type $s (struct (field i32))) (type $t (struct (field i32))))'
  const alias = group.replace('$s', '$a').replace('$t', '$b')
  const original = execFileSync('wasm-tools', ['parse'], {input: `(module ${group} ${alias}
    (type $f (func (result (ref null $a))))
    (func $same (result (ref null $s)) i32.const 42 struct.new $s)
    (func $other (result (ref null $t)) i32.const -1 struct.new $t)
    (table 2 funcref) (elem (i32.const 0) func $same $other)
    (func (export "run") (param i32) (result i32)
      local.get 0 call_indirect (type $f) struct.get $s 0))`})
  writeFileSync(binaryPath, original)
  const recovered = reverse('run')
  assert.equal(recovered.status, 0, recovered.stderr)
  assert.equal(recovered.stdout.match(/:wasm\/structural/g).length, 2)
  assert.equal(recovered.stdout.match(/\(wasm\/rec /g).length, 1)
  for (const bytes of [original, compileFile('--file', file('record-slots.dx', recovered.stdout))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(run(0), 42)
    assert.throws(() => run(1), WebAssembly.RuntimeError)
  }
  const bytes = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $s (struct (field (mut i32))))
    (type $f (func (result (ref null $s))))
    (table 1 funcref)
    (func (export "run") i32.const 0 call_indirect (type $f) drop))`})
  assert.ok(WebAssembly.validate(bytes))
  writeFileSync(binaryPath, bytes)
  assert.deepEqual(reverse('run'), {
    status: 1, stdout: '', stderr: 'unsupported call target or signature at index 1\n',
  })
}
{
  // Repeated recovery must preserve the result vector without growing a chain of i32 comparisons.
  let choice = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func (export "choose") (param i32) (result i32 i64)
      local.get 0
      if (result i32 i64)
        i32.const 1 i64.const 2
      else
        i32.const 3 i64.const 4
      end))`})
  for (let pass = 0; pass < 2; pass++) {
    writeFileSync(binaryPath, choice)
    const recovered = reverse('choose')
    assert.equal(recovered.status, 0, recovered.stderr)
    const rebuilt = compileFile('--file', file('choice.dx', recovered.stdout))
    const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
    assert.doesNotMatch(wat, /\(struct\b|struct\.(new|get)/)
    const {choose} = new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports
    assert.deepEqual(choose(0), [3, 4n])
    assert.deepEqual(choose(1), [1, 2n])
    assert.deepEqual(choose(-7), [1, 2n])
    if (pass) assert.deepEqual(rebuilt, choice)
    choice = rebuilt
  }
  // Recover a private helper alone and again with its native entry exported.
  for (const expose of [false, true]) {
    let bytes = execFileSync('wasm-tools', ['parse'], {input: `(module
      (func $supply ${expose ? '(export "supply")' : ''} (param i32) (result i32 i64)
        local.get 0 i64.const 23)
      (func (export "run") (result i32)
        i32.const 19 call $supply i32.wrap_i64 i32.add))`})
    for (let pass = 0; pass < 2; pass++) {
      writeFileSync(binaryPath, bytes)
      const recovered = reverse()
      assert.equal(recovered.status, 0, recovered.stderr)
      bytes = compileFile('--file', file('fresh-results.dx', recovered.stdout))
      const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
      assert.doesNotMatch(wat, /\(struct\b|struct\.(new|get)/)
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(api.run(), 42)
      if (expose) assert.deepEqual(api.supply(17), [17, 23n])
      else assert.equal(api.supply, undefined)
    }
  }
  // Destructuring a native result vector must not introduce a nominal pair into the next recovery pass.
  const types = `(type $a (array (mut i32)))
    (type $f (func (result i32 (ref null $a) i64)))`
  const supply = new WebAssembly.Instance(new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {
    input: `(module ${types}
      (func (export "supply") (type $f)
        i32.const 19 i32.const 23 array.new_fixed $a 1 i64.const 77))`,
  }))).exports.supply
  let bytes = execFileSync('wasm-tools', ['parse'], {
    input: `(module ${types}
      (func (export "sum") (param (ref $f)) (result i32)
        local.get 0 call_ref $f drop i32.const 0 array.get $a i32.add))`,
  })
  for (let pass = 0; pass < 2; pass++) {
    writeFileSync(binaryPath, bytes)
    const recovered = reverse('sum')
    assert.equal(recovered.status, 0, recovered.stderr)
    bytes = compileFile('--file', file('native-binding.dx', recovered.stdout))
    const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
    assert.doesNotMatch(wat, /struct\.new/)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.sum(supply), 42)
  }
}
{
  const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func (export "lane") (param v128) (result i32) local.get 0 i8x16.extract_lane_u 15)
    (func (export "ok") (result i32) i32.const 42))`})
  const opcode = binary.indexOf(Buffer.from([253, 22, 15]))
  assert.ok(opcode >= 0)
  binary[opcode + 2] = 16
  assert.equal(WebAssembly.validate(binary), false)
  writeFileSync(binaryPath, binary)
  assert.deepEqual(reverse('lane'), {
    status: 1, stdout: '', stderr: `invalid SIMD lane index at byte ${opcode + 2}\n`,
  })
  assert.equal(reverse('ok').status, 0)
}
{
  const binary = execFileSync('wasm-tools', ['parse'], {input:
    '(module (func (export "sync") atomic.fence))'})
  const opcode = binary.indexOf(Buffer.from([254, 3, 0]))
  assert.ok(opcode >= 0)
  binary[opcode + 2] = 1
  writeFileSync(binaryPath, binary)
  assert.deepEqual(reverse('sync'), {
    status: 1, stdout: '', stderr: `invalid atomic fence flags at byte ${opcode + 2}\n`,
  })
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    '(module (type $s (struct (field i32))) (func (export "run") (result i32) i32.const 42 struct.new $s struct.get $s 0))'})
  const record = reverse('run')
  assert.equal(record.status, 0, record.stderr)
  assert.equal(new WebAssembly.Instance(await buildRecovered(record.stdout)).exports.run(), 42)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (type $a (array (mut v128))) (data $seed "xabcdefghijklmnop")
      (func (export "load") (result i32)
        i32.const 1 i32.const 1 array.new_data $a $seed
        i32.const 0 array.get $a i32x4.extract_lane 3))`})
  const vector = reverse('load')
  assert.equal(vector.status, 0, vector.stderr)
  assert.equal(new WebAssembly.Instance(await buildRecovered(vector.stdout)).exports.load(), 0x706f6e6d)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (type $buf (array (mut i8))) (type $hooks (array (mut funcref)))
      (func $read (result i32) i32.const 511 array.new_fixed $buf 1 i32.const 0 array.get_s $buf)
      (elem $entries func $read)
      (func (export "hook") (result funcref)
        i32.const 0 i32.const 1 array.new_elem $hooks $entries i32.const 0 array.get $hooks))`})
  const hooks = reverse('hook')
  assert.equal(hooks.status, 0, hooks.stderr)
  assert.match(hooks.stdout, /byte-array\/literal/)
  assert.equal(new WebAssembly.Instance(await buildRecovered(hooks.stdout)).exports.hook()(), -1)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module
      (type $step (func (param i32) (result i32)))
      (type $hooks (array (mut (ref null $step))))
      (func $inc (type $step) local.get 0 i32.const 1 i32.add)
      (elem $entries (ref null $step) (ref.func $inc) (ref.null $step))
      (func (export "hooks") (result (ref $hooks))
        i32.const 0 i32.const 2 array.new_elem $hooks $entries)
      (func (export "use") (param (ref $hooks) i32) (result i32)
        i32.const 41 local.get 0 local.get 1 array.get $hooks call_ref $step))`})
  const typed = reverse('hooks', 'use')
  assert.equal(typed.status, 0, typed.stderr)
  const {hooks, use} = new WebAssembly.Instance(await buildRecovered(typed.stdout)).exports
  const entries = hooks()
  assert.equal(use(entries, 0), 42)
  assert.throws(() => use(entries, 1), WebAssembly.RuntimeError)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module
      (type $step (func (param i32) (result i32)))
      (table $slots (export "slots") 2 (ref null $step))
      (func $double (type $step) local.get 0 i32.const 2 i32.mul)
      (elem (table $slots) (i32.const 0) (ref $step) (ref.func $double))
      (func (export "run") (param i32) (result i32)
        i32.const 21 local.get 0 table.get $slots call_ref $step))`})
  const typed = reverse('slots', 'run')
  assert.equal(typed.status, 0, typed.stderr)
  const {slots, run} = new WebAssembly.Instance(await buildRecovered(typed.stdout)).exports
  assert.equal(run(0), 42)
  assert.throws(() => run(1), WebAssembly.RuntimeError)
  slots.set(1, slots.get(0))
  assert.equal(run(1), 42)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module
      (type $src (array (mut (ref i31))))
      (type $dst (array (mut eqref)))
      (func (export "copy") (param i32) (result eqref) (local (ref $dst))
        i32.const 2 array.new_default $dst local.tee 1 i32.const 1
        i32.const 42 ref.i31 array.new_fixed $src 1 i32.const 0 i32.const 1 array.copy $dst $src
        local.get 1 local.get 0 array.get $dst))`})
  const result = reverse('copy')
  assert.equal(result.status, 0, result.stderr)
  const {copy} = new WebAssembly.Instance(await buildRecovered(result.stdout)).exports
  assert.equal(copy(0), null)
  assert.equal(copy(1), 42)
  assert.throws(() => copy(2), WebAssembly.RuntimeError)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (type $s (struct (field i8)))
      (func (export "run") (result i32) i32.const 298 struct.new $s struct.get_u $s 0))`})
  const packed = reverse('run')
  assert.equal(packed.status, 0, packed.stderr)
  assert.match(packed.stdout, /:packed 8/)
  assert.equal(new WebAssembly.Instance(await buildRecovered(packed.stdout)).exports.run(), 42)
}
{
  const wat = String.raw`(module
    (type $a (array (mut i16)))
    (type $b (array (mut i16)))
    (type $bytes (array (mut i8)))
    (data $seed "\00\ff\ff\00\80")
    (func (export "make") (result (ref $a))
      i32.const 1 i32.const 2 array.new_data $a $seed)
    (func (export "init") (param (ref $a))
      local.get 0 i32.const 0 i32.const 3 i32.const 1 array.init_data $b $seed)
    (func (export "read") (param (ref $b) i32) (result i32 i32)
      local.get 0 local.get 1 array.get_s $a
      local.get 0 local.get 1 array.get_u $b)
    (func (export "edit") (param (ref $a)) (result (ref $a))
      (local $out (ref $b))
      i32.const 4 array.new_default $b local.tee $out
      i32.const 0 local.get 0 i32.const 0 i32.const 2 array.copy $b $a
      local.get $out i32.const 2 i32.const 65537 array.set $a
      local.get $out i32.const 3 i32.const -2 i32.const 1 array.fill $a
      local.get $out)
    (func (export "length") (result i32) i32.const 7 i32.const 3 array.new $a array.len)
    (func (export "fixed") (result (ref $a)) i32.const 65538 array.new_fixed $a 1)
    (func (export "byte") (result (ref $bytes)) i32.const 2 array.new_default $bytes))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const recovered = reverse()
  assert.equal(recovered.status, 0, recovered.stderr)
  assert.equal(recovered.stdout.match(/u16-array\/T/g)?.length, 1, recovered.stdout)
  assert.match(recovered.stdout, /byte-array\/T/)
  {
    const instances = [readFileSync(binaryPath), compile(recovered.stdout)].map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
    for (const [make, use] of [instances, instances.toReversed()]) {
      const xs = make.make()
      assert.deepEqual(use.read(xs, 0), [-1, 65535])
      assert.deepEqual(use.read(xs, 1), [-32768, 32768])
      const out = use.edit(xs)
      assert.deepEqual([0, 1, 2, 3].map(i => make.read(out, i)[1]), [65535, 32768, 1, 65534])
      use.init(xs)
      assert.deepEqual(make.read(xs, 0), [-32768, 32768])
      assert.equal(make.length(), 3)
      assert.deepEqual(use.read(make.fixed(), 0), [2, 2])
      assert.throws(() => use.read(make.byte(), 0), TypeError)
      assert.throws(() => use.read(xs, 2), WebAssembly.RuntimeError)
    }
  }
}
// Keep exception references inside Wasm and observe the trap from throwing null.
{
  const providers = recoveredModules(`(module
    (global (export "seed") nullexnref (ref.null noexn))
    (table (export "items") 1 nullexnref)
    (func (export "supply") (result nullexnref) ref.null noexn))`)
  const consumers = recoveredModules(`(module
    (import "env" "supply" (func $supply (result nullexnref)))
    (import "env" "seed" (global $seed nullexnref))
    (import "env" "items" (table $items 1 nullexnref))
    (global $wide (export "wide") exnref (global.get $seed))
    (global $cell (export "cell") (mut nullexnref) (ref.null noexn))
    (table $slots (export "slots") 1 exnref)
    (func $id (export "id") (param nullexnref) (result nullexnref) local.get 0)
    (func (export "read") (result i32)
      call $supply call $id global.set $cell global.get $cell ref.is_null)
    (func (export "copy") (result i32)
      i32.const 0 i32.const 0 i32.const 1 table.copy $slots $items
      i32.const 0 table.get $slots ref.test (ref null noexn))
    (func (export "cast") (result i32) global.get $wide ref.cast (ref null noexn) ref.is_null)
    (func (export "raise") i32.const 0 table.get $items throw_ref))`)
  for (const [i, consumer] of consumers.entries()) {
    const env = new WebAssembly.Instance(providers[1 - i]).exports
    const api = new WebAssembly.Instance(consumer, {env}).exports
    assert.equal(api.read(), 1)
    assert.equal(api.copy(), 1)
    assert.equal(api.cast(), 1)
    assert.throws(api.raise, WebAssembly.RuntimeError)
  }
}
// Diagnose a wrong index width at the instruction that consumes it.
for (const [body, position] of [
  ['i32.const 0 table.get 0 drop', 1],
  ['i64.const 0 ref.null func i32.const 1 table.fill 0', 3],
  ['table.size 0 i32.eqz drop', 1],
  ['i32.const 0 call_indirect (type 0)', 1],
  ['i64.const 0 i32.const 0 i64.const 1 table.copy 0 1', 3],
  ['i64.const 0 i64.const 0 i32.const 1 table.init 0 0', 3],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
    (type (func)) (table i64 1 funcref) (table 1 funcref) (elem func)
    (func (export "bad") ${body}))`})
  assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: 'unsupported operand type at instruction ' + position + '\n'})
}
// Exercise both directions of a link with 64-bit table indices.
{
  const providers = recoveredModules(`(module
    (table (export "slots") i64 3 5 funcref)
    (func $next (param i32) (result i32) local.get 0 i32.const 1 i32.add)
    (elem (i64.const 0) $next))`)
  const consumers = recoveredModules(`(module
    (type $step (func (param i32) (result i32)))
    (import "host" "slots" (table $slots i64 3 5 funcref))
    (import "host" "base" (global $base i64))
    (export "view" (table $slots))
    (table $small 1 funcref)
    (func $twice (type $step) local.get 0 i32.const 2 i32.mul)
    (elem (table $slots) (global.get $base) func $twice)
    (elem $seed func $twice)
    (func (export "run") (param i64 i32) (result i32)
      local.get 1 local.get 0 return_call_indirect $slots (type $step))
    (func (export "grow") (param i64) (result i64)
      ref.null func local.get 0 table.grow $slots)
    (func (export "fill") (param i64 i64)
      local.get 0 i64.const 0 table.get $slots local.get 1 table.fill $slots)
    (func (export "init") (param i64)
      local.get 0 i32.const 0 i32.const 1 table.init $slots $seed)
    (func (export "copy") (param i64) (result i64)
      i32.const 0 i64.const 0 i32.const 1 table.copy $small $slots
      i64.const 2 i32.const 0 i32.const 1 table.copy $slots $small
      local.get 0 i64.const 1 i64.const 2 table.copy $slots $slots
      table.size $slots))`)
  for (const [i, consumer] of consumers.entries()) {
    const {slots} = new WebAssembly.Instance(providers[1 - i]).exports
    const {view, run, grow, fill, init, copy} = new WebAssembly.Instance(consumer, {host: {slots, base: 1n}}).exports
    assert.equal(view, slots)
    assert.equal(run(0n, 41), 42)
    assert.equal(run(1n, 21), 42)
    assert.equal(grow(2n), 3n)
    assert.equal(grow(1n), -1n)
    assert.equal(copy(2n), 5n)
    assert.equal(run(2n, 21), 42)
    assert.equal(run(3n, 41), 42)
    assert.throws(() => fill(4n, 2n), WebAssembly.RuntimeError)
    assert.equal(slots.get(4n), null)
    fill(3n, 2n)
    assert.equal(run(4n, 41), 42)
    init(4n)
    assert.equal(run(4n, 21), 42)
    assert.throws(() => run(4294967296n, 41), WebAssembly.RuntimeError)
    assert.throws(() => init(4294967296n), WebAssembly.RuntimeError)
    assert.throws(() => fill(0n, 4294967296n), WebAssembly.RuntimeError)
    assert.equal(run(0n, 41), 42)
  }
}
// Link each recovered half against the original module on the other side.
{
  const providers = recoveredModules(`(module
    (global (export "seed") nullfuncref (ref.null nofunc))
    (table (export "items") 1 nullfuncref)
    (func (export "identity") (param i32) (result i32) local.get 0))`)
  const consumers = recoveredModules(`(module
    (type $f (func (param i32) (result i32)))
    (import "env" "supply" (func $supply (result nullfuncref)))
    (import "env" "tick" (func $tick (result i32)))
    (import "env" "seed" (global $seed nullfuncref))
    (import "env" "items" (table $items 1 nullfuncref))
    (global (export "cell") (mut nullfuncref) (ref.null nofunc))
    (global (export "wide") funcref (global.get $seed))
    (global (export "typed") (ref null $f) (global.get $seed))
    (table (export "slots") 2 nullfuncref)
    (func (export "id") (param nullfuncref) (result nullfuncref) local.get 0)
    (func (export "read") (result nullfuncref) call $supply)
    (func (export "asTyped") (param nullfuncref) (result (ref null $f)) local.get 0)
    (func (export "asWide") (param nullfuncref) (result funcref) local.get 0)
    (func (export "cast") (param funcref) (result nullfuncref) local.get 0 ref.cast (ref null nofunc))
    (func (export "test") (param funcref) (result i32) local.get 0 ref.test (ref null nofunc))
    (table $callbacks (export "callbacks") 2 (ref null $f) (global.get $seed))
    (func (export "copy") i32.const 0 i32.const 0 i32.const 1 table.copy $callbacks $items)
    (func (export "fromTyped") (param (ref null $f)) (result nullfuncref) local.get 0 ref.cast (ref null nofunc))
    (func (export "known") (param nullfuncref) (result (ref null $f)) local.get 0 ref.cast (ref null $f))
    (func (export "local") (result nullfuncref) (local nullfuncref) local.get 0)
    (func (export "empty") (param (ref nofunc)) (result (ref $f)) local.get 0)
    (func (export "invoke") (param nullfuncref) (result i32) call $tick local.get 0 call_ref $f)
    (func (export "indirect") (result i32) call $tick i32.const 0 call_indirect $items (type $f))
    (func (export "get") (result nullfuncref) i32.const 0 table.get $items))`)
  for (const [i, consumer] of consumers.entries()) {
    const provider = new WebAssembly.Instance(providers[1 - i]).exports
    let supplied = null
    let ticks = 0
    const env = {...provider, supply: () => supplied, tick: () => ++ticks}
    const api = new WebAssembly.Instance(consumer, {env}).exports
    assert.equal(api.get(), null)
    assert.equal(api.read(), null)
    assert.equal(api.id(null), null)
    assert.equal(api.asTyped(null), null)
    assert.equal(api.asWide(null), null)
    assert.equal(api.wide.value, null)
    assert.equal(api.typed.value, null)
    assert.equal(api.cast(null), null)
    assert.equal(api.test(null), 1)
    assert.equal(api.fromTyped(null), null)
    assert.equal(api.known(null), null)
    assert.equal(api.local(), null)
    assert.throws(() => api.empty(null), TypeError)
    assert.throws(() => api.invoke(null), WebAssembly.RuntimeError)
    assert.equal(ticks, 1)
    assert.throws(api.indirect, WebAssembly.RuntimeError)
    assert.equal(ticks, 2)
    api.callbacks.set(0, provider.identity)
    api.copy()
    assert.equal(api.callbacks.get(0), null)
    assert.throws(() => api.fromTyped(provider.identity), WebAssembly.RuntimeError)
    supplied = provider.identity
    assert.equal(api.test(supplied), 0)
    assert.throws(() => api.cast(supplied), WebAssembly.RuntimeError)
    assert.throws(api.read, TypeError)
    assert.throws(() => api.id(supplied), TypeError)
    assert.throws(() => { api.cell.value = supplied }, TypeError)
    assert.throws(() => api.slots.set(0, supplied), TypeError)
  }
}
// An external null is the only value shared across these host boundaries.
{
  const providers = recoveredModules(`(module
    (global (export "seed") nullexternref (ref.null noextern))
    (table (export "items") 1 nullexternref))`)
  const consumers = recoveredModules(`(module
    (import "env" "read" (func $supply (result nullexternref)))
    (import "env" "seed" (global $seed nullexternref))
    (import "env" "items" (table $items 1 nullexternref))
    (global $cell (export "cell") (mut nullexternref) (ref.null noextern))
    (global (export "wide") externref (global.get $seed))
    (global (export "inside") anyref (any.convert_extern (global.get $seed)))
    (table (export "slots") 2 nullexternref)
    (func (export "id") (param nullexternref) (result nullexternref) local.get 0)
    (func (export "read") (result nullexternref) call $supply)
    (func (export "bridge") (param nullexternref) (result anyref) local.get 0 any.convert_extern)
    (func (export "cast") (param externref) (result nullexternref) local.get 0 ref.cast (ref null noextern))
    (func (export "test") (param externref) (result i32) local.get 0 ref.test (ref null noextern))
    (func (export "write") (param nullexternref) local.get 0 global.set $cell)
    (func (export "get") (result nullexternref) i32.const 0 table.get $items))`)
  for (const [i, consumer] of consumers.entries()) {
    const provider = new WebAssembly.Instance(providers[1 - i]).exports
    let supplied = null
    const env = {...provider, read: () => supplied}
    const api = new WebAssembly.Instance(consumer, {env}).exports
    assert.equal(api.read(), null)
    assert.equal(api.get(), null)
    assert.equal(api.id(null), null)
    assert.equal(api.wide.value, null)
    assert.equal(api.inside.value, null)
    assert.equal(api.bridge(null), null)
    assert.equal(api.test(null), 1)
    assert.equal(api.cast(null), null)
    api.write(null)
    for (const value of [undefined, false, 0, 'handle', {}]) {
      supplied = value
      assert.throws(api.read, TypeError)
      assert.equal(api.test(value), 0)
      assert.throws(() => api.id(value), TypeError)
      assert.throws(() => api.cast(value), WebAssembly.RuntimeError)
      assert.throws(() => { api.cell.value = value }, TypeError)
      assert.throws(() => api.slots.set(0, value), TypeError)
    }
  }
}
// Internal bottom references keep their declared heap at module boundaries.
{
  const modules = recoveredModules(`(module
    (type $a (array (mut nullref)))
    (type $s (struct (field nullref)))
    (global $cell (export "cell") (mut nullref) (ref.null none))
    (global $null (export "empty") nullref (ref.null none))
    (global (export "packed") i31ref (global.get $null))
    (table (export "slots") 2 nullref)
    (func (export "id") (param nullref) (result nullref) local.get 0)
    (func (export "isnull") (result i32) global.get $cell ref.is_null)
    (func (export "cast") (param anyref) (result nullref) local.get 0 ref.cast (ref null none))
    (func (export "write") (param nullref) local.get 0 global.set $cell)
    (func (export "table-get") (result nullref) i32.const 0 table.get 0)
    (func (export "make") (result (ref $a)) i32.const 1 array.new_default $a)
    (func (export "read") (param (ref $a)) (result nullref) local.get 0 i32.const 0 array.get $a)
    (func (export "box") (result (ref $s)) ref.null none struct.new $s)
    (func (export "unbox") (param (ref $s)) (result nullref) local.get 0 struct.get $s 0)
    (func (export "impossible") (param nullref) (result (ref none)) local.get 0 ref.as_non_null))`)
  const instances = modules.map(module => new WebAssembly.Instance(module).exports)
  for (const [make, use] of [instances, instances.toReversed()]) {
    assert.equal(use.id(make.empty.value), null)
    assert.equal(use.packed.value, null)
    use.write(null)
    assert.equal(use.isnull(), 1)
    assert.equal(use['table-get'](), null)
    assert.equal(use.read(make.make()), null)
    assert.equal(use.unbox(make.box()), null)
    assert.equal(use.cast(null), null)
    assert.throws(() => use.cast(42), WebAssembly.RuntimeError)
    assert.throws(() => use.impossible(null), WebAssembly.RuntimeError)
    assert.throws(() => use.id(42), TypeError)
    assert.throws(() => { use.cell.value = 42 }, TypeError)
    assert.throws(() => use.slots.set(0, 42), TypeError)
  }
}
{
  const wat = `(module
    (type $xs (array (mut i32)))
    (import "host" "seed" (global $seed (ref extern)))
    (global $inside (ref any) (any.convert_extern (global.get $seed)))
    (global $outside externref (extern.convert_any (global.get $inside)))
    (global $packed (ref extern) (extern.convert_any (ref.i31 (i32.const 42))))
    (global $empty anyref (any.convert_extern (ref.null noextern)))
    (table $slots 3 anyref (any.convert_extern (global.get $seed)))
    (elem (table $slots) (i32.const 1) (ref any)
      (any.convert_extern (global.get $packed)))
    (elem (table $slots) (i32.const 2) anyref
      (any.convert_extern (extern.convert_any (ref.null any))))
    (func (export "slot") (param i32) (result anyref) local.get 0 table.get $slots)
    (func (export "outside") (result externref) global.get $outside)
    (func (export "empty") (result anyref) global.get $empty)
    (func (export "internal") (param externref) (result anyref) local.get 0 any.convert_extern)
    (func (export "external") (param anyref) (result externref) local.get 0 extern.convert_any)
    (func (export "required") (param (ref extern)) (result (ref any)) local.get 0 any.convert_extern)
    (func (export "make") (result (ref extern)) i32.const 42 array.new_fixed $xs 1 extern.convert_any)
    (func (export "read") (param (ref extern)) (result i32)
      local.get 0 any.convert_extern ref.cast (ref $xs) i32.const 0 array.get $xs))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const recovered = reverse()
  assert.equal(recovered.status, 0, recovered.stderr)
  assert.match(recovered.stdout, /any\/of-extern/)
  assert.match(recovered.stdout, /extern\/of-any/)
  const selected = reverse('outside')
  assert.equal(selected.status, 0, selected.stderr)
  {
    const seed = {}
    const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {seed}}).exports
    assert.equal(load(compile(selected.stdout)).outside(), seed)
    const instances = [readFileSync(binaryPath), compile(recovered.stdout)].map(load)
    for (const [make, use] of [instances, instances.toReversed()]) {
      assert.equal(use.slot(0), seed)
      assert.equal(use.slot(1), 42)
      assert.equal(use.slot(2), null)
      assert.equal(use.outside(), seed)
      assert.equal(use.empty(), null)
      const xs = make.make()
      assert.equal(use.read(xs), 42)
      assert.throws(() => use.read(seed), WebAssembly.RuntimeError)
      assert.throws(() => use.required(null), TypeError)
      for (const x of [null, seed, xs, 42, true, 'abc', undefined, -0, NaN]) {
        assert.equal(use.external(make.internal(x)), x)
        assert.equal(use.internal(make.external(x)), x)
        if (x !== null) assert.equal(use.required(x), x)
      }
    }
  }
}
// The child proves its parent membership while the wider source controls the failed path.
{
  const wat = `(module
    (type $base (sub (struct (field i32))))
    (type $leaf (sub final $base (struct (field i32) (field i64))))
    (type $items (sub (array (mut i32))))
    (type $lane (sub final $items (array (mut i32))))
    (type $words (array (mut i32)))
    (global $calls (export "calls") (mut i32) (i32.const 0))
    (func (export "point") (result (ref $leaf)) i32.const 42 i64.const 1 struct.new $leaf)
    (func (export "lane") (result (ref $lane)) i32.const 41 i32.const 1 array.new $lane)
    (func (export "words") (result (ref $words)) i32.const 43 i32.const 1 array.new $words)
    (func $next (param (ref null $leaf)) (result (ref null $leaf))
      global.get $calls i32.const 1 i32.add global.set $calls local.get 0)
    (func (export "up") (param (ref null $leaf)) (result (ref null $base))
      local.get 0 call $next br_on_cast 0 anyref (ref $base)
      drop ref.null $base)
    (func (export "present") (param (ref null $leaf)) (result i32)
      local.get 0 ref.test (ref $base))
    (func (export "required") (param (ref null $lane)) (result (ref $items))
      local.get 0 ref.cast (ref $items))
    (func (export "first") (param (ref null $lane)) (result i32)
      block (result (ref null $items))
        local.get 0 br_on_cast_fail 0 (ref null $items) (ref $lane)
        i32.const 0 array.get $lane return
      end ref.is_null)
    (func (export "read") (param arrayref) (result i32)
      block (result (ref $words))
        local.get 0 br_on_cast 0 anyref (ref $words)
        drop i32.const -1 return
      end i32.const 0 array.get $words)
    (func (export "other") (param arrayref) (result arrayref)
      local.get 0 br_on_cast_fail 0 arrayref (ref null $words) drop ref.null array))`
  const pair = recoveredModules(wat).map(module => new WebAssembly.Instance(module).exports)
  for (const [make, use] of [pair, pair.toReversed()]) {
    const point = make.point()
    const lane = make.lane()
    const words = make.words()
    assert.equal(use.up(point), point)
    assert.equal(use.up(null), null)
    assert.equal(use.calls.value, 2)
    assert.equal(use.present(point), 1)
    assert.equal(use.present(null), 0)
    assert.equal(use.required(lane), lane)
    assert.throws(() => use.required(null), WebAssembly.RuntimeError)
    assert.equal(use.first(lane), 41)
    assert.equal(use.first(null), 1)
    assert.equal(use.read(words), 43)
    assert.equal(use.read(lane), -1)
    assert.equal(use.read(null), -1)
    assert.equal(use.other(lane), lane)
    assert.equal(use.other(words), null)
    assert.equal(use.other(null), null)
  }
}
// A dynamic downcast needs the exact finality and parent chain even when both types are empty.
{
  const wat = `(module
    (type $base (sub (struct)))
    (type $leaf (sub final $base (struct)))
    (type $other (struct))
    (func (export "base") (result (ref $base)) struct.new $base)
    (func (export "leaf") (result (ref $leaf)) struct.new $leaf)
    (func (export "other") (result (ref $other)) struct.new $other)
    (func (export "parent") (param (ref null $base)) (result (ref $leaf))
      local.get 0 br_on_cast 0 anyref (ref $leaf) unreachable)
    (func (export "erased") (param anyref) (result anyref)
      local.get 0 br_on_cast_fail 0 anyref (ref $leaf) unreachable)
    (func (export "nullable") (param anyref) (result i32)
      block (result (ref any))
        local.get 0 br_on_cast_fail 0 anyref (ref null $leaf)
        ref.is_null return
      end drop i32.const -1))`
  const pair = recoveredModules(wat).map(module => new WebAssembly.Instance(module).exports)
  for (const [make, use] of [pair, pair.toReversed()]) {
    const base = make.base()
    const leaf = make.leaf()
    assert.equal(use.parent(leaf), leaf)
    assert.throws(() => use.parent(base), WebAssembly.RuntimeError)
    assert.throws(() => use.parent(null), WebAssembly.RuntimeError)
    assert.throws(() => use.erased(leaf), WebAssembly.RuntimeError)
    assert.equal(use.nullable(leaf), 0)
    assert.equal(use.nullable(null), 1)
    assert.equal(use.erased(null), null)
    for (const value of [base, make.other(), 42]) {
      assert.equal(use.erased(value), value)
      assert.equal(use.nullable(value), -1)
    }
  }
}
// A writable field or an external reference still requires a nominal child.
for (const heap of ['(struct (field (mut i32)))', '(struct (field externref))', '(array (mut i32))']) {
  const input = `(module (type $base (sub ${heap})) (type $leaf (sub final $base ${heap}))
    (func (export "parent") (param (ref null $base)) (result (ref $leaf))
      local.get 0 br_on_cast 0 anyref (ref $leaf) unreachable)
    (func (export "erased") (param anyref) (result anyref)
      local.get 0 br_on_cast_fail 0 anyref (ref $leaf) unreachable))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input})
  assert.ok(WebAssembly.validate(readFileSync(binaryPath)))
  for (const name of ['parent', 'erased']) {
    assert.deepEqual(reverse(name), {status: 1, stdout: '', stderr: 'unsupported operand type at instruction 1\n'})
  }
}
{
  const wat = `(module
    (type $box (struct (field anyref)))
    (type $xs (array (mut anyref)))
    (import "host" "echo" (func $echo (param anyref) (result anyref)))
    (global $empty anyref (ref.null any))
    (global $number (ref any) (ref.i31 (i32.const 42)))
    (table $slots 2 anyref)
    (elem $values anyref (ref.null any) (ref.i31 (i32.const 17)))
    (func (export "id") (param anyref) (result anyref) local.get 0 call $echo)
    (func (export "nonNull") (param (ref any)) (result (ref any)) local.get 0)
    (func (export "unpack") (param anyref) (result i32)
      (block (result (ref i31))
        local.get 0 br_on_cast 0 (ref null any) (ref i31)
        drop i32.const -1 return)
      i31.get_s)
    (func (export "other") (param anyref) (result anyref)
      (block (result anyref)
        local.get 0 br_on_cast_fail 0 (ref null any) (ref eq)
        drop ref.null any))
    (func (export "isEq") (param anyref) (result i32) local.get 0 ref.test (ref eq))
    (func (export "narrow") (param anyref) (result eqref) local.get 0 ref.cast (ref null eq))
    (func (export "isNull") (param anyref) (result i32) local.get 0 ref.is_null)
    (func (export "checked") (param anyref) (result i32)
      local.get 0 ref.as_non_null ref.is_null)
    (func (export "held") (param (ref any) i32) (result (ref any))
      local.get 0 i32.const 1 local.get 1 i32.div_s drop)
    (func (export "discard") (param (ref any) i32) (result i32)
      local.get 0 i32.const 1 local.get 1 i32.div_s drop ref.is_null)
    (func (export "chosen") (param (ref any) i32) (result i32)
      local.get 0 local.get 0 i32.const 1 local.get 1 i32.div_s select (result (ref any)) ref.is_null)
    (func (export "empty") (result anyref) global.get $empty)
    (func (export "number") (result anyref) global.get $number)
    (func (export "widen") (param eqref) (result anyref) local.get 0)
    (func (export "box") (param anyref) (result anyref)
      local.get 0 struct.new $box struct.get $box 0)
    (func (export "wrap") (param anyref) (result (ref eq))
      local.get 0 br_on_cast 0 anyref (ref eq) struct.new $box)
    (func (export "unwrap") (param (ref eq)) (result anyref)
      local.get 0 br_on_cast_fail 0 (ref eq) (ref $box) struct.get $box 0)
    (func (export "values") (result (ref $xs))
      i32.const 0 i32.const 2 array.new_elem $xs $values)
    (func (export "read") (param (ref $xs) i32) (result anyref)
      local.get 0 local.get 1 array.get $xs)
    (func (export "save") (param anyref) (result anyref)
      i32.const 1 local.get 0 table.set $slots i32.const 1 table.get $slots))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const recovered = reverse()
  assert.equal(recovered.status, 0, recovered.stderr)
  assert.match(recovered.stdout, /any\/of-ref/)
  assert.match(recovered.stdout, /Nullable any\/T/)
  {
    const instances = [readFileSync(binaryPath), compile(recovered.stdout)].map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {echo: x => x}}).exports)
    for (const [make, use] of [instances, instances.toReversed()]) {
      const xs = make.values()
      assert.equal(use.read(xs, 0), null)
      assert.equal(use.read(xs, 1), 17)
      assert.equal(use.empty(), null)
      assert.equal(use.number(), 42)
      for (const x of [null, 42, xs, {}, 'abc', true]) {
        assert.equal(use.id(x), x)
        assert.equal(use.box(x), x)
        const wrapped = make.wrap(x)
        assert.equal(use.isEq(wrapped), 1)
        if (x === xs || x === 42) assert.equal(wrapped, x)
        assert.equal(use.unwrap(wrapped), x)
        assert.equal(use.save(x), x)
        assert.equal(use.isNull(x), Number(x === null))
        assert.equal(use.isEq(x), Number(x === xs || x === 42))
        assert.equal(use.unpack(x), x === 42 ? 42 : -1)
        assert.equal(use.other(x), x === xs || x === 42 ? null : x)
        if (x !== null) assert.equal(use.nonNull(x), x)
        if (x === xs || x === 42 || x === null) {
          assert.equal(use.narrow(x), x)
          assert.equal(use.widen(x), x)
        } else assert.throws(() => use.narrow(x), WebAssembly.RuntimeError)
      }
      assert.throws(() => use.nonNull(null), TypeError)
      // A known non-null result still requires evaluation of its producer.
      assert.equal(use.checked(xs), 0)
      assert.throws(() => use.checked(null), WebAssembly.RuntimeError)
      assert.equal(use.held(xs, 1), xs)
      assert.throws(() => use.held(xs, 0), WebAssembly.RuntimeError)
      assert.equal(use.discard(xs, 1), 0)
      assert.throws(() => use.discard(xs, 0), WebAssembly.RuntimeError)
      assert.equal(use.chosen(xs, 1), 0)
      assert.throws(() => use.chosen(xs, 0), WebAssembly.RuntimeError)
    }
  }
}
for (const [bits, name] of [[8, 'byte-array'], [16, 'u16-array']]) {
  const wat = String.raw`(module
    (type $fixed (array i${bits}))
    (type $out (array (mut i${bits})))
    (data $seed "\00\ff\ff\00\80")
    (func (export "seed") (result (ref $fixed))
      i32.const 1 i32.const 2 array.new_data $fixed $seed)
    (func (export "literal") (result (ref $fixed))
      i32.const 65537 i32.const -2 array.new_fixed $fixed 2)
    (func (export "repeat") (result (ref $fixed))
      i32.const -2 i32.const 2 array.new $fixed)
    (func (export "zeros") (result (ref $fixed))
      i32.const 2 array.new_default $fixed)
    (func (export "read") (param (ref $fixed) i32) (result i32 i32)
      local.get 0 local.get 1 array.get_s $fixed
      local.get 0 local.get 1 array.get_u $fixed)
    (func (export "copy") (param (ref $fixed)) (result (ref $out))
      (local $xs (ref $out))
      local.get 0 array.len array.new_default $out local.tee $xs
      i32.const 0 local.get 0 i32.const 0 i32.const 2 array.copy $out $fixed
      local.get $xs)
    (func (export "first") (param (ref $out)) (result i32)
      local.get 0 i32.const 0 array.get_u $out))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const recovered = reverse()
  assert.equal(recovered.status, 0, recovered.stderr)
  for (const op of ['T', 'literal', 'from-data', 'repeat', 'get', 'get-signed', 'length']) {
    assert.ok(recovered.stdout.includes(`immutable-${name}/${op}`), recovered.stdout)
  }
  {
    const instances = [readFileSync(binaryPath), compile(recovered.stdout)].map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
    const max = 2 ** bits - 1
    for (const [make, use] of [instances, instances.toReversed()]) {
      const seed = make.seed()
      assert.deepEqual(use.read(seed, 0), [-1, max])
      assert.deepEqual(use.read(seed, 1), bits === 8 ? [-1, 255] : [-32768, 32768])
      assert.deepEqual(use.read(make.literal(), 0), [1, 1])
      assert.deepEqual(use.read(make.repeat(), 1), [-2, max - 1])
      assert.deepEqual(use.read(make.zeros(), 0), [0, 0])
      const out = use.copy(seed)
      assert.equal(make.first(out), max)
      assert.throws(() => make.read(out, 0), TypeError)
      assert.throws(() => use.first(seed), TypeError)
    }
  }
}
{
  const wat = String.raw`(module
    (type $fixed (array i32))
    (type $buffer (array (mut i32)))
    (type $callbacks (array funcref))
    (rec
      (type $node (struct (field (ref null $links)) (field (ref null $edges))))
      (type $links (array (mut (ref null $node))))
      (type $edges (array (ref null $node))))
    (func (export "make") (result (ref $edges))
      struct.new_default $node i32.const 1 array.new $edges)
    (func (export "has-null") (param (ref $edges)) (result i32)
      local.get 0 i32.const 0 array.get $edges ref.is_null)
    (elem func)
    (data "\2a\00\00\00")
    (func (export "zeros") (param i32) (result (ref $fixed))
      local.get 0 array.new_default $fixed)
    (func (export "literal") (result (ref $fixed))
      i32.const 17 i32.const 25 array.new_fixed $fixed 2)
    (func (export "repeat") (result (ref $fixed))
      i32.const 19 i32.const 2 array.new $fixed)
    (func (export "data") (result (ref $fixed))
      i32.const 0 i32.const 1 array.new_data $fixed 0)
    (func (export "empty") (result i32)
      i32.const 0 i32.const 0 array.new_elem $callbacks 0 array.len)
    (func (export "read") (param (ref $fixed) i32) (result i32)
      local.get 0 local.get 1 array.get $fixed)
    (func (export "copy") (param (ref $fixed)) (result i32)
      (local $out (ref $buffer))
      i32.const 2 array.new_default $buffer local.tee $out
      i32.const 0 local.get 0 i32.const 0 i32.const 2 array.copy $buffer $fixed
      local.get $out i32.const 1 array.get $buffer))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const recovered = reverse()
  assert.equal(recovered.status, 0, recovered.stderr)
  for (const op of ['T', 'new-default', 'literal', 'repeat', 'from-data', 'from-elements']) {
    assert.ok(recovered.stdout.includes('immutable-array/' + op), recovered.stdout)
  }
  // The standalone compiler supports both array layouts in a single module.
  {
    const instances = [readFileSync(binaryPath), compile(recovered.stdout)].map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
    for (const [make, use] of [instances, instances.toReversed()]) {
      assert.equal(use['has-null'](make.make()), 0)
      assert.equal(make.empty(), 0)
      assert.equal(use.read(make.zeros(3), 2), 0)
      assert.throws(() => use.read(make.zeros(0), 0), WebAssembly.RuntimeError)
      assert.equal(use.read(make.repeat(), 1), 19)
      assert.equal(use.read(make.data(), 0), 42)
      assert.equal(use.copy(make.literal()), 25)
    }
  }
}
for (const types of [
  '(type $open (sub (func)))',
  '(rec (type $open (sub (func))) (type (func)))',
  '(rec (type $open (sub (func))) (type (sub final $open (func))))',
  '(rec (type $open (sub (func))) (type (array i32)))',
  '(rec (type $open (sub (func))) (type (array (ref null $open))))',
  '(rec (type (array (ref null $open))) (type $open (sub (func))))',
]) {
  const instances = recoveredModules(`(module ${types}
    (type $root (sub (struct)))
    (type $box (sub final $root (struct (field (ref null $open)))))
    (global (export "empty") (ref null $box) (ref.null $box))
    (table (export "boxes") 1 (ref null $box))
    (func (export "id") (param (ref null $box)) (result (ref null $box)) local.get 0)
    (func (export "make") (result (ref $box)) ref.null $open struct.new $box))`)
    .map(module => new WebAssembly.Instance(module).exports)
  for (const {empty, boxes, id} of instances) {
    assert.equal(empty.value, null)
    for (const {make} of instances) {
      const box = make()
      boxes.set(0, box)
      assert.equal(id(boxes.get(0)), box)
    }
  }
}

// A callback reference from a mixed group to an earlier group still prevents recovery.
const opaqueRecord = `(type $prior (func))
  (rec (type (array (ref null $prior))) (type $open (sub (func))))
  (type $root (sub (struct))) (type $opaque (sub final $root (struct (field (ref null $open)))))`
for (const [type, body, opcode, position] of [
  ['(type $prior (func)) (rec (type (func (param (ref $prior)))) (type $a (sub (array i8))))', 'i32.const 0 array.new_default $a array.len', 'array.new_default', 1],
  [opaqueRecord, 'ref.null $open struct.new $opaque ref.is_null', 'struct.new', 1],
]) {
  const binary = execFileSync('wasm-tools', ['parse'], {input:
    `(module ${type} (func (export "run") (result i32) ${body}))`})
  assert.ok(WebAssembly.validate(binary))
  writeFileSync(binaryPath, binary)
  assert.deepEqual(reverse('run'), {
    status: 1, stdout: '', stderr: `unsupported source recovery for ${opcode} at instruction ${position}\n`,
  })
}
const escapedLabel = '🙂"\\\x00\x1f\x7fend'
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  String.raw`(module (func (export "🙂\22\5c\00\1f\7fend") (result i32) i32.const 42))`})
const escapedExport = reverse(escapedLabel)
assert.equal(escapedExport.status, 0, escapedExport.stderr)
assert.ok(escapedExport.stdout.includes(String.raw`"🙂\u0022\u005c\u0000\u001f\u007fend"`))
assert.equal(new WebAssembly.Instance(await buildRecovered(escapedExport.stdout)).exports[escapedLabel](), 42)
execFileSync('wasm-tools', ['parse', shared, '-o', binaryPath])
const original = new WebAssembly.Module(readFileSync(binaryPath))
const missingSelection = reverse('two', 'absent')
assert.equal(missingSelection.status, 1)
assert.equal(missingSelection.stdout, '')
assert.match(missingSelection.stderr, /unknown export absent/)
const selection = reverse('two', 'uno', 'one', 'two')
assert.equal(selection.status, 0, selection.stderr)
assert.equal((selection.stdout.match(/\(fn\/private /g) ?? []).length, 4)
assert.equal((selection.stdout.match(/\(global \(mut /g) ?? []).length, 1)
const rebuilt = await buildRecovered(selection.stdout, 'shared.dx')
assert.deepEqual(WebAssembly.Module.exports(rebuilt).map(e => e.name), ['two', 'uno', 'one'])
for (const module of [original, rebuilt]) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.one, api.uno)
  assert.deepEqual([api.two(), api.uno(), api.one(), api.two()], [10, 11, 12, 14])
}

// A host start runs once per instantiation, including when it traps.
execFileSync('wasm-tools', ['parse', file('host-start.wat', `(module
  (func $boot (import "env" "boot")) (start $boot)
  (func (export "read") (result i32) i32.const 42))`), '-o', binaryPath])
const hostStart = new WebAssembly.Module(readFileSync(binaryPath))
const recoveredStart = reverse('read')
assert.equal(recoveredStart.status, 0, recoveredStart.stderr)
for (const module of [hostStart, await buildRecovered(recoveredStart.stdout, 'host-start.dx')]) {
  let calls = 0
  const error = new Error('startup failed')
  const env = {boot() { if (++calls === 2) throw error }}
  assert.equal(new WebAssembly.Instance(module, {env}).exports.read(), 42)
  assert.equal(calls, 1)
  assert.throws(() => new WebAssembly.Instance(module, {env}), e => e === error)
  assert.equal(calls, 2)
}
// Both functions are local.
// Function 0 traps and function 1 exports read.
const section = (id, payload) => [id, payload.length, ...payload]
const startModule = payload => Buffer.from([
  0, 97, 115, 109, 1, 0, 0, 0,
  ...section(1, [2, 96, 0, 0, 96, 0, 1, 127]),
  ...section(3, [2, 0, 1]),
  ...section(7, [1, 4, ...Buffer.from('read'), 0, 1]),
  ...section(8, payload),
  ...section(10, [2, 3, 0, 0, 11, 4, 0, 65, 42, 11]),
])
for (const payload of [[], [128], [0, 0], [2], [1]]) {
  const invalid = startModule(payload)
  assert.equal(WebAssembly.validate(invalid), false)
  writeFileSync(binaryPath, invalid)
  const result = reverse('read')
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /invalid Wasm start function at byte/)
}
const trapStart = startModule([0])
writeFileSync(binaryPath, trapStart)
const trapSource = reverse('read')
assert.equal(trapSource.status, 0, trapSource.stderr)
for (const module of [new WebAssembly.Module(trapStart), await buildRecovered(trapSource.stdout, 'trap-start.dx')]) {
  assert.throws(() => new WebAssembly.Instance(module), WebAssembly.RuntimeError)
}
checkFloatRecovery(root, recoveredModules, compile)

const localNames = `(module (func (export "f") (result i32) (local i32) (local $x i32)
  i32.const 1 local.set 0 i32.const 2 local.set $x local.get 0 local.get $x i32.add))`
for (const module of recoveredModules(localNames)) {
  assert.equal(new WebAssembly.Instance(module).exports.f(), 3)
}
assert.match(readFileSync(join(root, 'selected.dx'), 'utf8'), /\(x 2\)/)

const namedSlots = `(module
  (func $helper (result i32) i32.const 1)
  (func (export "update") (param $arg i32) (result i32)
    (local $old i32) (local $dup (@name "arg") i32)
    (local $v3 i32) (local $helper i32) (local $zero i32)
    local.get $arg local.set $old
    local.get $old i32.const 3 local.tee $old i32.add
    local.get $arg local.set $dup i32.const 7 local.set $v3 call $helper local.set $helper
    local.get $dup i32.add local.get $v3 i32.add local.get $helper i32.add local.get $zero i32.add)
  (func (export "branch") (param $flag i32) (result i32) (local $score i32)
    i32.const 6 local.set $score local.get $score
    local.get $flag if i32.const 4 local.set $score end
    local.get $score i32.sub)
  (func (export "wide") (result i64) (local $wideZero i64) local.get $wideZero)
  (func (export "empty") (result i32) (local $node eqref) local.get $node ref.is_null))`
for (const module of recoveredModules(namedSlots)) {
  const {update, branch, wide, empty} = new WebAssembly.Instance(module).exports
  assert.equal(update(10), 31)
  assert.equal(branch(0), 0)
  assert.equal(branch(1), 2)
  assert.equal(wide(), 0n)
  assert.equal(empty(), 1)
}
const slotSource = readFileSync(join(root, 'selected.dx'), 'utf8')
assert.match(slotSource, /\(old arg\)/)
assert.match(slotSource, /\(score \(array\/literal i32\/T 6\)\)/)
assert.doesNotMatch(slotSource, /\(array\/set score 0 6\)/)
assert.match(slotSource, /\(array\/set score 0 4\)/)
assert.match(slotSource, /\(zero 0\)/)
assert.match(slotSource, /\(wideZero /)
assert.match(slotSource, /\(node \(ref\/null /)

const privateFunctions = `(module
  (rec)
  (import "host" "visit" (func $visit (param i32)))
  (func $visible (export "answer") (result i32) i32.const 42)
  (func $unused (param $value i32) (result i32 i64)
    local.get $value call $visit
    local.get $value call $twice i64.const -9007199254740993)
  (func $twice (param $n i32) (result i32) local.get $n local.get $n i32.add)
  (func $idle (call $visit (i32.const 0))))`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: privateFunctions})
const allLocals = reverse()
assert.equal(allLocals.status, 0, allLocals.stderr)
for (const name of ['visible', 'unused', 'twice', 'idle']) {
  assert.equal(allLocals.stdout.split(`(fn/private ${name} `).length - 1, 1)
}
assert.match(allLocals.stdout, /\(fn\/private unused \[\(value i32\/T\)\]/)
assert.match(allLocals.stdout, /\(import std\/pair\)/)
const onlyAnswer = reverse('answer')
assert.equal(onlyAnswer.status, 0, onlyAnswer.stderr)
assert.doesNotMatch(onlyAnswer.stdout, /fn\/private (?:unused|twice|idle) /)
const hiddenModule = await buildRecovered(allLocals.stdout)
assert.deepEqual(WebAssembly.Module.exports(hiddenModule), [{name: 'answer', kind: 'function'}])
const observed = []
const host = {visit(n) { observed.push(n) }}
assert.equal(new WebAssembly.Instance(hiddenModule, {host}).exports.answer(), 42)
assert.deepEqual(observed, [])
// Expose the private definitions in a test copy to exercise their bodies and native result order.
const probe = await buildRecovered(allLocals.stdout + '\n(export/values "probe" unused) (export/values "idle" idle)')
const probeApi = new WebAssembly.Instance(probe, {host}).exports
assert.deepEqual(probeApi.probe(21), [42, -9007199254740993n])
probeApi.idle()
assert.deepEqual(observed, [21, 0])

execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  '(module (func $hidden (result i64 i32) i64.const 7 i32.const 3))'})
const noExports = reverse()
assert.equal(noExports.status, 0, noExports.stderr)
assert.match(noExports.stdout, /\(fn\/private hidden /)
assert.deepEqual(WebAssembly.Module.exports(await buildRecovered(noExports.stdout)), [])

execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  `(module (func (export "ok") (result i32) i32.const 42)
    (func $mask (result i32) v128.const i32x4 1 2 3 4 i8x16.bitmask))`})
const withMask = reverse()
assert.equal(withMask.status, 0, withMask.stderr)
assert.match(withMask.stdout, /\(i8x16\/bitmask /)
assert.equal(new WebAssembly.Instance(await buildRecovered(withMask.stdout)).exports.ok(), 42)
assert.doesNotMatch(reverse('ok').stdout, /bitmask/)

for (const module of recoveredModules(`(module
  (import "host" "current" (global $current (mut externref)))
  (func (export "pair") (param (ref extern)) (result externref (ref extern))
    global.get $current local.get 0))`)) {
  const current = new WebAssembly.Global({value: 'externref', mutable: true}, null)
  const {pair} = new WebAssembly.Instance(module, {host: {current}}).exports
  const token = {}
  assert.equal(pair(token)[0], null)
  current.value = {}
  const [first, second] = pair(token)
  assert.equal(first, current.value)
  assert.equal(second, token)
  assert.throws(() => pair(null), TypeError)
}

{
  const providers = recoveredModules(`(module
    (import "host" "seed" (global $seed (ref extern)))
    (table (export "slots") 2 3 externref (global.get $seed))
    (global $empty externref (ref.null extern))
    (elem (i32.const 1) externref (global.get $empty)))`, ['slots'])
  const clients = recoveredModules(`(module
    (import "m" "slots" (table 2 3 externref))
    (func (export "read") (param i32) (result externref) local.get 0 table.get 0)
    (func (export "write") (param externref) i32.const 1 local.get 0 table.set 0))`)
  for (const [provider, client] of [[providers[0], clients[1]], [providers[1], clients[0]]]) {
    const seed = {}
    const m = new WebAssembly.Instance(provider, {host: {seed}}).exports
    const {read, write} = new WebAssembly.Instance(client, {m}).exports
    assert.equal(read(0), seed)
    assert.equal(read(1), null)
    write(seed)
    assert.equal(m.slots.get(1), seed)
  }
}

{
  // Selecting only the table still needs the integer import in its initializer and the local global used by the active segment.
  const providers = recoveredModules(`(module
    (import "host" "seed" (global $seed i32))
    (table (export "cells") 3 i31ref (ref.i31 (i32.mul (global.get $seed) (i32.const 2))))
    (global $packed (ref i31) (ref.i31 (i32.const 0)))
    (elem (i32.const 1) i31ref (global.get $packed) (ref.null none)))`, ['cells'])
  for (const provider of providers) {
    const {cells} = new WebAssembly.Instance(provider, {host: {seed: -21}}).exports
    assert.deepEqual([cells.get(0), cells.get(1), cells.get(2)], [-42, 0, null])
  }
}

for (const body of [
  opaqueRecord + ' (table 1 (ref null $opaque))',
  opaqueRecord + ' (func (param (ref null $opaque)) (result (ref null $opaque)) local.get 0)',
  '(type $prior (func)) (rec (type $node (struct (field (ref $cb)))) (type $cb (sub (func (param (ref $node) (ref $prior)))))) (func (type $cb))',
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (func (export "ok") (result i32) i32.const 42) ${body})`})
  const failure = reverse()
  assert.equal(failure.status, 1, failure.stdout)
  assert.equal(failure.stdout, '')
  assert.match(failure.stderr, /unsupported/)
  const selected = reverse('ok')
  assert.equal(selected.status, 0, selected.stderr)
  assert.equal(new WebAssembly.Instance(await buildRecovered(selected.stdout)).exports.ok(), 42)
}

// An unused function keeps its open callback group only in whole-module recovery.
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  '(module (func (export "ok") (result i32) i32.const 42) ' +
  '(rec (type $node (struct (field (ref $cb)))) (type $cb (sub (func)))) (func (type $cb)))'})
const completeGroup = reverse()
const withoutGroup = reverse('ok')
assert.match(completeGroup.stdout, /\(fn\/type \w+ \(FnRef \[\]\) :wasm\/open\)/)
assert.match(completeGroup.stdout, /\(wasm\/rec \[/)
assert.doesNotMatch(withoutGroup.stdout, /\(fn\/type |\(wasm\/rec /)
for (const result of [completeGroup, withoutGroup]) {
  assert.equal(result.status, 0, result.stderr)
  assert.equal(new WebAssembly.Instance(await buildRecovered(result.stdout)).exports.ok(), 42)
}

const localFields = `
  (import "env" "memory" (memory 1))
  (import "env" "table" (table 0 funcref))
  (import "env" "tag" (tag))
  (memory $heap 1 2)
  (table $callbacks 1 2 funcref (ref.func $inc))
  (tag $problem (param i32 i64))
  (func $inc (param i32) (result i32) local.get 0 i32.const 1 i32.add)
  (elem declare func $inc)`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${localFields})`})
const localSource = reverse()
assert.equal(localSource.status, 0, localSource.stderr)
assert.deepEqual(WebAssembly.Module.exports(await buildRecovered(localSource.stdout)), [])
const localProbe = await buildRecovered(localSource.stdout + `
  (export "heap" (memory heap)) (export "callbacks" (table callbacks)) (export "problem" (tag problem))`)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${localFields}
  (export "heap" (memory $heap)) (export "callbacks" (table $callbacks)) (export "problem" (tag $problem)))`})
for (const module of [new WebAssembly.Module(readFileSync(binaryPath)), localProbe]) {
  const env = {memory: new WebAssembly.Memory({initial: 1}),
    table: new WebAssembly.Table({initial: 0, element: 'anyfunc'}), tag: new WebAssembly.Tag({parameters: []})}
  const {heap, callbacks, problem} = new WebAssembly.Instance(module, {env}).exports
  assert.equal(heap.grow(1), 1)
  assert.throws(() => heap.grow(1), RangeError)
  assert.equal(callbacks.get(0)(41), 42)
  assert.equal(callbacks.grow(1), 1)
  assert.throws(() => callbacks.grow(1), RangeError)
  const error = new WebAssembly.Exception(problem, [-42, 9007199254740993n])
  assert.equal(error.getArg(problem, 0), -42)
  assert.equal(error.getArg(problem, 1), 9007199254740993n)
  assert.equal(error.is(env.tag), false)
}

const privateGlobals = `
  (import "env" "seed" (global $seed i64))
  (global $base i32 (i32.const 2147483647))
  (global $word (mut i32) (i32.add (global.get $base) (i32.const 1)))
  (global $sum i64 (i64.add (global.get $seed) (i64.const 9007199254740993)))
  (global $copy (mut i64) (global.get $sum))
  (global $negative i64 (i64.const -9223372036854775808))`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${privateGlobals})`})
const globalsOnly = reverse()
assert.equal(globalsOnly.status, 0, globalsOnly.stderr)
assert.deepEqual(WebAssembly.Module.exports(await buildRecovered(globalsOnly.stdout)), [])
const cellNames = ['base', 'word', 'sum', 'copy', 'negative']
const dxCells = cellNames.map(name => `(export "${name}" (global ${name}))`).join('\n')
const watCells = cellNames.map(name => `(export "${name}" (global $${name}))`).join('\n')
const cellProbe = await buildRecovered(globalsOnly.stdout + '\n' + dxCells)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${privateGlobals} ${watCells})`})
for (const module of [new WebAssembly.Module(readFileSync(binaryPath)), cellProbe]) {
  for (const seed of [11n, (1n << 63n) - 2n]) {
    const api = new WebAssembly.Instance(module, {env: {seed}}).exports
    const sum = BigInt.asIntN(64, seed + 9007199254740993n)
    assert.equal(api.base.value, 2147483647)
    assert.equal(api.word.value, -2147483648)
    assert.equal(api.sum.value, sum)
    assert.equal(api.copy.value, sum)
    assert.equal(api.negative.value, -(1n << 63n))
    api.copy.value = 42n
    api.word.value = 7
    assert.equal(api.copy.value, 42n)
    assert.equal(api.word.value, 7)
    assert.equal(api.sum.value, sum)
    assert.throws(() => { api.base.value = 0 }, TypeError)
  }
}
// Probe through Wasm reinterprets so a host float conversion cannot quiet a NaN.
const floatCases = [
  ['f32', '-0', 0x80000000n], ['f64', '-0', 0x8000000000000000n],
  ['f32', '-nan:0x12345', 0xff812345n], ['f64', 'nan:0xabcde12345678', 0x7ffabcde12345678n],
  ['f32', '0x1p-149', 1n], ['f64', '-0x1p-1074', 0x8000000000000001n],
  ['f32', '0x1.fffffep127', 0x7f7fffffn], ['f64', 'inf', 0x7ff0000000000000n],
]
const floatFields = floatCases.map(([width, literal], i) =>
  `(global $g${i} ${i % 3 === 0 ? width : `(mut ${width})`} (${width}.const ${literal}))`).join('\n')
const exportFloat = floatCases.map((_, i) => `(export "g${i}" (global $g${i}))`).join('\n')
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${floatFields})`})
const privateFloats = reverse()
assert.equal(privateFloats.status, 0, privateFloats.stderr)
assert.deepEqual(WebAssembly.Module.exports(await buildRecovered(privateFloats.stdout)), [])
const floatModules = [await buildRecovered(privateFloats.stdout + '\n' + exportFloat.replaceAll('$g', 'g'))]
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${floatFields} ${exportFloat})`})
floatModules.push(new WebAssembly.Module(readFileSync(binaryPath)))
const selectedFloats = reverse(...floatCases.map((_, i) => `g${i}`))
assert.equal(selectedFloats.status, 0, selectedFloats.stderr)
floatModules.push(await buildRecovered(selectedFloats.stdout))
const bitProbes = floatCases.map(([width], i) =>
  `(import "cells" "g${i}" (global $g${i} ${i % 3 === 0 ? width : `(mut ${width})`}))`)
const bitReads = floatCases.map(([width], i) =>
  `(func (export "g${i}") (result i${width.slice(1)}) (i${width.slice(1)}.reinterpret_${width} (global.get $g${i})))`)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module ${bitProbes.join(' ')} ${bitReads.join(' ')})`,
})
const floatProbe = new WebAssembly.Module(readFileSync(binaryPath))
for (const module of floatModules) {
  const cells = new WebAssembly.Instance(module).exports
  const read = new WebAssembly.Instance(floatProbe, {cells}).exports
  for (const [i, [width, , bits]] of floatCases.entries()) {
    const getBits = () => BigInt.asUintN(Number(width.slice(1)), BigInt(read[`g${i}`]()))
    assert.equal(getBits(), bits)
    if (i % 3 === 0) assert.throws(() => { cells[`g${i}`].value = 0 }, TypeError)
    else {
      cells[`g${i}`].value = 0
      assert.equal(getBits(), 0n)
    }
  }
}
// Move vectors through Wasm memory so every lane is observable from the host.
const vectorBytes = [255, 1, 128, 3, 4, 0, 6, 7, 8, 11, 10, 9, 12, 13, 14, 254]
const vectorFields = `
  (global $fixed v128 (v128.const i8x16 ${vectorBytes.join(' ')}))
  (global $cell (mut v128) (v128.const i8x16 ${vectorBytes.toReversed().join(' ')}))`
const vectorExports = '(export "fixed" (global $fixed)) (export "cell" (global $cell))'
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${vectorFields})`})
const privateVectors = reverse()
assert.equal(privateVectors.status, 0, privateVectors.stderr)
assert.deepEqual(WebAssembly.Module.exports(await buildRecovered(privateVectors.stdout)), [])
const vectors = [await buildRecovered(privateVectors.stdout + '\n(export "fixed" (global fixed)) (export "cell" (global cell))'),
  ...recoveredModules(`(module ${vectorFields} ${vectorExports})`, ['cell', 'fixed'])]
const importedVectors = recoveredModules(`(module
  (import "env" "fixed" (global $a v128)) (import "env" "cell" (global $b (mut v128)))
  (export "fixed" (global $a)) (export "cell" (global $b)))`, ['cell', 'fixed'])
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (import "env" "fixed" (global $fixed v128)) (import "env" "cell" (global $cell (mut v128)))
  (memory (export "memory") 1)
  (func (export "read")
    (v128.store (i32.const 0) (global.get $fixed))
    (v128.store (i32.const 16) (global.get $cell)))
  (func (export "write") (global.set $cell (v128.load (i32.const 32)))))`})
const vectorProbe = new WebAssembly.Module(readFileSync(binaryPath))
for (const module of vectors) {
  const cells = new WebAssembly.Instance(module).exports
  for (const alias of importedVectors) {
    const env = new WebAssembly.Instance(alias, {env: cells}).exports
    const probe = new WebAssembly.Instance(vectorProbe, {env}).exports
    const direct = new WebAssembly.Instance(vectorProbe, {env: cells}).exports
    const memory = new Uint8Array(probe.memory.buffer)
    probe.read()
    assert.deepEqual([...memory.slice(0, 32)], [...vectorBytes, ...vectorBytes.toReversed()])
    memory.set(vectorBytes, 32)
    probe.write()
    direct.read()
    assert.deepEqual([...new Uint8Array(direct.memory.buffer, 0, 32)], [...vectorBytes, ...vectorBytes])
    memory.set(vectorBytes.toReversed(), 32)
    probe.write()
  }
}
// The section boundary limits both the SIMD subopcode and its 16-byte immediate.
for (const immediate of [[253, 140], [253, 12, ...vectorBytes.slice(0, 15)]]) {
  const payload = [1, 123, 0, ...immediate]
  const raw = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 6, payload.length, ...payload])
  writeFileSync(binaryPath, raw)
  const error = reverse()
  assert.equal(error.status, 1)
  assert.equal(error.stdout, '')
  assert.match(error.stderr, new RegExp(`truncated Wasm global declaration at byte ${raw.length}\\b`))
}
const referenceGlobals = `
  (type $unary (func (param i32) (result i32)))
  (func $inc (type $unary) local.get 0 i32.const 1 i32.add)
  (global $target (ref $unary) (ref.func $inc))
  (global $copy (mut (ref null $unary)) (global.get $target))
  (global $empty (ref null $unary) (ref.null $unary))
  (global $packed (ref eq) (ref.i31 (i32.const -3)))`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${referenceGlobals})`})
const privateRefs = reverse()
assert.equal(privateRefs.status, 0, privateRefs.stderr)
assert.deepEqual(WebAssembly.Module.exports(await buildRecovered(privateRefs.stdout)), [])
const refProbe = await buildRecovered(privateRefs.stdout + `
  (export "target" (global target)) (export "copy" (global copy))
  (export "empty" (global empty)) (export "packed" (global packed))`)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${referenceGlobals}
  (export "target" (global $target)) (export "copy" (global $copy))
  (export "empty" (global $empty)) (export "packed" (global $packed)))`})
for (const module of [new WebAssembly.Module(readFileSync(binaryPath)), refProbe]) {
  const {target, copy, empty, packed} = new WebAssembly.Instance(module).exports
  assert.equal(copy.value, target.value)
  assert.equal(copy.value(41), 42)
  copy.value = null
  assert.equal(target.value(3), 4)
  assert.equal(empty.value, null)
  assert.equal(packed.value, -3)
}
// An unsupported private cell must also fail when there is no export to select.
for (const [field, error] of [
  ['(global anyref (any.convert_extern (ref.null any)))', /unsupported global initializer/],
  ['(global anyref (any.convert_extern (global.get 0)))', /unsupported global initializer/],
  ['(global (ref any) (any.convert_extern (ref.null extern)))', /unsupported global initializer/],
  ['(global externref (any.convert_extern (ref.null extern)))', /unsupported global initializer/],
  ['(global nullref (ref.null eq))', /unsupported global type at index 0/],
  ['(global (ref none) (ref.null none))', /unsupported global type at index 0/],
  ['(global nullexternref (ref.null extern))', /unsupported global type at index 0/],
  ['(global nullexternref (ref.null none))', /unsupported global type at index 0/],
  [opaqueRecord + ' (global (ref null $opaque) (ref.null $opaque))', /unsupported global type at index 0/],
  ['(global i32 (i32.wrap_i64 (i64.const 0)))', /unsupported global initializer/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${field})`})
  const failed = reverse()
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, error)
}

const importedExports = `(module
  (import "providers" "put" (func $put (param i32)))
  (import "providers" "unused" (global i32))
  (import "providers" "sample" (func $sample (param f32 f64) (result f64)))
  (import "providers" "split" (func $split (param i64) (result i64 i32)))
  (import "providers" "count" (func $count (param i32) (result i32)))
  (export "record" (func $put)) (export "alias" (func $put))
  (export "sample" (func $sample)) (export "split" (func $split)) (export "count" (func $count))
  (func (export "twice") (param i32) (result i32) local.get 0 call $count call $count))`
const providerWat = `(module
  (import "host" "observe" (func $observe (param i32)))
  (func (export "put") (param i32) local.get 0 call $observe)
  (func (export "sample") (param f32 f64) (result f64)
    local.get 0 f64.promote_f32 local.get 1 f64.add)
  (func (export "split") (param i64) (result i64 i32) local.get 0 local.get 0 i32.wrap_i64)
  (func (export "count") (param i32) (result i32)
    local.get 0 call $observe local.get 0 i32.const 1 i32.add))`
const providerModule = new WebAssembly.Module(execFileSync('wasm-tools', ['parse', '-'], {input: providerWat}))
for (const module of recoveredModules(importedExports, ['record', 'alias', 'sample', 'split', 'count', 'twice'])) {
  const visits = []
  const stop = new Error('provider trap')
  const providers = new WebAssembly.Instance(providerModule, {host: {observe(value) {
    visits.push(value)
    if (value < 0) throw stop
  }}}).exports
  const api = new WebAssembly.Instance(module, {providers: {...providers, unused: 0}}).exports
  assert.equal(api.record, providers.put)
  assert.equal(api.alias, api.record)
  assert.equal(api.sample, providers.sample)
  assert.equal(api.split, providers.split)
  assert.equal(api.count, providers.count)
  assert.equal(api.record(7), undefined)
  assert.equal(api.sample(1.5, 0.75), 2.25)
  assert.deepEqual(api.split(9007199254740993n), [9007199254740993n, 1])
  assert.equal(api.twice(40), 42)
  assert.throws(() => api.alias(-1), error => error === stop)
  assert.deepEqual(visits, [7, 40, 41, -1])
}

// A standalone open import keeps its type through re-export.
{
  const [original, rebuilt] = recoveredModules(`(module
    (type $f (sub (func (param i32))))
    (import "host" "f" (func (type $f)))
    (export "field" (func 0)))`)
  const provider = new WebAssembly.Instance(new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {
    input: '(module (type $f (sub (func (param i32)))) (func (export "f") (type $f)))',
  }))).exports
  for (const module of [original, rebuilt]) {
    assert.equal(new WebAssembly.Instance(module, {host: provider}).exports.field, provider.f)
  }
}

// The sibling order and each field reference determine the callback's identity when linking.
for (const siblings of [
  '(type (struct))',
  '(type (struct)) (type (struct))',
  '(type (array i32))',
  '(type (struct (field (ref $f)))) (type (struct))',
]) {
  const signature = '(type $f (func (param i32)))'
  const group = `(rec ${signature} ${siblings})`
  const hosts = type => recoveredModules(`(module ${type} (func (export "f") (type $f)))`, ['f'])
    .map(module => new WebAssembly.Instance(module).exports)
  const matching = hosts(group)
  const other = hosts(`(rec ${siblings} ${signature})`)
  const relay = `(module ${group} (import "host" "f" (func (type $f))) (export "field" (func 0)))`
  for (const module of recoveredModules(relay, ['field'])) {
    for (const host of matching) assert.equal(new WebAssembly.Instance(module, {host}).exports.field, host.f)
    for (const host of other) assert.throws(() => new WebAssembly.Instance(module, {host}), WebAssembly.LinkError)
  }
}

{
  // A hidden callback signature still requires the record's package identity.
  const signature = '(rec (type $r (struct (field (ref $f)))) (type (func (param (ref $r)))) (type $f (func (param i32))))'
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module ${signature} (import "host" "f" (func (type $f))) (export "field" (func 0)))`,
  })
  const failed = reverse('field')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, /unsupported function signature/)
}

// A local tag can use its stable slot even when another signature requires a private record.
{
  const types = `(type $base (sub (struct)))
    (rec (type $event (func (param i32))) (type $other (func (param (ref null $base))))
      (type (sub final $base (struct))))`
  const local = `(module ${types} (tag $bell (type $event))
    (func (export "catch") (param i32) (result i32)
      block (result i32)
        try_table (catch $bell 0) local.get 0 throw $bell end
        unreachable
      end))`
  for (const module of recoveredModules(local)) {
    assert.equal(new WebAssembly.Instance(module).exports.catch(42), 42)
  }
  for (const entry of [
    '(tag (type $other))',
    '(tag (export "bell") (type $event))',
    '(import "host" "bell" (tag (type $event)))',
  ]) {
    execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${types} ${entry})`})
    assert.ok(WebAssembly.validate(readFileSync(binaryPath)))
    assert.deepEqual(reverse(), {status: 1, stdout: '', stderr: 'unsupported Wasm tag at index 0\n'})
  }
}

// Equal payloads in different group positions still have distinct tag signatures.
{
  const group = '(rec (type $a (func (param i32))) (type $b (func (param i32))))'
  const providers = recoveredModules(`(module ${group}
    (tag (export "first") (type $a)) (tag (export "second") (type $b)))`, ['first', 'second'])
  const clients = recoveredModules(`(module ${group}
    (import "host" "event" (tag $event (type $b)))
    (func (export "fire") i32.const 42 throw $event))`)
  for (const provider of providers) {
    const {first, second} = new WebAssembly.Instance(provider).exports
    for (const client of clients) {
      assert.throws(() => new WebAssembly.Instance(client, {host: {event: first}}), WebAssembly.LinkError)
      const linked = new WebAssembly.Instance(client, {host: {event: second}})
      assert.throws(() => linked.exports.fire(), error => error instanceof WebAssembly.Exception &&
        error.is(second) && !error.is(first) && error.getArg(second, 0) === 42)
    }
  }
}

const tagsWat = `(module
  (import "unused" "func" (func))
  (import "events" "notify" (tag $host (param i64)))
  (tag $unused)
  (tag $local (param i32 f32 i64 f64))
  (export "local" (tag $local)) (export "again" (tag $local))
  (export "notify" (tag $host)))`
const throwingProvider = new WebAssembly.Module(execFileSync('wasm-tools', ['parse', '-'], {input: `(module
  (import "events" "event" (tag $e (param i32 f32 i64 f64)))
  (func (export "fire") i32.const 42 f32.const 1.5 i64.const 9007199254740993 f64.const -0 throw $e))`}))
for (const module of recoveredModules(tagsWat, ['local', 'notify', 'again'])) {
  const notify = new WebAssembly.Tag({parameters: ['i64']})
  const imports = {unused: {func() {}}, events: {notify}}
  const first = new WebAssembly.Instance(module, imports).exports
  const second = new WebAssembly.Instance(module, imports).exports
  assert.equal(first.local, first.again)
  assert.equal(first.notify, notify)
  assert.equal(second.notify, notify)
  assert.notEqual(first.local, second.local)
  const {fire} = new WebAssembly.Instance(throwingProvider, {events: {event: first.again}}).exports
  assert.throws(fire, error => {
    assert.ok(error.is(first.local))
    assert.equal(error.is(first.notify), false)
    assert.equal(error.is(second.local), false)
    assert.deepEqual([0, 1, 2, 3].map(i => error.getArg(first.local, i)), [42, 1.5, 9007199254740993n, -0])
    return true
  })
  const event = new WebAssembly.Exception(first.notify, [123n])
  assert.equal(event.getArg(second.notify, 0), 123n)
}
const tagSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/tag host ', '(tag local ', '(export "again" (tag local))']) {
  assert.ok(tagSource.includes(fragment), tagSource)
}
for (const payload of [[1, 1, 0], [1, 0, 128], [0, 0]]) {
  writeFileSync(binaryPath, Buffer.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, [1, 96, 0, 0]),
    ...section(13, payload),
    ...section(7, [1, 1, 120, 4, 0]),
  ]))
  const failed = reverse('x')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, /invalid Wasm tag section at byte/)
}
const throwingWat = `(module
  (import "host" "seen" (func $seen (param i32) (result i32)))
  (import "host" "wide" (func $wide (param i64) (result i64)))
  (import "host" "event" (tag $host (param i32 i64)))
  (tag $local (export "local") (param i64))
  (func (export "emit") (param i32 i64) (result i32)
    i32.const 7 call $seen local.get 0 call $seen local.get 1 call $wide throw $host
    i32.const 9 call $seen drop)
  (func (export "discard") (param i32)
    i32.const 10 local.get 0 i32.div_s i64.const 5 throw $local)
  (func (export "maybe") (param i32 i64) (result i32)
    local.get 0 if local.get 1 throw $local end i32.const 42))`
for (const module of recoveredModules(throwingWat, ['emit', 'maybe', 'discard', 'local'])) {
  const event = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  const seen = []
  const stop = new Error('operand failed')
  const {emit, maybe, discard, local} = new WebAssembly.Instance(module, {host: {
    event,
    seen(n) { seen.push(n); if (n < 0) throw stop; return n },
    wide(n) { seen.push(n); return n },
  }}).exports
  const wide = 9007199254740993n
  assert.throws(() => emit(41, wide), error => error.is(event) &&
    error.getArg(event, 0) === 41 && error.getArg(event, 1) === wide)
  assert.deepEqual(seen.splice(0), [7, 41, wide])
  assert.throws(() => emit(-1, wide), error => error === stop)
  assert.deepEqual(seen, [7, -1])
  assert.throws(() => discard(0), WebAssembly.RuntimeError)
  assert.throws(() => discard(2), error => error.is(local) && error.getArg(local, 0) === 5n)
  assert.equal(maybe(0, wide), 42)
  assert.throws(() => maybe(1, wide), error => error.is(local) && error.getArg(local, 0) === wide)
}
for (const [tag, body, diagnostic] of [
  ['(tag (param i64))', 'i32.const 1 throw 0', /unsupported operand type/],
  ['(tag (param i32 i64))', 'i64.const 1 throw 0', /missing operand/],
  ['', 'throw 0', /invalid exception tag for throw at index 0/],
  ['', 'throw_ref', /missing operand/],
  ['', 'ref.null eq throw_ref', /unsupported operand type/],
  ['', '(try_table (catch_all 0) (catch_all 0) (catch_all 9))', /branch depth exceeds/],
  ['', '(try_table (catch_all 0) (catch 0 0))', /unsupported control flow/],
  ['(tag (param i32))', '(try_table (catch_all 0) (catch 0 0))', /branch values do not match/],
  ['', '(try_table (catch_all 0) (catch_all_ref 0))', /branch values do not match/],
  ['', '(result i32 (ref func)) ref.null func br_on_non_null 0 unreachable', /missing operand/],
  ['', '(result (ref extern)) ref.null func br_on_non_null 0 unreachable', /unsupported operand type/],
  ['(tag $event (param i32))', '(block (result exnref i32) (try_table (catch_ref $event 0) unreachable) unreachable) unreachable', /branch values do not match/],
  ['(tag (result i32))', 'throw 0', /invalid exception tag for throw at index 0/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module ${tag} (func (export "bad") ${body}))`,
  })
  const failed = reverse('bad')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, diagnostic)
}

const nonNullBranches = `(module
  (type $base (sub (struct (field i32))))
  (type $leaf (sub final $base (struct (field i32) (field i32))))
  (import "host" "read" (func $read (result externref)))
  (func (export "pick") (param externref) (result i32 (ref extern))
    i32.const 40 call $read br_on_non_null 0
    i32.const 2 i32.add local.get 0 ref.as_non_null)
  (func (export "widen") (param i32) (result i32)
    block (result (ref $base))
      i32.const 13 i32.const 7 struct.new $leaf ref.null $leaf
      local.get 0 select (result (ref null $leaf))
      br_on_non_null 0
      ref.null $leaf br_on_non_null 0
      i32.const 42 struct.new $base
    end struct.get $base 0)
  (func (export "propagate") (result i32)
    block $rethrow (result (ref exn))
      block $caught (result exnref)
        try_table (catch_all_ref $caught) call $read drop end
        ref.null exn
      end
      br_on_non_null $rethrow
      i32.const 42 return
    end
    throw_ref))`
for (const module of recoveredModules(nonNullBranches)) {
  const first = {}, fallback = {}, stop = new Error('read')
  const values = [first, null, undefined, null, null, stop]
  const {pick, widen, propagate} = new WebAssembly.Instance(module, {host: {
    read() {
      const value = values.shift()
      if (value === stop) throw stop
      return value
    },
  }}).exports
  const [taken, result] = pick(fallback)
  assert.equal(taken, 40)
  assert.equal(result, first)
  const [missed, other] = pick(fallback)
  assert.equal(missed, 42)
  assert.equal(other, fallback)
  assert.deepEqual(pick(null), [40, undefined])
  assert.throws(() => pick(null), WebAssembly.RuntimeError)
  assert.equal(widen(0), 42)
  assert.equal(widen(1), 13)
  assert.equal(propagate(), 42)
  assert.throws(propagate, error => error === stop)
  assert.deepEqual(values, [])
}

// A branch carries the same ordered slots as ordinary fallthrough.
const wideBlock = `(module
  (func (export "digits") (param i32) (result i32)
    (local $last i32) (local $middle i64)
    block (result i32 i64 i32)
      i32.const 1 i64.const 2 i32.const 3 local.get 0 br_if 0
      drop drop drop i32.const 4 i64.const 5 i32.const 6
    end
    local.set $last local.set $middle
    i32.const 100 i32.mul local.get $middle i32.wrap_i64 i32.const 10 i32.mul
    i32.add local.get $last i32.add))`
for (const module of recoveredModules(wideBlock)) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.digits(1), 123)
  assert.equal(api.digits(0), 456)
}

checkValuesRecovery(recoveredModules)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module
    (func $three (result i32 i64 i32) i32.const 1 i64.const 2 i32.const 3)
    (func (export "bad") (result i32 f64 i32) return_call $three))`,
})
assert.match(reverse('bad').stderr, /unsupported function signature/)
const mixedReturnsWat = `(module
  (import "host" "observe" (func $observe))
  (func $pair (result i32 i64) call $observe i32.const -17 i64.const 9007199254740993)
  (func (export "direct") (result i32 i64) call $pair)
  (func (export "tail") (result i32 i64) return_call $pair)
  (func (export "reversed") (result i64 i32)
    (local $wide i64)
    call $pair local.set $wide drop local.get $wide i32.const 19))`
for (const module of recoveredModules(mixedReturnsWat, ['direct', 'tail', 'reversed'])) {
  let calls = 0
  const api = new WebAssembly.Instance(module, {host: {observe() { calls++ }}}).exports
  assert.deepEqual(api.direct(), [-17, 9007199254740993n])
  assert.deepEqual(api.tail(), [-17, 9007199254740993n])
  assert.deepEqual(api.reversed(), [9007199254740993n, 19])
  assert.equal(calls, 3)
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module
    (func $pair (result i32 i64) i32.const 1 i64.const 2)
    (func (export "bad") (result i32 i32) return_call $pair))`,
})
const wrongTail = reverse('bad')
assert.equal(wrongTail.status, 1)
assert.match(wrongTail.stderr, /unsupported function signature/)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module
    (func $pair (result f32 f64) f32.const 1 f64.const 2)
    (func (export "bad") (result f64 f32) return_call $pair))`,
})
assert.match(reverse('bad').stderr, /unsupported function signature/)
// An argument call can reach the handler but an exception from the tail target must escape it.
const protectedTails = `(module
  (type $unary (func (param i32) (result i32)))
  (import "host" "step" (func $step (type $unary)))
  (import "host" "event" (tag $event (param i32)))
  (table 1 funcref)
  (elem (i32.const 0) $step)
  (export "step" (func $step))
  (func (export "ordinary") (param i32) (result i32)
    (try_table (result i32) (catch $event 0)
      local.get 0 call $step return))
  (func (export "direct") (param i32) (result i32)
    (try_table (result i32) (catch $event 0)
      local.get 0 call $step return_call $step))
  (func (export "dynamic") (param i32 i32 (ref null $unary)) (result i32)
    (try_table (result i32) (catch $event 0)
      (block (result i32)
        (try_table (result i32) (catch $event 0)
          local.get 1
          if (result i32)
            local.get 0 local.get 2 return_call_ref $unary
          else
            local.get 0 i32.const 0 return_call_indirect (type $unary)
          end))))
  (func $loop (export "many") (param i32) (result i32)
    (try_table (result i32) (catch $event 0)
      local.get 0
      if (result i32)
        local.get 0 i32.const 1 i32.sub return_call $loop
      else
        i32.const 2 return_call $step
      end))
  (func $pair (param i64 i32) (result i32 i64)
    local.get 1 call $step local.get 0)
  (func (export "mixed") (param i32) (result i32 i64)
    (block $caught (result i32)
      (try_table (result i32 i64) (catch $event $caught)
        i64.const 9007199254740993 local.get 0 return_call $pair)
      return)
    i64.const 0))`
for (const module of recoveredModules(protectedTails)) {
  const event = new WebAssembly.Tag({parameters: ['i32']})
  const failure = new WebAssembly.Exception(event, [73])
  const calls = []
  const api = new WebAssembly.Instance(module, {host: {event, step(x) {
    calls.push(x)
    if (x === 2) throw failure
    return x + 1
  }}}).exports
  assert.equal(api.ordinary(2), 73)
  assert.equal(api.direct(2), 73)
  assert.equal(api.direct(0), 2)
  assert.throws(() => api.direct(1), e => e === failure)
  for (const mode of [0, 1]) {
    assert.equal(api.dynamic(8, mode, api.step), 9)
    assert.throws(() => api.dynamic(2, mode, api.step), e => e === failure)
  }
  assert.throws(() => api.dynamic(2, 1, null), WebAssembly.RuntimeError)
  assert.deepEqual(api.mixed(8), [9, 9007199254740993n])
  assert.throws(() => api.mixed(2), e => e === failure)
  assert.throws(() => api.many(100000), e => e === failure)
  assert.deepEqual(calls, [2, 2, 0, 1, 1, 2, 8, 2, 8, 2, 8, 2, 2])
}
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

const orderedCatches = `(module
  (import "host" "first" (tag $first))
  (import "host" "late" (tag $late))
  (import "host" "act" (func $act))
  (func (export "order") (result i32)
    (block $late-handler
      (block $any
        (block $early
          (try_table (catch $first $early) (catch $first $late-handler)
            (catch_all $any) (catch $late $late-handler) (catch_all $late-handler)
            call $act)
          i32.const 0 return)
        i32.const 1 return)
      i32.const 2 return)
    i32.const 3)
  (func (export "rethrow")
    (block $ignored (result exnref)
      (block $raised (result exnref)
        (try_table (catch_all_ref $raised) (catch_ref $late $ignored) (catch_all_ref $ignored)
          call $act)
        return)
      throw_ref)
    drop))`
const [orderedOriginal, orderedFull] = recoveredModules(orderedCatches)
const [, orderedSelection] = recoveredModules(orderedCatches, ['order', 'rethrow'])
for (const module of [orderedOriginal, orderedFull, orderedSelection]) {
  const first = new WebAssembly.Tag({parameters: []}), late = new WebAssembly.Tag({parameters: []})
  const names = WebAssembly.Module.imports(module).map(item => item.name).sort()
  assert.deepEqual(names, module === orderedSelection ? ['act', 'first'] : ['act', 'first', 'late'])
  let thrown
  const api = new WebAssembly.Instance(module, {host: {first, late, act() {
    if (thrown) throw thrown
  }}}).exports
  assert.equal(api.order(), 0)
  assert.equal(api.rethrow(), undefined)
  for (const [event, value] of [[new WebAssembly.Exception(first, []), 1], [new WebAssembly.Exception(late, []), 2], [new Error('host'), 2]]) {
    thrown = event
    assert.equal(api.order(), value)
    assert.throws(api.rethrow, error => error === event)
  }
}
const catchingWat = `(module
  (import "host" "read" (func $read (param i32) (result i32)))
  (import "host" "first" (tag $first (param i32)))
  (import "host" "second" (tag $second (param i32)))
  (func (export "run") (param i32) (result i32)
    (block $outer (result i32)
      (block $inner (result i32)
        (try_table (result i32) (catch $first $inner) (catch $second $outer)
          local.get 0 call $read)
        i32.const 100 i32.add)
      i32.const 10 i32.add))
  (func (export "mixed") (param i32) (result i64)
    (block $outer (result i32 i64)
      (block $inner (result i32 i64)
        i32.const 3 i64.const 5000000000 local.get 0 br_table $inner $outer)
      i64.const 5 i64.add)
    return)
  (func (export "tagged") (param i32) (result i32)
    (local $caught exnref)
    (block $handler (result i32 exnref)
      (try_table (result i32) (catch_ref $first $handler) local.get 0 call $read)
      return)
    local.set $caught
    local.get 0 i32.const 4 i32.eq
    if local.get $caught throw_ref end)
  (func (export "propagate") (param i32) (result i32)
    (block $caught (result exnref)
      (try_table (result i32) (catch_all_ref $caught) local.get 0 call $read)
      return)
    throw_ref)
  (func (export "protected-trap") (result i32)
    (block $caught (result exnref)
      (try_table (catch_all_ref $caught) unreachable)
      i32.const 1 return)
    drop i32.const 2)
  (func (export "throw-null") ref.null exn throw_ref)
  (func (export "no-trap-catch") (result i32)
    (block $caught
      (try_table (catch_all $caught) unreachable)
      i32.const 1 return)
    i32.const 2))`
for (const module of recoveredModules(catchingWat, ['run', 'no-trap-catch', 'propagate', 'throw-null', 'protected-trap', 'tagged', 'mixed'])) {
  const tag = () => new WebAssembly.Tag({parameters: ['i32']})
  const first = tag(), second = tag(), other = tag()
  const foreign = new WebAssembly.Exception(other, [42])
  const matching = new WebAssembly.Exception(first, [32])
  const visits = []
  const api = new WebAssembly.Instance(module, {host: {first, second, read(mode) {
    visits.push(mode)
    if (mode === 1 || mode === 4) throw matching
    if (mode === 2) throw new WebAssembly.Exception(second, [77])
    if (mode === 3) throw foreign
    return 5
  }}}).exports
  assert.equal(api.run(0), 115)
  assert.equal(api.run(1), 42)
  assert.equal(api.run(2), 77)
  assert.throws(() => api.run(3), error => error === foreign)
  assert.equal(api.propagate(0), 5)
  assert.throws(() => api.propagate(3), error => error === foreign && error.getArg(other, 0) === 42)
  assert.throws(api['protected-trap'], WebAssembly.RuntimeError)
  assert.throws(api['throw-null'], WebAssembly.RuntimeError)
  assert.equal(api.mixed(0), 5000000005n)
  assert.equal(api.mixed(1), 5000000000n)
  assert.equal(api.tagged(0), 5)
  assert.equal(api.tagged(1), 32)
  assert.throws(() => api.tagged(3), error => error === foreign)
  assert.throws(() => api.tagged(4), error => error === matching)
  assert.deepEqual(visits, [0, 1, 2, 3, 0, 3, 0, 1, 3, 4])
  assert.throws(api['no-trap-catch'], WebAssembly.RuntimeError)
}
for (const [signature, handler, diagnostic] of [
  ['(param i64)', '(catch $event 0)', /branch values do not match/],
  ['', '(catch $event 0)', /branch values do not match/],
  ['', '(catch_all_ref 0)', /branch values do not match/],
  ['(param i32)', '(catch $event 9)', /branch depth exceeds/],
]) {
  const wat = `(module (tag $event ${signature}) (func (export "bad") (result i32)
    (block (result i32) (try_table (result i32) ${handler} i32.const 42))))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const failed = reverse('bad')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, diagnostic)
}
const overlappingNames = `(module
  (global $cell (mut i32) (i32.const 3))
  (global $other (@name "cell") (mut i32) (i32.const 7))
  (tag $signal (@name "cell") (param i32))
  (export "signal" (tag $signal))
  (func (export "fire") (param $cell i32) (param $tag0 i32)
    local.get $cell global.set $other
    global.get $cell global.get $other i32.add local.get $tag0 i32.add throw $signal))`
for (const module of recoveredModules(overlappingNames)) {
  const {signal, fire} = new WebAssembly.Instance(module).exports
  assert.throws(() => fire(5, 11), error => error.is(signal) && error.getArg(signal, 0) === 19)
}
const collisionSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(global (mut cell)', '(global (mut g1)', '(tag tag0 ',
  '[(p0 i32/T) (p1 i32/T)]', '(global/set g1 ', '(throw tag0 ']) {
  assert.ok(collisionSource.includes(fragment), collisionSource)
}

const globalsWat = `(module
  (import "env" "seed" (global $seed i32))
  (import "env" "wide" (global $wide (mut i64)))
  (global $local (mut i32) (global.get $seed))
  (global $fixed i32 (i32.const -2147483648))
  (global $large i64 (i64.const -9007199254740993))
  (export "counter" (global $local)) (export "alias" (global $local))
  (export "seed" (global $seed)) (export "wide" (global $wide))
  (export "fixed" (global $fixed)) (export "large" (global $large))
  (func (export "add") (param i32) (result i32)
    (global.set $local (i32.add (global.get $local) (local.get 0)))
    (global.get $local)))`
for (const module of recoveredModules(globalsWat)) {
  const env = {seed: new WebAssembly.Global({value: 'i32'}, 40),
    wide: new WebAssembly.Global({value: 'i64', mutable: true}, 1n)}
  const api = new WebAssembly.Instance(module, {env}).exports
  assert.equal(api.counter.value, api.alias.value)
  assert.equal(api.seed, env.seed)
  assert.equal(api.wide, env.wide)
  assert.equal(api.add(2), 42)
  api.alias.value = 100
  assert.equal(api.add(-1), 99)
  assert.equal(api.counter.value, 99)
  api.counter.value = -7
  assert.equal(api.alias.value, -7)
  assert.equal(api.fixed.value, -2147483648)
  assert.throws(() => { api.fixed.value = 0 }, TypeError)
  assert.equal(api.large.value, -9007199254740993n)
  api.wide.value = 9007199254740995n
  assert.equal(env.wide.value, 9007199254740995n)
  assert.equal(new WebAssembly.Instance(module, {env}).exports.counter.value, 40)
}
const globalSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/global seed ', '(global (mut local) i32/T (global/get seed))',
  '(global/set local ', '(global/get local)', '(export "alias" (global local))']) {
  assert.ok(globalSource.includes(fragment), globalSource)
}
for (const module of recoveredModules('(module (global (export "only") i32 (i32.const -7)))', ['only'])) {
  const {only} = new WebAssembly.Instance(module).exports
  assert.equal(only.value, -7)
  assert.throws(() => { only.value = 1 }, TypeError)
}
for (const module of recoveredModules('(module (memory (export "heap") 1 2 shared))', ['heap'])) {
  const {heap} = new WebAssembly.Instance(module).exports
  assert.ok(heap.buffer instanceof SharedArrayBuffer)
  assert.equal(heap.grow(1), 1)
}
const bareFields = `(func (export "add") (param i32 i32) (result i32) local.get 0 local.get 1 i32.add)
  (func (export "mul") (param i32 i32) (result i32) local.get 0 local.get 1 i32.mul)
  (global $counter (export "counter") (mut i32) (i32.const 42)) (memory (export "mem") 1 1)`
for (const module of recoveredModules(`(module ${bareFields})`)) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.add(19, 23), 42)
  assert.equal(api.mul(6, 7), 42)
  assert.equal(api.counter.value, 42)
  api.counter.value = 3
  assert.equal(api.counter.value, 3)
  assert.equal(api.mem.buffer.byteLength, 65536)
  assert.throws(() => api.mem.grow(1), RangeError)
}

assert.match(readFileSync(join(root, 'selected.dx'), 'utf8'), /\(global \(mut counter\) i32\/T 42\)/)

for (const module of recoveredModules('(module)')) {
  assert.deepEqual(Object.keys(new WebAssembly.Instance(module).exports), [])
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
const allImportKinds = `(module
  (import "host" "table" (table $a 1 2 funcref))
  (import "host" "seed" (global $seed i64))
  (import "host" "event" (tag $event (param i32)))
  (import "host" "visit" (func $visit (param i64)))
  (import "host" "memory" (memory $m 1 2))
  (import "host" "table" (table $b 0 funcref))
  (import "host" "total" (global $total (mut i64)))
  (func $init (global.set $total (global.get $seed)) (call $visit (global.get $total)))
  (start $init))`
for (const module of recoveredModules(allImportKinds)) {
  const expected = ['table', 'seed', 'event', 'visit', 'memory', 'table', 'total']
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name), expected)
  const total = new WebAssembly.Global({value: 'i64', mutable: true}, 0n)
  const host = {
    table: new WebAssembly.Table({initial: 1, maximum: 2, element: 'anyfunc'}),
    seed: 9007199254740993n,
    event: new WebAssembly.Tag({parameters: ['i32']}),
    visit(n) { assert.equal(n, host.seed) },
    memory: new WebAssembly.Memory({initial: 1, maximum: 2}),
    total,
  }
  const lookups = []
  new WebAssembly.Instance(module, {host: new Proxy(host, {
    get(object, name) { lookups.push(name); return object[name] },
  })})
  assert.deepEqual(lookups, expected)
  assert.equal(total.value, host.seed)
  for (const [name, wrong] of [
    ['memory', new WebAssembly.Memory({initial: 0, maximum: 2})],
    ['table', new WebAssembly.Table({initial: 1, element: 'anyfunc'})],
    ['event', new WebAssembly.Tag({parameters: ['f32']})],
  ]) {
    assert.throws(() => new WebAssembly.Instance(module, {host: {...host, [name]: wrong}}), WebAssembly.LinkError)
  }
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (global (export "narrow") f32 (f32.const 1))
  (global (export "wide") (mut f64) (f64.const 2))
  (global (export "lanes") (mut v128) (v128.const i32x4 1 2 3 4)))`})
const numericGlobals = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(binaryPath))).exports
for (const module of recoveredModules(`(module
  (import "env" "narrow" (global f32))
  (import "env" "wide" (global (mut f64)))
  (import "env" "lanes" (global (mut v128))))`)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name), ['narrow', 'wide', 'lanes'])
  new WebAssembly.Instance(module, {env: numericGlobals})
  assert.throws(() => new WebAssembly.Instance(module, {env: {...numericGlobals, lanes: numericGlobals.wide}}),
    WebAssembly.LinkError)
}
for (const module of recoveredModules(`(module
  (import "env" "narrow" (global $n f32))
  (import "env" "wide" (global $w (mut f64)))
  (export "first" (global $n)) (export "alias" (global $w)))`, ['alias', 'first'])) {
  const {first, alias} = new WebAssembly.Instance(module, {env: numericGlobals}).exports
  assert.equal(first.value, 1)
  alias.value = 17.5
  assert.equal(numericGlobals.wide.value, 17.5)
  numericGlobals.wide.value = 2
}
for (const module of recoveredModules('(module (import "host" "init" (func $init)) (start $init))')) {
  let calls = 0
  new WebAssembly.Instance(module, {host: {init() { calls++ }}})
  assert.equal(calls, 1)
}
for (const module of recoveredModules(`(module
  (import "env" "callbacks" (table 0 funcref))
  (func $one (result i32) i32.const 1)
  (func $two (result i32) i32.const 2)
  (elem (i32.const 0) $one $two)
  (elem (i32.const 1) $one))`)) {
  const callbacks = new WebAssembly.Table({initial: 2, element: 'anyfunc'})
  new WebAssembly.Instance(module, {env: {callbacks}})
  assert.equal(callbacks.get(0)(), 1)
  assert.equal(callbacks.get(0), callbacks.get(1))
  const short = new WebAssembly.Table({initial: 1, element: 'anyfunc'})
  assert.throws(() => new WebAssembly.Instance(module, {env: {callbacks: short}}), WebAssembly.RuntimeError)
}
for (const module of recoveredModules('(module (func (export "") (result i32) i32.const 19))')) {
  assert.equal(new WebAssembly.Instance(module).exports[''](), 19)
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (func (export "ok") (result i32) i32.const 1)
  ${opaqueRecord} (global (export "bad") (ref null $opaque) (ref.null $opaque)))`})
const unsupported = reverse()
assert.equal(unsupported.status, 1)
assert.equal(unsupported.stdout, '')
assert.match(unsupported.stderr, /unsupported global type/)
assert.equal(reverse('ok').status, 0)
// Element section with one segment and the invalid flags value 8.
writeFileSync(binaryPath, Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 9, 2, 1, 8]))
const malformedElements = reverse()
assert.equal(malformedElements.status, 1)
assert.equal(malformedElements.stdout, '')
assert.match(malformedElements.stderr, /invalid Wasm element section/)

// A memory and a parameter compete for the same name.
for (const module of recoveredModules(`(module (memory $x 1)
  (data (i32.const 4) "A")
  (func (export "f") (param $x i32) (result i32) (i32.load $x (local.get $x))))`)) {
  const {f} = new WebAssembly.Instance(module).exports
  assert.equal(f(0), 0)
  assert.equal(f(4), 65)
}
const shadowSource = readFileSync(join(root, 'selected.dx'), 'utf8')
assert.match(shadowSource, /\(memory x 1\)/)
assert.match(shadowSource, /\(p0 i32\/T\)/)
assert.match(shadowSource, /\(memory\/load-i32 x /)

const memoryWat = `(module
  (import "env" "heap" (memory $host 1 2))
  (memory $local 1 2)
  (data (memory $local) (i32.const 0) "A")
  (export "local" (memory $local)) (export "alias" (memory $local))
  (export "external" (memory $host))
  (func (export "read") (result i32) (i32.load8_u $local (i32.const 0))))`
for (const module of recoveredModules(memoryWat, ['local', 'external', 'alias', 'read'])) {
  const heap = new WebAssembly.Memory({initial: 1, maximum: 2})
  const api = new WebAssembly.Instance(module, {env: {heap}}).exports
  assert.equal(api.external, heap)
  assert.equal(api.local, api.alias)
  assert.equal(api.read(), 65)
  new Uint8Array(api.alias.buffer)[0] = 42
  assert.equal(api.read(), 42)
  assert.equal(new Uint8Array(heap.buffer)[0], 0)
  assert.equal(api.local.grow(1), 1)
  assert.equal(api.alias.buffer.byteLength, 131072)
  assert.throws(() => api.alias.grow(1), RangeError)
}
const memorySource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/memory host ', '(memory local ', '(data d0 local ',
  '(memory/load-byte local ', '(export "external" (memory host))', '(export "alias" (memory local))']) {
  assert.ok(memorySource.includes(fragment), memorySource)
}

const bulkNames = `(module
  (memory $dest 1 2) (memory $src 1) (memory $dup (@name "src") 1)
  (memory $collision (@name "payload") 1)
  (data $bytes "A")
  (func $payload (result i32) (memory.size $collision))
  (func (export "run") (result i32)
    (memory.init $src $bytes (i32.const 0) (i32.const 0) (i32.const 1))
    (memory.fill $src (i32.const 1) (i32.const 66) (i32.const 1))
    (memory.copy $dest $src (i32.const 4) (i32.const 0) (i32.const 2))
    (i32.store8 $dup (i32.const 0) (i32.const 3))
    (i32.add (i32.load16_u $dest (i32.const 4))
      (i32.add (memory.grow $dest (i32.const 1))
        (i32.add (call $payload) (i32.load8_u $dup (i32.const 0)))))))`
for (const module of recoveredModules(bulkNames)) {
  assert.equal(new WebAssembly.Instance(module).exports.run(), 0x4241 + 5)
}
const bulkSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(memory/init src bytes ', '(memory/fill src ', '(memory/copy dest src ',
  '(memory/grow dest ', '(memory/store-byte m2 ', '(memory/size m3)']) {
  assert.ok(bulkSource.includes(fragment), bulkSource)
}

const tableWat = `(module
  (type $unary (func (param i32) (result i32)))
  (import "env" "callbacks" (table $host 1 2 funcref))
  (table $local 2 3 funcref)
  (table $duplicate (@name "local") (export "empty") 0 funcref)
  (func $increment (type $unary) local.get 0 i32.const 1 i32.add)
  (elem (table $local) (i32.const 0) func $increment)
  (export "local" (table $local)) (export "alias" (table $local))
  (export "host" (table $host))
  (func (export "host-call") (param $host i32) (result i32)
    local.get $host i32.const 0 call_indirect $host (type $unary))
  (func (export "apply") (param $local i32) (result i32)
    local.get 0 i32.const 0 call_indirect $local (type $unary)))`
for (const module of recoveredModules(tableWat, ['local', 'apply', 'alias', 'host', 'host-call', 'empty'])) {
  const callbacks = new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})
  const api = new WebAssembly.Instance(module, {env: {callbacks}}).exports
  assert.equal(api.host, callbacks)
  assert.equal(api.local, api.alias)
  const increment = api.local.get(0)
  callbacks.set(0, increment)
  assert.equal(api['host-call'](9), 10)
  assert.equal(api.empty.length, 0)
  assert.equal(api.apply(41), 42)
  assert.equal(api.alias.get(1), null)
  api.alias.set(0, null)
  assert.throws(() => api.apply(41), WebAssembly.RuntimeError)
  api.local.set(0, increment)
  assert.equal(api.apply(0), 1)
  assert.equal(api.alias.grow(1), 2)
  assert.equal(api.local.length, 3)
  assert.throws(() => api.local.grow(1), RangeError)
}
const tableSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/table host ', '(table local ', '(elements local ',
  '(table/call host ', '(table/call local ', '(export "alias" (table local))', '(table t2 ']) {
  assert.ok(tableSource.includes(fragment), tableSource)
}
for (const module of recoveredModules(tableWat, ['local'])) {
  const api = new WebAssembly.Instance(module, {
    env: {callbacks: new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})},
  }).exports
  assert.equal(api.local.get(0)(41), 42)
}
{
  const wat = `(module
    (import "env" "slot" (global $slot (mut funcref)))
    (export "left" (global $slot)) (export "right" (global $slot))
    (func (export "clear") ref.null func global.set $slot)
    (func (export "unused") unreachable))`
  const {answer} = new WebAssembly.Instance(new WebAssembly.Module(
    execFileSync('wasm-tools', ['parse'], {input: '(module (func (export "answer") (result i32) i32.const 42))'})
  )).exports
  const names = ['right', 'left', 'clear']
  const [original, rebuilt] = recoveredModules(wat, names)
  assert.deepEqual(WebAssembly.Module.exports(rebuilt).map(item => item.name), names)
  for (const module of [original, rebuilt]) {
    const slot = new WebAssembly.Global({value: 'anyfunc', mutable: true}, null)
    const {left, right, clear} = new WebAssembly.Instance(module, {env: {slot}}).exports
    slot.value = answer
    assert.equal(left.value(), 42)
    assert.equal(right.value, answer)
    clear()
    assert.equal(slot.value, null)
    assert.equal(right.value, null)
  }
}
for (const [field, message] of [
  [opaqueRecord + ' (global (export "field") (ref null $opaque) (ref.null $opaque))', /unsupported global type at index 0/],
  ['(global (export "field") funcref (ref.null extern))', /unsupported global type at index 0/],
  [opaqueRecord + ' (table (export "field") 1 (ref null $opaque))', /unsupported table at index 0/],
  ['(export "field" (global 7))', /unknown global index/],
  ['(export "field" (memory 7))', /unsupported memory index/],
  ['(export "field" (tag 7))', /unsupported Wasm tag at index 7/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module (func (export "valid") (result i32) i32.const 1) ${field})`,
  })
  const failed = reverse('valid', 'field')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, message)
}
const invalidSeed = file('invalid-seed.wat', `(module
  (global (mut i64) (i64.const 7)) (global $copy i64 (global.get 0))
  (func (export "read") (result i64) global.get $copy))`)
execFileSync('wasm-tools', ['parse', invalidSeed, '-o', join(root, 'out.wasm')])
const mutableSeed = reverse('read')
assert.equal(mutableSeed.status, 1)
assert.equal(mutableSeed.stdout, '')
assert.match(mutableSeed.stderr, /expected an immutable global at index 0/)

{
  const dx = fileURLToPath(new URL('../dx', import.meta.url))
  const formatter = ['fmt', '--compiler', compiler]
  const input = [
    '( ; trait/private&object in a comment',
    '  trait/private&object Count :type T :pack pack (current [Self] i32/T))',
    '(fn example [] text/T "(trait/private&object")',
    '(trait/private&objects)',
    '(trait/view&private T :of Read :pack pack)',
    '',
  ]
  const source = file('format/sample.dx', input.join('\n'))
  assert.equal(spawnSync(dx, [...formatter, '--check', source]).status, 1)
  execFileSync(dx, [...formatter, source])
  input[1] = input[1].replace('private&object', 'object&private')
  input[4] = input[4].replace('view&private', 'private&view')
  assert.equal(readFileSync(source, 'utf8'), input.join('\n'))
  execFileSync(dx, [...formatter, '--check', source])
}
