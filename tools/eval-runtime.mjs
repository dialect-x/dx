import {readFileSync} from 'node:fs'
import {createContext, Script} from 'node:vm'
import {parentPort} from 'node:worker_threads'
import {render} from './eval-preview.mjs'
import {transfer} from './transfer.mjs'

function instantiate(wasm) {
  const module = new WebAssembly.Module(Buffer.from(wasm, 'base64'))
  if (WebAssembly.Module.imports(module).length) throw new Error('expression requires host access')
  return new WebAssembly.Instance(module).exports
}

// Expression instances stay fresh while the worker reuses a fixed transfer page.
let reader
function textReader(wasm) {
  if (!wasm) return
  if (reader?.wasm !== wasm) {
    const api = instantiate(wasm)
    reader = {wasm, units: api.units, read: transfer(api).readText}
  }
  return reader
}

// The watchdog covers only the call into the compiled expression.
const call = new Script('value()')
let context

function timed(value, timeout) {
  // Reuse only the fixed call site and release the instance even after a trap or timeout.
  context ??= createContext({value: null})
  context.value = value
  try {
    return call.runInContext(context, {timeout})
  } finally {
    context.value = null
  }
}

/** Runs one import-free module in a fresh instance and renders its typed result. */
export function execute(reply, timeout) {
  try {
    const api = instantiate(reply.wasm)
    const value = timeout ? timed(api.value, timeout) : api.value()
    return render(reply, api, value, textReader(reply.reader))
  } catch (error) {
    const diagnostic = error.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
      ? 'execution timed out after ' + timeout + ' ms' : error.message
    return {ok: false, diagnostic}
  }
}

if (import.meta.main && parentPort) {
  parentPort.on('message', ({reply, timeout}) => parentPort.postMessage(execute(reply, timeout)))
} else if (import.meta.main && ['--stdio', '--lines'].includes(process.argv[2])) {
  const {createInterface} = await import('node:readline')
  const {once} = await import('node:events')
  for await (const line of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    const result = execute(JSON.parse(line), Number(process.argv[3]))
    let output
    if (process.argv[2] === '--stdio') output = JSON.stringify(result)
    else if (result.ok) output = 'print ' + result.value + ' : ' + result.type
    else {
      console.error(result.diagnostic)
      output = 'skip'
    }
    if (!process.stdout.write(output + '\n')) await once(process.stdout, 'drain')
  }
} else if (import.meta.main) {
  try {
    const reply = execute(JSON.parse(readFileSync(0, 'utf8')), Number(process.argv[2]))
    if (!reply.ok) throw new Error(reply.diagnostic)
    console.log(reply.value + ' : ' + reply.type)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
