import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {test} from 'node:test'
import {runChecks, runPool} from './bootstrap-worker.mjs'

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
