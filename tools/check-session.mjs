import {protocolLines, standaloneSession} from './standalone-session.mjs'
import {checkoutCompiler} from './standalone.mjs'
import {once} from 'node:events'

const [, , entry, selected, workspace] = process.argv
const session = standaloneSession(selected || await checkoutCompiler(), entry, workspace, {checker: true})
try {
  for await (const request of protocolLines(process.stdin)) {
    const reply = await session.requestLine(request)
    if (!process.stdout.write(reply + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session.close()
}
