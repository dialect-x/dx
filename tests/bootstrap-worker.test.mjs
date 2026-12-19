import assert from 'node:assert/strict'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, relative, resolve} from 'node:path'
import {test} from 'node:test'
import {bootstrapCache, bootstrapJobs, concurrentWasmJobs, engineCache, linkEngineCache, runChecks, runPool, runWorkerCheck} from './bootstrap-worker.mjs'

test('synthetic homes share only an existing absolute Linux engine cache', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'dx test home '))
  try {
    const env = {HOME: work, DX_CACHE_DIR: join(work, 'records')}
    assert.deepEqual(engineCache(env), {})
    const cache = {XDG_CACHE_HOME: work}
    assert.deepEqual(engineCache({...env, ...cache}), {})
    const directory = join(work, 'wasmtime')
    writeFileSync(directory, 'blocked', {flag: 'wx'})
    assert.deepEqual(engineCache({...env, ...cache}), {})
    rmSync(directory)
    mkdirSync(directory)
    assert.deepEqual(engineCache({...env, ...cache}), process.platform === 'linux' ? cache : {})
    assert.deepEqual(engineCache({XDG_CACHE_HOME: relative('.', work)}), {})
  } finally {
    rmSync(work, {recursive: true})
  }
})

test('synthetic homes link only the existing default engine cache when XDG is unset', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'dx default cache '))
  try {
    const home = join(work, 'synthetic')
    const cache = join(work, '.cache')
    const local = join(home, '.cache')
    mkdirSync(home)
    linkEngineCache(home, {HOME: work})
    assert.equal(existsSync(local), false)
    mkdirSync(join(cache, 'wasmtime'), {recursive: true})
    writeFileSync(join(cache, 'other'), 'private', {flag: 'wx'})
    const proof = join(cache, 'wasmtime', 'previous')
    writeFileSync(proof, 'reusable', {flag: 'wx'})
    for (const env of [
      {HOME: relative('.', work)}, {XDG_CACHE_HOME: ''}, {XDG_CACHE_HOME: cache},
      {XDG_CACHE_HOME: 'relative'}, {XDG_CONFIG_HOME: cache}, {DX_NATIVE_CACHE: '0'},
    ]) {
      linkEngineCache(home, {HOME: work, ...env})
      assert.equal(existsSync(local), false)
    }
    const config = join(work, '.config/wasmtime')
    mkdirSync(config, {recursive: true})
    writeFileSync(join(config, 'config.toml'), '[cache]', {flag: 'wx'})
    linkEngineCache(home, {HOME: work})
    assert.equal(existsSync(local), false)
    rmSync(join(config, 'config.toml'))
    linkEngineCache(home, {HOME: work})
    if (process.platform === 'linux') {
      assert.equal(readFileSync(join(local, 'wasmtime', 'previous'), 'utf8'), 'reusable')
      assert.equal(existsSync(join(local, 'other')), false)
    } else assert.equal(existsSync(local), false)
    rmSync(home, {recursive: true})
    assert.equal(readFileSync(proof, 'utf8'), 'reusable')
    mkdirSync(local, {recursive: true})
    linkEngineCache(home, {HOME: work})
    assert.equal(existsSync(join(local, 'wasmtime')), false)
  } finally {
    rmSync(work, {recursive: true})
  }
})

test('bootstrap cache reuse is explicit and independent of the checkout and dX caches', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'dx bootstrap cache '))
  try {
    assert.deepEqual(bootstrapCache(), {})
    assert.throws(() => bootstrapCache(''), /--engine-cache/)
    if (process.platform !== 'linux') {
      assert.throws(() => bootstrapCache(work), /Linux/)
      return
    }
    const root = join(work, 'shared engine')
    const expected = {XDG_CACHE_HOME: root}
    assert.deepEqual(bootstrapCache(relative('.', root)), expected)
    const proof = join(root, 'wasmtime', 'previous')
    writeFileSync(proof, 'saved', {flag: 'wx'})
    assert.deepEqual(bootstrapCache(root), expected)
    assert.equal(readFileSync(proof, 'utf8'), 'saved')
    assert.throws(() => bootstrapCache(proof), {code: 'ENOTDIR'})
    assert.deepEqual(bootstrapCache(), {})
  } finally {
    rmSync(work, {recursive: true})
  }
})

test('bootstrap concurrency respects CPU and memory limits unless explicitly chosen', () => {
  const gib = 2 ** 30
  assert.equal(bootstrapJobs(undefined, 32, 120 * gib), 16)
  assert.equal(bootstrapJobs(undefined, 8, 64 * gib), 8)
  assert.equal(bootstrapJobs(undefined, 32, 3.5 * gib), 3)
  assert.equal(bootstrapJobs(undefined, 2, 0), 1)
  assert.equal(bootstrapJobs('1', 32, 120 * gib), 1)
  assert.equal(bootstrapJobs('24', 32, 120 * gib), 24)
  for (const count of ['0', '-1', '', '3.5', '8x', '9007199254740992']) {
    assert.throws(() => bootstrapJobs(count, 32, 120 * gib), /positive integer/)
  }
})

test('Wasm shares the pool only when it can match the portable checks without oversubscription', () => {
  for (const n of [1, 3, 8, 10]) {
    for (const jobs of [1, n, 2 * n - 1]) assert.equal(concurrentWasmJobs(jobs, n), 0)
    assert.equal(concurrentWasmJobs(2 * n, n), n)
    assert.equal(concurrentWasmJobs(2 * n + 3, n), n + 3)
  }
})

test('a failed worker stops dispatch and waits for its active sibling', async () => {
  const gate = Promise.withResolvers()
  const started = []
  const events = []
  const pending = runPool(['fail', 'active', 'queued'], 2, async name => {
    started.push(name)
    if (name === 'fail') throw new Error('first failure')
    await gate.promise
    events.push(name)
  })
  const checked = assert.rejects(pending, error => {
    events.push('rejected')
    return error.message === 'first failure'
  })
  await new Promise(resolve => setImmediate(resolve))
  gate.resolve()
  await checked
  assert.deepEqual(started, ['fail', 'active'])
  assert.deepEqual(events, ['active', 'rejected'])
})

test('paired checks drain the worker after a synchronous failure and preserve the first diagnostic', async () => {
  const first = 'data:text/javascript,' + encodeURIComponent("throw new Error('worker failed')")
  const second = () => { throw new Error('local failed') }
  let exited = false
  process.once('worker', worker => worker.once('exit', () => { exited = true }))
  await assert.rejects(runWorkerCheck(first, {}, second), /worker failed/)
  assert.equal(exited, true)
  await assert.rejects(runWorkerCheck('data:text/javascript,', {}, second), /local failed/)
  await assert.rejects(runWorkerCheck('data:text/javascript,process.exit(7)', {}, () => {}), {actual: 7, expected: 0})
})

test('checks isolate temporary files and caches and preserve failed output', async () => {
  const work = mkdtempSync(resolve(tmpdir(), 'dx worker test '))
  try {
    const command = `
      const fs = require('node:fs')
      const {DX_CACHE_DIR, TMPDIR} = process.env
      fs.mkdirSync(DX_CACHE_DIR)
      fs.writeFileSync(DX_CACHE_DIR + '/owner', TMPDIR, {flag: 'wx'})
      if (process.argv[1] === 'fail') {
        console.log('diagnostic from child')
        process.exitCode = 7
      }`
    const checks = ['fail', 'pass'].map(name => [name, process.execPath, '-e', command, name])
    await assert.rejects(runChecks(checks, 2, {cwd: work, env: {}, work}), /fail check failed with 7/)
    for (const [name] of checks) {
      assert.equal(readFileSync(join(work, name, 'cache/owner'), 'utf8'), join(work, name))
    }
    assert.equal(readFileSync(join(work, 'fail/output'), 'utf8'), 'diagnostic from child\n')
  } finally {
    rmSync(work, {recursive: true})
  }
  assert.equal(existsSync(work), false)
})
