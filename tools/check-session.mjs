import {coordinate} from './coordinate.mjs'
import {CompilerError, createCompilerSession} from './compiler-session.mjs'
import {existsSync} from 'node:fs'
import {once} from 'node:events'
import {readFile, SourceError} from './check-source.mjs'
import {createInterface} from 'node:readline'

const entry = process.argv[2]

// Map insertion order follows the compiler's reads. Stop at the first edit:
// the new import graph may no longer reach the remaining paths.
let successfulInputs
let reads
const compiler = createCompilerSession(path => {
  if (!reads.has(path)) reads.set(path, readFile(path))
  return reads.get(path)
}, undefined, path => reads.set(path, null))

// Keep recent hits and misses for one verified snapshot. Cursor positions
// are unbounded even in a tiny file, so evict older entries.
const answers = new Map()
const capacity = 64
function check(position) {
  const key = position && position.line + ':' + position.column
  reads = new Map()
  try {
    if (successfulInputs) {
      let unchanged = true
      for (const [path, previous] of successfulInputs) {
        // The optional entry manifest may have appeared or disappeared.
        // Re-resolve before trying to read a file that is no longer required.
        if (previous === null || path.endsWith('/dx.lib')) {
          if (existsSync(path) !== (previous !== null)) {
            unchanged = false
            break
          }
        }
        const source = previous === null ? null : readFile(path)
        reads.set(path, source)
        if (source !== previous) {
          unchanged = false
          break
        }
      }
      if (unchanged) {
        if (!position) return {ok: true}
        const hit = answers.get(key)
        if (hit) {
          answers.delete(key)
          answers.set(key, hit)
          return hit
        }
      } else answers.clear()
    }
    successfulInputs = undefined
    if (position) {
      const type = compiler.type_at(entry, position.line, position.column)
      const reply = {ok: true, type: type || null}
      successfulInputs = reads
      if (answers.size === capacity) answers.delete(answers.keys().next().value)
      answers.set(key, reply)
      return reply
    }
    const diagnostic = compiler.check(entry)
    if (!diagnostic) successfulInputs = reads
    return diagnostic ? {ok: false, diagnostic} : {ok: true}
  } finally {
    if (!successfulInputs) answers.clear()
    reads = undefined
  }
}
for await (const request of createInterface({input: process.stdin, crlfDelay: Infinity})) {
  let reply
  try {
    const parts = request.split(/\s+/)
    if (request === 'check') reply = check()
    else if (parts.length === 3 && parts[0] === 'type' && coordinate(parts[1]) && coordinate(parts[2])) {
      reply = check({line: Number(parts[1]), column: Number(parts[2])})
    } else reply = {ok: false, diagnostic: 'expected check or type LINE COLUMN'}
  } catch (error) {
    if (!(error instanceof SourceError || error instanceof CompilerError)) throw error
    reply = {ok: false, diagnostic: error.message}
  }
  if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
}
