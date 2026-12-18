import {once} from 'node:events'
import {Worker} from 'node:worker_threads'
import {execute} from './eval-runtime.mjs'
import {evaluationSession, protocolLines, validEvaluationImport} from './standalone-session.mjs'
import {takeCommandCompiler} from './standalone.mjs'

// Terminal input must stay responsive while Wasm is running.
// Each worker handles one request at a time and can be discarded independently of the compiler.
function evaluator(compiler, timeout, terminal, typeOnly, imports) {
  const session = evaluationSession(compiler, imports)
  let worker, active, generation = 0
  function interrupt() {
    generation++
    if (!active) return
    active({ok: false, diagnostic: 'interrupted'})
    active = undefined
    worker.terminate()
    worker = undefined
  }
  function start() {
    const thread = new Worker(new URL('./eval-runtime.mjs', import.meta.url), {execArgv: []})
    function finish(reply) {
      if (thread !== worker) return
      active?.(reply)
      active = undefined
    }
    thread.on('message', finish)
    thread.on('error', error => {
      finish({ok: false, diagnostic: error.message})
      if (thread === worker) worker = undefined
    })
    thread.on('exit', code => {
      finish({ok: false, diagnostic: 'execution worker exited with status ' + code})
      if (thread === worker) worker = undefined
    })
    return thread
  }
  return {
    interrupt,
    async evaluate(expression) {
      const request = generation
      const reply = await (typeOnly ? session.type(expression) : session.compile(expression))
      if (request !== generation) return {ok: false, diagnostic: 'interrupted'}
      if (!reply.ok || typeOnly) return reply
      if (!terminal) return execute(reply, timeout)
      worker ??= start()
      return new Promise(resolve => {
        active = resolve
        worker.postMessage({reply, timeout})
      })
    },
    close() {
      session.close()
      worker?.terminate()
    },
  }
}

function format(reply) {
  return reply.value === undefined ? reply.type : reply.value + ' : ' + reply.type
}

async function interact(session, lines, terminal) {
  let pending, busy = false, submitted = 0, consumed = 0, cancelled = 0
  function prompt() {
    if (!terminal || busy || lines.closed || submitted !== consumed) return
    lines.setPrompt(pending ? '... ' : 'dx> ')
    lines.prompt(true)
  }
  if (terminal) {
    lines.on('line', () => { submitted++ })
    lines.on('SIGINT', () => {
      // Discard lines already pasted, including a reply still in flight.
      cancelled = submitted
      session.interrupt()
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
      busy = true
      const reply = await session.evaluate(source)
      busy = false
      pending = undefined
      if (consumed > cancelled && !reply.empty) {
        if (reply.incomplete) pending = {source, diagnostic: reply.diagnostic}
        else if (reply.ok) console.log(format(reply))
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
  const compiler = await takeCommandCompiler(args)
  const imports = []
  let timeout, typeOnly = false
  while (args.length) {
    if (args[0] === '--import') {
      args.shift()
      const name = args.shift()
      if (!validEvaluationImport(name)) {
        console.error('--import expects a standard library namespace such as std/path')
        return 2
      }
      imports.push(name)
      continue
    }
    if (typeOnly || timeout) break
    if (args[0] === '--type') {
      args.shift()
      typeOnly = true
      continue
    }
    if (args[0] !== '--timeout') break
    args.shift()
    const ms = args.shift()
    if (!/^[1-9][0-9]*$/.test(ms) || Number(ms) > 2147483647) {
      console.error('--timeout expects an integer from 1 to 2147483647 milliseconds')
      return 2
    }
    timeout = Number(ms)
  }
  const help = ['--help', '-h'].includes(args[0])
  if (args.length > 1 || help || (args[0]?.startsWith('--') && args[0] !== '--stdio')) {
    console.error('Usage: dx eval [--compiler FILE.wasm] [--import std/NAME]... [--type | --timeout MS] [EXPR | --stdio]')
    if (help) {
      console.error('Repeat --import std/NAME to use standard library functions in each expression.')
      console.error('Use --type to check the expression and print its type without running it.')
      console.error('Use --timeout to limit each expression to MS milliseconds of execution after compilation.')
    }
    return help && args.length === 1 ? 0 : 2
  }
  if (!compiler) throw new Error('dx eval requires a standalone dX compiler')
  const machine = args[0] === '--stdio'
  const terminal = !args.length && process.stdin.isTTY && process.stdout.isTTY
  const session = evaluator(compiler, timeout, terminal, typeOnly, imports)
  try {
    if (args.length && !machine) {
      const reply = await session.evaluate(args[0])
      if (!reply.ok) {
        console.error(reply.diagnostic)
        return 1
      }
      console.log(format(reply))
      return 0
    }
    const lines = terminal
      ? (await import('node:readline')).createInterface({input: process.stdin, output: process.stdout, terminal: true, prompt: 'dx> ', crlfDelay: Infinity})
      : protocolLines(process.stdin)
    try {
      if (!machine) return await interact(session, lines, terminal)
      for await (const line of lines) {
        const reply = await session.evaluate(line)
        const result = reply.ok ? reply : {ok: false, diagnostic: reply.diagnostic}
        if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain')
      }
    } finally {
      if (terminal) lines.close()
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
