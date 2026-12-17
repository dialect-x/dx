import {closeSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {compileStandalone, sourceLayout, standard} from '../tools/standalone.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'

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
 * Runs a trusted compiler in a fresh WASI instance for one loose fixture.
 * Calls written with the total bytes on stdout after each successful write.
 */
export function fixtureCommand(module, work, entry, query, names = [], written) {
  const {WASI} = process.getBuiltinModule('node:wasi')
  const {root, file} = sourceLayout(entry)
  const args = ['dx', '--std-preopen', '--entry', file, query, ...names]
  const io = mkdtempSync(join(work, 'io-'))
  const streams = []
  function open(name) {
    const fd = openSync(join(io, name), 'wx+')
    streams.push(fd)
    return fd
  }
  try {
    const stdout = open('stdout')
    const host = new WASI({version: 'preview1', args, preopens: {'.': root, std: standard},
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
    const instance = new WebAssembly.Instance(module, imports)
    try {
      const code = host.start(instance)
      if (code !== 0) throw new Error(readFileSync(join(io, 'stderr'), 'utf8').trimEnd() || 'Compiler exited with ' + code)
      return readFileSync(join(io, 'stdout'))
    } finally {
      // Thousands of source graphs can exhaust the host descriptor limit before garbage collection.
      wasi.fd_close(3)
      wasi.fd_close(4)
    }
  } finally {
    for (const fd of streams) closeSync(fd)
  }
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
