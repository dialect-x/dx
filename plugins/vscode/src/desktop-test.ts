import {parentPort} from 'node:worker_threads'
import {run, type Program} from './program'

parentPort!.once('message', (program: Program) => run(program, event => parentPort!.postMessage(event)))
