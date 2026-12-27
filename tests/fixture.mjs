import {execFileSync} from 'node:child_process'
import {closeSync, fstatSync, mkdirSync, mkdtempDisposableSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {compileStandalone, sourceLayout, standard} from '../tools/standalone.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'

/** Gives wasm-tools a complete input even if a synchronous stdin pipe stalls on macOS. */
export function wasmTools(args, input) {
  if (process.platform !== 'darwin') return execFileSync('wasm-tools', args, {input})
  using work = mkdtempDisposableSync(join(tmpdir(), 'dx-wasm-tools-'))
  const file = join(work.path, 'input')
  writeFileSync(file, input, {flag: 'wx'})
  return execFileSync('wasm-tools', [...args, file], {stdio: ['ignore', 'pipe', 'pipe']})
}

/** Assembles fixture text without validating the resulting module. */
export function assemble(wat) {
  return wasmTools(['parse'], wat)
}

/** Checks a fixture with the requested Wasm proposals enabled. */
export function validateWasm(bytes, features) {
  wasmTools(features ? ['validate', '--features', features] : ['validate'], bytes)
}

/** Prints a binary fixture as WAT. */
export function printWat(bytes, ...flags) {
  return wasmTools(['print', ...flags], bytes).toString('utf8')
}

/** Packs raw UTF-16 units for host tests that supply malformed text. */
export function foreignText() {
  const wasm = execFileSync('wasm-tools', ['parse', 'tests/fixtures/foreign-text.wat'])
  const api = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
  return s => {
    const value = api.make(s.length)
    for (let i = 0; i < s.length; i++) api.put(value, i, s.charCodeAt(i))
    return value
  }
}

function modulePath(name) {
  if (name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid fixture path ' + name)
  return name + '.dx'
}

/** Shares a Wasm instance and standard library while isolating each fixture’s files. */
export function memoryFixtures(adapter) {
  const host = createCompiler(new WebAssembly.Module(readFileSync(adapter)), moduleSnapshot('std'))
  function output({bytes, error}) {
    if (error) throw new Error(error)
    return Buffer.from(bytes)
  }
  return {
    compile(source, modules = new Map()) {
      const files = {'entry.dx': source}
      for (const [name, body] of modules) {
        const path = modulePath(name)
        if (Object.hasOwn(files, path)) throw new Error('Duplicate fixture path ' + path)
        files[path] = body
      }
      return output(host.compile(files, 'entry.dx'))
    },
    buildCommand(source) {
      return output(host.buildCommand({'main.dx': source}, 'main.dx'))
    },
  }
}

/**
 * Runs a trusted compiler with private streams and a fresh WASI instance.
 * Calls the optional write observer with the total byte count on stdout.
 */
export function commandResult(module, work, args, {preopens = {}, input = '', written} = {}) {
  const {WASI} = process.getBuiltinModule('node:wasi')
  const io = mkdtempSync(join(work, 'io-'))
  const streams = []
  function open(name) {
    const fd = openSync(join(io, name), name === 'stdin' ? 'r' : 'wx')
    streams.push(fd)
    return fd
  }
  try {
    writeFileSync(join(io, 'stdin'), input, {flag: 'wx'})
    const stdout = open('stdout')
    const host = new WASI({version: 'preview1', args: ['dx', ...args], preopens,
      stdin: open('stdin'), stdout, stderr: open('stderr'), returnOnExit: true})
    const imports = host.getImportObject()
    const wasi = imports.wasi_snapshot_preview1
    if (written) {
      const send = wasi.fd_write
      wasi.fd_write = (fd, ...args) => {
        const result = send(fd, ...args)
        if (fd === 1 && result === 0) written(fstatSync(stdout).size)
        return result
      }
    }
    try {
      const instance = new WebAssembly.Instance(module, imports)
      const status = host.start(instance)
      return {status, stdout: readFileSync(join(io, 'stdout')), stderr: readFileSync(join(io, 'stderr'))}
    } finally {
      // Thousands of source graphs can exhaust the host descriptor limit before garbage collection.
      const count = Object.keys(preopens).length
      for (let i = 0; i < count; i++) wasi.fd_close(3 + i)
    }
  } finally {
    for (const fd of streams) closeSync(fd)
    rmSync(io, {recursive: true, force: true})
  }
}

/**
 * Runs one compiler query against a loose fixture and returns both streams and the exit status.
 * Supplies documentation blocks over the private input stream.
 */
export function fixtureResult(module, work, entry, query, names = [], {block, written} = {}) {
  const {root, file} = sourceLayout(entry)
  const flags = block === undefined ? [] : ['--test-block']
  const args = ['--std-preopen', '--entry', file, ...flags, query, ...names]
  return commandResult(module, work, args, {preopens: {'.': root, std: standard}, input: block, written})
}

/** Returns the binary output of a compiler query on one loose fixture. */
export function fixtureCommand(module, work, entry, query, names = [], options) {
  const result = fixtureResult(module, work, entry, query, names, options)
  if (result.status) throw new Error(result.stderr.toString().trimEnd() || 'Compiler exited with ' + result.status)
  return result.stdout
}

/** Compiles independent module graphs with the selected compiler. */
export function moduleCompiler(work, compiler, {precompile = false} = {}) {
  if (!compiler) throw new Error('Expected a dX compiler path')
  const module = precompile && new WebAssembly.Module(readFileSync(compiler))
  return (source, modules = new Map()) => {
    // Each fixture needs a fresh import tree so a previous dependency cannot mask a missing file.
    const dir = mkdtempSync(join(work, 'module-'))
    const entry = join(dir, 'entry.dx')
    writeFileSync(entry, source, {flag: 'wx'})
    for (const [name, body] of modules) {
      const file = join(dir, modulePath(name))
      mkdirSync(dirname(file), {recursive: true})
      writeFileSync(file, body, {flag: 'wx'})
    }
    return module ? fixtureCommand(module, work, entry, 'module') : compileStandalone(compiler, entry, 'module')
  }
}
