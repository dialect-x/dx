// Mirror guest stderr immediately. Retain only a bounded suffix for the
// Wasmtime CLI diagnostic, including the launcher's private module path.
import {writeFileSync} from 'node:fs'
import {once} from 'node:events'

const [modulePath, frames] = process.argv.slice(2)
const limit = 128 * 1024
const buffer = Buffer.alloc(limit)
let next = 0
for await (const chunk of process.stdin) {
  if (!process.stderr.write(chunk)) await once(process.stderr, 'drain')
  const data = chunk.length > limit ? chunk.subarray(-limit) : chunk
  const written = data.copy(buffer, next)
  if (written < data.length) data.copy(buffer, 0, written)
  next = (next + data.length) % limit
}
const tail = Buffer.concat([buffer.subarray(next), buffer.subarray(0, next)]).toString('utf8')
const start = tail.lastIndexOf('Error: failed to run main module `' + modulePath + '`')
if (start >= 0) {
  const diagnostic = tail.slice(start)
  const trace = diagnostic.indexOf('error while executing at wasm backtrace:')
  if (trace >= 0 && diagnostic.includes('wasm trap:', trace)) {
    const offsets = Array.from(diagnostic.slice(trace).matchAll(/^ +\d+: +0x([\da-f]+) - /gm),
      match => Number.parseInt(match[1], 16))
    if (offsets.length) writeFileSync(frames, offsets.join('\n'), {flag: 'wx'})
  }
}
