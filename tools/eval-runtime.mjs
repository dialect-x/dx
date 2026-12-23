import {readFileSync} from 'node:fs'
import {createContext, Script} from 'node:vm'
import {parentPort} from 'node:worker_threads'
import {transfer} from './transfer.mjs'

function instantiate(wasm) {
  const module = new WebAssembly.Module(Buffer.from(wasm, 'base64'))
  if (WebAssembly.Module.imports(module).length) throw new Error('expression requires host access')
  return new WebAssembly.Instance(module).exports
}

// Expression instances stay fresh while the worker reuses a fixed transfer page.
let reader
function display(type, wasm, value, preview, maxTextUnits) {
  switch (type) {
    case 'unit/T': return '()'
    case 'byte-array/T':
    case 'immutable-byte-array/T': return '0x' + value.toString(16).padStart(2, '0')
    case 'u16-array/T':
    case 'immutable-u16-array/T': return '0x' + value.toString(16).padStart(4, '0')
    case 'bool/T': return value ? 'true' : 'false'
    case '(Nullable text/T)':
    case 'text/T': {
      if (!wasm) throw new Error('Missing evaluation text reader. Rebuild the dX compiler from this checkout.')
      if (reader?.wasm !== wasm) {
        const api = instantiate(wasm)
        reader = {wasm, units: api.units, read: transfer(api).readText}
      }
      const size = reader.units(value)
      if (!preview) return JSON.stringify(reader.read(value, size))
      if (!Number.isSafeInteger(maxTextUnits) || maxTextUnits < 0) {
        throw new Error('Missing evaluation text limit. Rebuild the dX compiler from this checkout.')
      }
      if (size <= maxTextUnits) return JSON.stringify(reader.read(value, size))
      // One unit of lookahead distinguishes a split pair from an isolated high surrogate.
      const text = reader.read(value, maxTextUnits + 1)
      const end = text.codePointAt(maxTextUnits - 1) > 0xffff ? maxTextUnits - 1 : maxTextUnits
      preview.truncated = true
      return JSON.stringify(text.slice(0, end)) + '…'
    }
    default: return Object.is(value, -0) ? '-0' : String(value)
  }
}

function render(reply, api, value) {
  const {type, shape, limit} = reply
  if (value === null) return {ok: true, type, value: 'null'}
  if (typeof shape === 'string') return {ok: true, type, value: display(shape, reply.reader, value)}
  const preview = {ok: true, type, truncated: false}
  const aggregates = new Map()
  let remaining = limit
  function field(items, name, shape, ...args) {
    if (!remaining) {
      preview.truncated = true
      return '…'
    }
    remaining--
    return visit(api[name](items, ...args), shape)
  }
  function visit(items, node) {
    if (items === null) return 'null'
    if (typeof node === 'string') return display(node, reply.reader, items, preview, reply.textLimit)
    const [kind, id, child, other] = node
    if (kind === 'list') {
      const parts = ['list']
      while (!api['empty' + id](items)) {
        if (!remaining) {
          preview.truncated = true
          parts.push('…')
          break
        }
        parts.push(field(items, 'head' + id, child))
        items = api['tail' + id](items)
      }
      return '(' + parts.join(' ') + ')'
    }
    if (kind === 'ancestor') return visit(items, aggregates.get(id))
    if (kind === 'enum' || kind === 'record') aggregates.set(id, node)
    if (kind === 'enum') {
      const tag = api['tag' + id](items)
      const [name, payloads] = child[tag]
      const parts = [name]
      for (const [i, shape] of payloads.entries()) {
        if (!remaining) {
          preview.truncated = true
          parts.push('…')
          break
        }
        parts.push(field(items, 'payload' + id + '-' + tag + '-' + i, shape))
      }
      return '(' + parts.join(' ') + ')'
    }
    if (kind === 'record') {
      const fields = []
      for (const [name, shape] of child) {
        if (!remaining) {
          preview.truncated = true
          fields.push('…')
          break
        }
        fields.push(':' + name + ' ' + field(items, 'field' + id + '-' + fields.length, shape))
      }
      return '{' + fields.join(' ') + '}'
    }
    if (kind === 'pair') {
      const first = field(items, 'first' + id, child)
      const second = field(items, 'second' + id, other)
      return '(Pair ' + first + ' ' + second + ')'
    }
    const size = api['size' + id]
    if (!size) throw new Error('Unsupported evaluation preview. Rebuild the dX compiler from this checkout.')
    const length = size(items)
    if (node === shape) preview.length = length
    const parts = []
    const snapshot = api['preview' + id]
    const indexed = api['entry' + id + '-0']
    let available = length
    if (snapshot && length && remaining) {
      items = snapshot(items, Math.ceil(remaining / child.length))
      available = api['count' + id](items)
    }
    let i = 0
    // Charge every slot before reading it, including empty child arrays.
    while (i < available && remaining > 0) {
      if (indexed) {
        const fields = child.map((shape, index) => field(items, 'entry' + id + '-' + index, shape, i))
        const entry = fields.join(' ')
        if (fields.length === 1) parts.push(entry)
        else parts.push(kind === 'rb-tree' || kind === 'map' ? '[' + entry + ']' : '(range ' + entry + ')')
      } else {
        parts.push(field(items, 'item' + id, child, i))
      }
      i++
    }
    if (i < length) {
      preview.truncated = true
      parts.push('… ' + (length - i) + ' more')
    }
    if (kind === 'array') return '[' + parts.join(' ') + ']'
    return ['(' + kind, ...parts].join(' ') + ')'
  }
  preview.value = visit(value, shape)
  return preview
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
    return render(reply, api, value)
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
