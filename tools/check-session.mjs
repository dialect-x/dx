import {standaloneSession} from './standalone-session.mjs'
import {once} from 'node:events'
import {createInterface} from 'node:readline'

const [, , entry, selected, workspace] = process.argv
const session = standaloneSession(selected, entry, workspace, {checker: true})
try {
  for await (const request of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    const reply = await session.request(request)
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session.close()
}
