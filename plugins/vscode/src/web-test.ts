import {run, type Program} from './program'

self.onmessage = ({data}: MessageEvent<Program>) => run(data, event => self.postMessage(event))
