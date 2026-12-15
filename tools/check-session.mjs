import {coordinate} from './coordinate.mjs'
import {CompilerError, createCompilerSession, queryPosition} from './compiler-session.mjs'
import {existsSync} from 'node:fs'
import {once} from 'node:events'
import {readFile, SourceError} from './check-source.mjs'
import {createInterface} from 'node:readline'

const [, , entry, selected, workspace] = process.argv
const session = selected
  ? (await import('./standalone-session.mjs')).standaloneSession(selected, entry, workspace)
  : undefined

// Map insertion order follows the compiler's reads.
// Stop at the first edit: the new import graph may no longer reach the remaining paths.
let snapshot
let reads
const compiler = session ? undefined : createCompilerSession(path => {
  if (typeof reads.get(path) !== 'string') reads.set(path, readFile(path))
  return reads.get(path)
}, undefined, (path, present) => {
  // A stale lockfile can produce a diagnostic without its contents being read.
  if (!reads.has(path)) reads.set(path, present)
})

// Keep recent hits and misses for one verified snapshot.
// Cursor positions are unbounded even in a tiny file, so evict older entries.
const answers = new Map()
const capacity = 64
function check(position) {
  const key = position && position.kind + ':' + position.line + ':' + position.column
  reads = new Map()
  try {
    if (snapshot) {
      let unchanged = true
      for (const [path, previous] of snapshot.inputs) {
        // A probe may never have led to a read.
        // Optional inputs that disappeared need resolution again before attempting to read them.
        const probe = typeof previous === 'boolean'
        if (!probe && (path.endsWith('/dx.lib') || path.endsWith('/dx.lock')) && !existsSync(path)) {
          unchanged = false
          break
        }
        const source = probe ? existsSync(path) : readFile(path)
        if (!probe) reads.set(path, source)
        if (source !== previous) {
          unchanged = false
          break
        }
      }
      if (unchanged) {
        if (!position) return snapshot.reply
        const hit = answers.get(key)
        if (hit) {
          answers.delete(key)
          answers.set(key, hit)
          return hit
        }
      } else answers.clear()
    }
    snapshot = undefined
    if (position) {
      const value = queryPosition(compiler, entry, position.kind, position.line, position.column)
      const reply = {ok: true, [position.kind]: value || null}
      snapshot = {inputs: reads, reply: {ok: true}}
      if (answers.size === capacity) answers.delete(answers.keys().next().value)
      answers.set(key, reply)
      return reply
    }
    const diagnostic = compiler.check(entry)
    // Only completed checks reach here.
    // Filesystem and UTF-8 exceptions leave no reusable result, so repairs are always observed.
    const reply = diagnostic ? {ok: false, diagnostic} : {ok: true}
    snapshot = {inputs: reads, reply}
    return reply
  } finally {
    if (!snapshot) answers.clear()
    reads = undefined
  }
}
const requestCheck = session?.check ?? check
try {
  for await (const request of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    let reply
    try {
      const parts = request.split(/\s+/)
      const selection = session && /^(type|definition|references)\s+--select\s+(.+)$/.exec(request)
      const position = ['type', 'definition'].includes(parts[0]) || (session && parts[0] === 'references')
      if (request === 'check') reply = await requestCheck()
      else if (session && request === 'bindings') reply = await session.bindings()
      else if (session && request === 'calls') reply = await session.calls(false)
      else if (session && request === 'calls --bindings') reply = await session.calls(true)
      else if (selection) reply = await requestCheck({kind: selection[1], selector: selection[2]})
      else if (session && parts.length === 2 && parts[0] === 'effects' && parts[1]) {
        reply = await session.effects(parts[1])
      } else if (session && parts.length >= 3 && ['type', 'definition'].includes(parts[0]) &&
        parts[1] === '--offsets' && parts.slice(2).every(n => coordinate(n, 0))) {
        reply = await requestCheck({kind: parts[0], offsets: parts.slice(2).map(Number)})
      } else if (session && parts.length === 3 && position &&
        parts[1] === '--offset' && coordinate(parts[2], 0)) {
        reply = await requestCheck({kind: parts[0], offset: Number(parts[2])})
      } else if (parts.length === 3 && position && coordinate(parts[1]) && coordinate(parts[2])) {
        reply = await requestCheck({kind: parts[0], line: Number(parts[1]), column: Number(parts[2])})
      } else reply = {ok: false, diagnostic: session
        ? 'expected check, bindings, calls [--bindings], effects NAME, references POSITION or type/definition with LINE COLUMN, --offset N, --offsets N ... or --select QUERY'
        : 'expected check, type LINE COLUMN or definition LINE COLUMN'}
    } catch (error) {
      if (!(error instanceof SourceError || error instanceof CompilerError)) throw error
      reply = {ok: false, diagnostic: error.message}
    }
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session?.close()
}
