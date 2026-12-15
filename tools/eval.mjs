import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {evaluationSession} from './standalone-session.mjs'
import {takeCompiler} from './standalone.mjs'

function display(type, api) {
  const value = api.value()
  switch (type) {
    case 'unit/T': return '()'
    case 'bool/T': return value ? 'true' : 'false'
    case 'text/T': {
      const size = api.length(value)
      const units = Buffer.alloc(size * 2)
      for (let i = 0; i < size; i++) units.writeUInt16LE(api.unit(value, i), i * 2)
      return JSON.stringify(units.toString('utf16le'))
    }
    default: return Object.is(value, -0) ? '-0' : String(value)
  }
}

async function evaluate(session, expression) {
  const reply = await session.compile(expression)
  if (!reply.ok) return reply
  try {
    const module = new WebAssembly.Module(Buffer.from(reply.wasm, 'base64'))
    if (WebAssembly.Module.imports(module).length) throw new Error('expression requires host access')
    const instance = new WebAssembly.Instance(module)
    return {ok: true, type: reply.type, value: display(reply.type, instance.exports)}
  } catch (error) {
    return {ok: false, diagnostic: error.message}
  }
}

async function interact(session, lines, terminal) {
  let pending, submitted = 0, consumed = 0, cancelled = 0
  function prompt() {
    if (!terminal || lines.closed || submitted !== consumed) return
    lines.setPrompt(pending ? '... ' : 'dx> ')
    lines.prompt(true)
  }
  lines.on('line', () => { submitted++ })
  if (terminal) {
    lines.on('SIGINT', () => {
      // Discard lines already pasted, including a reply still in flight.
      cancelled = submitted
      pending = undefined
      lines.line = ''
      lines.cursor = 0
      process.stdout.write('^C\n')
      prompt()
    })
  }
  prompt()
  for await (const line of lines) {
    consumed++
    if (consumed <= cancelled || line.trim() === ':cancel') {
      pending = undefined
    } else {
      const source = pending ? pending.source + '\n' + line : line
      const reply = await evaluate(session, source)
      pending = undefined
      if (consumed > cancelled && !reply.empty) {
        if (reply.incomplete) pending = {source, diagnostic: reply.diagnostic}
        else if (reply.ok) console.log(reply.value + ' : ' + reply.type)
        else console.error(reply.diagnostic)
      }
    }
    prompt()
  }
  if (pending) {
    console.error(pending.diagnostic)
    return 1
  }
  return 0
}

async function main(args) {
  const compiler = takeCompiler(args)
  if (args.length > 1 || ['--help', '-h'].includes(args[0])) {
    console.error('Usage: dx eval [--compiler FILE.wasm] [EXPR | --stdio]')
    return args.length > 1 ? 2 : 0
  }
  if (!compiler) throw new Error('dx eval requires a standalone dX compiler')
  const machine = args[0] === '--stdio'
  const session = evaluationSession(compiler)
  try {
    if (args.length && !machine) {
      const reply = await evaluate(session, args[0])
      if (!reply.ok) {
        console.error(reply.diagnostic)
        return 1
      }
      console.log(reply.value + ' : ' + reply.type)
      return 0
    }
    const terminal = !machine && process.stdin.isTTY && process.stdout.isTTY
    const lines = createInterface({input: process.stdin, output: process.stdout, terminal: !!terminal, prompt: 'dx> ', crlfDelay: Infinity})
    try {
      if (!machine) return await interact(session, lines, terminal)
      for await (const line of lines) {
        const reply = await evaluate(session, line)
        const result = reply.ok ? reply : {ok: false, diagnostic: reply.diagnostic}
        if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain')
      }
    } finally {
      lines.close()
    }
    return 0
  } finally {
    session.close()
  }
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
