import {once} from 'node:events'
import {parentPort, Worker, workerData} from 'node:worker_threads'
import {runPool} from '../tests/bootstrap-worker.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

/** Builds one import-free compiler revision from a source snapshot. */
export function buildMutant(baseline, {file, text}) {
  const {bytes, error} = baseline.withChanges(file, [{text}]).compile('compiler/adapter.dx')
  if (error) throw new Error(error)
  return new WebAssembly.Module(bytes)
}

if (import.meta.main && parentPort) {
  const {seed, standard, sources} = workerData
  const baseline = createCompiler(seed, standard).snapshot(sources)
  parentPort.on('message', edit => parentPort.postMessage(buildMutant(baseline, edit)))
}

/** Builds independent compiler revisions and checks each one before reusing its worker. */
export async function runMutants(baseline, input, edits, jobs, check) {
  if (jobs === 1 || edits.length === 1) {
    for (const edit of edits) await check(buildMutant(baseline, edit), edit.members)
    return
  }
  const idle = []
  try {
    await runPool(edits, jobs, async ({file, text, members}) => {
      const worker = idle.pop() ?? new Worker(new URL(import.meta.url), {workerData: input})
      try {
        worker.postMessage({file, text})
        const [module] = await once(worker, 'message')
        await check(module, members)
      } finally {
        idle.push(worker)
      }
    })
  } finally {
    await Promise.all(idle.map(worker => worker.terminate()))
  }
}
