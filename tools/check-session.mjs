import {standaloneSession} from './standalone-session.mjs'
import {coordinate} from './coordinate.mjs'
import {once} from 'node:events'
import {SourceError} from './check-source.mjs'
import {createInterface} from 'node:readline'

const [, , entry, selected, workspace] = process.argv
const session = standaloneSession(selected, entry, workspace)
try {
  for await (const request of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    let reply
    try {
      const overlay = request.startsWith('check-source ')
      const parts = overlay ? [] : request.split(/\s+/)
      const selection = /^(type(?: --with-definition)?|definition|references|effects)\s+--select\s+(.+)$/.exec(request)
      if (parts[0] === 'type' && parts[1] === '--with-definition') parts.splice(0, 2, 'type --with-definition')
      const position = ['type', 'definition', 'references'].includes(parts[0])
      if (request === 'check') reply = await session.check()
      else if (overlay) reply = await session.checkSource(request.slice('check-source '.length))
      else if (/^(rename|patch) /.test(request)) reply = await session.preview(request)
      else if (request === 'bindings') reply = await session.bindings()
      else if (request === 'calls') reply = await session.calls(false)
      else if (request === 'calls --bindings') reply = await session.calls(true)
      else if (selection) reply = await session.check({kind: selection[1], selector: selection[2]})
      else if (parts.length >= 2 && parts[0] === 'effects' && parts.every(Boolean)) {
        reply = await session.effects(parts.slice(1))
      } else if (parts.length >= 3 && ['type', 'type --with-definition', 'definition'].includes(parts[0]) &&
        parts[1] === '--offsets' && parts.slice(2).every(n => coordinate(n, 0))) {
        reply = await session.check({kind: parts[0], offsets: parts.slice(2).map(Number)})
      } else if (parts.length === 3 && position &&
        parts[1] === '--offset' && coordinate(parts[2], 0)) {
        reply = await session.check({kind: parts[0], offset: Number(parts[2])})
      } else if (parts.length === 3 && position && coordinate(parts[1]) && coordinate(parts[2])) {
        reply = await session.check({kind: parts[0], line: Number(parts[1]), column: Number(parts[2])})
      } else reply = {ok: false, diagnostic:
        'expected check, check-source JSON, bindings, calls [--bindings], effects NAME [NAME ...] or --select QUERY, references POSITION, rename POSITION NAME, patch (replace QUERY FORM) ... or type/definition with LINE COLUMN, --offset N, --offsets N ... or --select QUERY'}
    } catch (error) {
      if (!(error instanceof SourceError)) throw error
      reply = {ok: false, diagnostic: error.message}
    }
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session.close()
}
