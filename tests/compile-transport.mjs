import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compileStandalone} from '../tools/standalone.mjs'
import {standaloneSession} from '../tools/standalone-session.mjs'

const compiler = process.argv[2]
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'dx scalar 🙂-')))
// No compiler or application should inherit the ambient marker.
const env = {...process.env, DX_COMPILER: compiler, DX_CACHE_DIR: join(cwd, 'cache'), DX_SCALAR_HOST: 'replay', DX_COMPILE_PROBE: 'yes'}
const file = name => join(cwd, name)
function save(name, source) {
  writeFileSync(file(name), source, {flag: 'wx'})
  return file(name)
}
function invoke(args, input, status = 0) {
  const result = spawnSync(dx, args, {cwd, env, input, timeout: 30000})
  assert.equal(result.status, status, String(result.stderr || result.error))
  if (status) assert.equal(result.stdout.length, 0)
  return status ? result.stderr.toString() : result.stdout
}
function module(bytes) {
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

const forms = '(fn fib [(n i32/T)] i32/T (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2)))))\n' +
  '(export/fn answer [] i32/T (compile (fib 20)))\n'
const many = forms +
  '(export/fn large [] i64/T (compile (i64/literal "-9007199254740993")))\n' +
  '(global enabled bool/T (compile (> 21 5)))\n' +
  '(export/fn flag [] bool/T (global/get enabled))\n' +
  '(test "values" (and (flag) (= 6765 (answer)) (i64/= (large) (i64/literal "-9007199254740993"))))\n'
const failing = '(export/fn answer [] i32/T (compile (i32/div 1 0)))\n'

try {
  const entry = save('value "α".dx', many)
  const bytes = invoke(['build', '--module', entry, '-o', '-'])
  // A private reply must finish before a queued public request can enter the same stream.
  const session = standaloneSession(compiler, entry)
  try {
    const [a, check, b] = await Promise.all([session.build(true), session.check(), session.build(true)])
    assert.equal(check.ok, true)
    for (const reply of [a, b]) assert.deepEqual(Buffer.from(reply.wasm, 'base64'), bytes)
    writeFileSync(entry, failing)
    assert.match((await session.build(true)).diagnostic, /compile-time expression trapped/)
    assert.equal((await session.check()).ok, true)
    writeFileSync(entry, failing + '(test "call 42" (= (answer) 42))\n(test "other" true)\n')
    // A listing checks the tests without evaluating the trapping computation during emission.
    const report = JSON.parse(compileStandalone(compiler, entry, 'test-list'))
    const [before, full, selected, after, live] = await Promise.all([
      session.request('test-list'), session.request('tests'), session.request('tests --filter "call 42"'),
      session.request('test-list'), session.check(),
    ])
    assert.deepEqual(before, {ok: true, ...report})
    assert.deepEqual(after, before)
    assert.match(full.diagnostic, /^value "α"\.dx:1:\d+: compile-time expression trapped/)
    assert.deepEqual(selected, full)
    assert.equal(live.ok, true)
    writeFileSync(entry, forms)
    assert.equal(module(Buffer.from((await session.build(true)).wasm, 'base64')).answer(), 6765)
  } finally {
    session.close()
  }

  // The same grant reaches the runtime program but cannot authorize a build-time read.
  const sample = '(match (cli/env "DX_COMPILE_PROBE") ((Some _) true) (_ false))'
  const report = expr => '(import std/cli) (fn main [] unit/T (if ' + expr + ' (cli/println "ok") (trap)))'
  const granted = save('grant.dx', report(sample))
  const run = ['run', '--env', 'DX_COMPILE_PROBE', granted]
  assert.equal(String(invoke(run)), 'ok\n')
  writeFileSync(granted, report('(compile ' + sample + ')'))
  assert.match(invoke(run, undefined, 1), /grant\.dx:1:42: compile cannot depend on a host import/)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
