import {createContext, Script} from 'node:vm'
import {parentPort} from 'node:worker_threads'

function display(type, api, value) {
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
    const module = new WebAssembly.Module(Buffer.from(reply.wasm, 'base64'))
    if (WebAssembly.Module.imports(module).length) throw new Error('expression requires host access')
    const instance = new WebAssembly.Instance(module)
    const api = instance.exports
    const value = timeout ? timed(api.value, timeout) : api.value()
    return {ok: true, type: reply.type, value: display(reply.type, api, value)}
  } catch (error) {
    const diagnostic = error.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
      ? 'execution timed out after ' + timeout + ' ms' : error.message
    return {ok: false, diagnostic}
  }
}

if (import.meta.main && parentPort) {
  parentPort.on('message', ({reply, timeout}) => parentPort.postMessage(execute(reply, timeout)))
}
