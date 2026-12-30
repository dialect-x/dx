import {parentPort} from 'node:worker_threads'
import {execute, type TestProgram} from './test-program'

parentPort!.once('message', (program: TestProgram) => execute(program, event => parentPort!.postMessage(event)))
