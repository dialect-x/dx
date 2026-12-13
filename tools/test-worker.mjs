import {parentPort, workerData} from 'node:worker_threads'
import {suiteCompiler} from './test-compiler.mjs'

// Each worker owns its checker session. Only compiled modules and test
// metadata go back to the main thread, where cases run in discovery order.
const compile = suiteCompiler(workerData)
parentPort.on('message', job => parentPort.postMessage(compile(job)))
