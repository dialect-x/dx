import {execute, type TestProgram} from './test-program'

self.onmessage = ({data}: MessageEvent<TestProgram>) => execute(data, event => self.postMessage(event))
