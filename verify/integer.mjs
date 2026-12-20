import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fixture} from './fixture.mjs'

// Use a separate disassembler to make exactly one executable instruction change.
function mutate(bytes, wide) {
  const wat = execFileSync('wasm-tools', ['print', '-'], {input: bytes, encoding: 'utf8'})
  const opcode = wide ? /i64\.(?:lt|gt)_u/g : /i64\.extend_i32_s/g
  assert.equal(wat.match(opcode)?.length, 1)
  const input = wat.replace(opcode, op => op.slice(0, -1) + (wide ? 's' : 'u'))
  const altered = execFileSync('wasm-tools', ['parse', '-'], {input})
  assert.equal(altered.length, bytes.length)
  assert.equal(altered.filter((byte, i) => byte !== bytes[i]).length, 1)
  return altered
}

const word = x => BigInt.asUintN(64, x)
const pack = (low, high) => low | (high << 64n)

function replay(target, original, altered, reply) {
  const [status, ...model] = reply.split(' ')
  assert.equal(status, 'sat')
  const run = (bytes, ...args) => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.check(...args)
  const words = model.map(BigInt)
  if (target === 'signed') {
    assert.equal(words.length, 3)
    const [bits, actual, expected] = words
    const input = BigInt.asIntN(32, bits)
    assert.ok(input < 0n)
    assert.equal(expected, word(input))
    assert.equal(actual, bits)
    assert.equal(run(original, Number(input)), input)
    assert.equal(run(altered, Number(input)), actual)
    return [input]
  }
  assert.equal(words.length, 8)
  const [al, ah, bl, bh, lo, hi, el, eh] = words
  const a = pack(al, ah), b = pack(bl, bh)
  assert.equal(pack(el, eh), BigInt.asUintN(128, target === 'add' ? a + b : a - b))
  assert.notEqual(pack(lo, hi), pack(el, eh))
  const input = [al, ah, bl, bh].map(n => BigInt.asIntN(64, n))
  assert.deepEqual(run(original, ...input).map(word), [el, eh])
  assert.deepEqual(run(altered, ...input).map(word), [lo, hi])
  return input
}

const work = mkdtempSync(join(tmpdir(), 'dx-integer-'))
try {
  const {build, peer, compiler} = fixture(work)
  const component = join(work, 'integer.wasm')
  execFileSync(resolve('dx'), ['build', '--workspace', resolve('.'), '--target', 'verify', '-o', component], {
    cwd: 'verify/integer',
    env: {...process.env, DX_COMPILER: compiler, DX_CACHE_DIR: join(work, 'cache')},
  })

  const args = []
  const checks = []
  function submit(target, bytes, check) {
    execFileSync('wasm-tools', ['validate', '-'], {input: bytes})
    const path = join(work, checks.length + '.wasm')
    writeFileSync(path, bytes, {flag: 'wx'})
    args.push(target, path)
    checks.push(check)
  }
  function prove(name, target, bytes, control = false) {
    submit(target, bytes, reply => {
      assert.equal(reply, 'unsat', name)
      console.log(name + ': unsat')
    })
    if (control) {
      const altered = mutate(bytes, target !== 'signed')
      submit(target, altered, reply => {
        const inputs = replay(target, bytes, altered, reply)
        console.log(name + ' mutant: sat, replayed ' + inputs.join(', '))
      })
    }
  }

  for (const signed of [true, false]) {
    const target = signed ? 'signed' : 'unsigned'
    const extend = signed ? 'i64/from-i32' : 'i64/from-i32-unsigned'
    prove(target, target, build(`(fn check [(n i32/T)] i64/T (${extend} n))`), signed)
    prove('wrap-' + target, 'round-trip', build(`(fn check [(n i32/T)] i32/T (i64/low-bits (${extend} n)))`))
    prove(target + '-low', target + '-low', build(`(fn check [(n i64/T)] i64/T (${extend} (i64/low-bits n)))`))
  }

  for (const [name, op] of [['add', '+'], ['subtract', '-']]) {
    const source = `(import std/wide :as w)
(import std/pair)
(fn/private check [(al i64/T) (ah i64/T) (bl i64/T) (bh i64/T)] w/T
  (w/${op} (pair/make al ah) (pair/make bl bh)))
(export/values "check" check)`
    prove(name, name, build(source), true)
    if (peer) prove(name + ' -O3', name, peer(source), true)
  }

  const replies = execFileSync('cargo', ['run', '--quiet', '--locked', '-p', 'dx-solver', '--',
    '--allow-solver', component, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']})
  const lines = replies.trimEnd().split('\n')
  assert.equal(lines.length, checks.length)
  checks.forEach((check, i) => check(lines[i]))
} finally {
  rmSync(work, {recursive: true, force: true})
}
