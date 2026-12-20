import assert from 'node:assert/strict'
import {once} from 'node:events'
import {parentPort, Worker, workerData} from 'node:worker_threads'
import {runPool} from '../tests/bootstrap-worker.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {verify} from './effect-case.mjs'

/** Builds one import-free revision and returns a factory for independent checker instances. */
export function buildMutant(host, baseline, {file, text}) {
  const {bytes, error} = baseline.withChanges(file, [{text}]).compile('compiler/adapter.dx')
  if (error) throw new Error(error)
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  return () => host.withAdapter(module)
}

async function witnesses(host, baseline, edit, fixtures) {
  const create = buildMutant(host, baseline, edit)
  const results = []
  for (const source of edit.members) results.push(await verify(create, source, {mutation: 'bound', fixtures}))
  return results
}

if (import.meta.main && parentPort) {
  const {seed, standard, sources, fixtures} = workerData
  const host = createCompiler(seed, standard)
  const baseline = host.snapshot(sources)
  parentPort.on('message', async edit => {
    try {
      parentPort.postMessage({results: await witnesses(host, baseline, edit, fixtures)})
    } catch (error) {
      parentPort.postMessage({error})
    }
  })
}

function report(edit, results) {
  assert.equal(results.length, edit.members.length)
  for (const text of results) {
    assert.equal(typeof text, 'string')
    console.log('Mutation accepted and executed a reachable import:\n' + text)
  }
}

/** Builds and exercises each revision on one worker and prints its witnesses in the parent. */
export async function runMutants(host, baseline, input, edits, jobs) {
  if (jobs === 1 || edits.length === 1) {
    for (const edit of edits) report(edit, await witnesses(host, baseline, edit, input.fixtures))
    return
  }
  const idle = []
  try {
    await runPool(edits, jobs, async edit => {
      const worker = idle.pop() ?? new Worker(new URL(import.meta.url), {workerData: input})
      try {
        worker.postMessage(edit)
        const [reply] = await once(worker, 'message')
        if ('error' in reply) throw reply.error
        report(edit, reply.results)
      } finally {
        idle.push(worker)
      }
    })
  } finally {
    await Promise.all(idle.map(worker => worker.terminate()))
  }
}
