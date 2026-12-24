import {lstatSync, readFileSync, writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {moduleSnapshot} from './check-source.mjs'
import {createCompiler} from './in-memory.mjs'

const {values: {module: adapter, help}, positionals} = parseArgs({
  allowPositionals: true, options: {module: {type: 'boolean'}, help: {type: 'boolean'}},
})
const [output, seed] = positionals
if (help || !output || !seed || positionals.length > 2) {
  console.error('Usage: node tools/bootstrap.mjs [--module] OUTPUT.wasm ADAPTER.wasm')
  process.exit(help ? 0 : 2)
}

const entry = adapter ? 'compiler/adapter.dx' : 'compiler/lookup.dx'

function hasFunction(module, name) {
  return WebAssembly.Module.exports(module).some(item => item.kind === 'function' && item.name === name)
}

function isAdapter(module) {
  return WebAssembly.Module.imports(module).length === 0 &&
    hasFunction(module, 'build-command') && hasFunction(module, 'compile-module')
}

function bootstrap(bytes) {
  const module = new WebAssembly.Module(bytes)
  if (!isAdapter(module)) {
    throw new Error('Expected an import-free in-memory compiler seed')
  }
  const host = createCompiler(module, moduleSnapshot('std'))
  const sources = host.snapshot(moduleSnapshot('compiler'))
  const result = adapter ? sources.compile(entry) : sources.buildCommand(entry)
  if (result.error) throw new Error(result.error)
  return result.bytes
}

if (lstatSync(output, {throwIfNoEntry: false})) throw new Error('Output already exists: ' + output)
const result = bootstrap(readFileSync(seed))
const compiled = new WebAssembly.Module(result)
if (adapter ? !isAdapter(compiled) : !hasFunction(compiled, '_start')) {
  throw new Error(adapter ? 'Expected an import-free compiler module' : 'Expected a WASI compiler command')
}
writeFileSync(output, result, {flag: 'wx'})
