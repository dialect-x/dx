import {referenceCompiler} from './standalone.mjs'
import {coordinate} from './coordinate.mjs'
import {once} from 'node:events'
import {SourceError} from './check-source.mjs'
import {createInterface} from 'node:readline'

const [, , entry, selected, workspace] = process.argv
const session = selected
  ? (await import('./standalone-session.mjs')).standaloneSession(selected, entry, workspace)
  : undefined

const reference = session ? null : referenceCompiler()
const requestCheck = session?.check ?? reference.checkSession(entry)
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
      if (!(error instanceof SourceError || (reference && error instanceof reference.CompilerError))) throw error
      reply = {ok: false, diagnostic: error.message}
    }
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session?.close()
}
