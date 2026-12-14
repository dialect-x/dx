import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {compileStandalone, compilerArgs, compilerFeatures, sourceLayout} from '../tools/standalone.mjs'
import {fixtureCompiler} from '../tools/moonbit.mjs'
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
    compile(source, modules = new Map(), assembler) {
      if (assembler) throw new Error('An assembler comparison requires the bootstrap compiler')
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

// Only accept native code produced here from the selected Wasm in the suite’s private directory.
// Each invocation still gets a new process, memory and WASI directory grants.
function prepareModules(work, compiler) {
  const image = join(mkdtempSync(join(work, 'compiler-')), 'compiler.cwasm')
  execFileSync('wasmtime', ['compile', '-W', compilerFeatures, '-o', image, compiler])
  return entry => {
    const args = compilerArgs(image, sourceLayout(entry), 'module')
    args.splice(1, 0, '--allow-precompiled')
    try {
      return execFileSync('wasmtime', args, {stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
    } catch (error) {
      throw new Error(error.stderr?.toString().trimEnd() || error.message)
    }
  }
}

/** Compiles independent module graphs with the selected compiler. */
export function moduleCompiler(work, compiler, {precompile = false} = {}) {
  if (!compiler) return fixtureCompiler(work)
  const compile = precompile ? prepareModules(work, compiler) : entry => compileStandalone(compiler, entry, 'module')
  return (source, modules = new Map(), assembler) => {
    if (assembler) throw new Error('An assembler comparison requires the bootstrap compiler')
    // Each fixture needs a fresh import tree so a previous dependency cannot mask a missing file.
    const dir = mkdtempSync(join(work, 'module-'))
    const entry = join(dir, 'entry.dx')
    writeFileSync(entry, source, {flag: 'wx'})
    for (const [name, body] of modules) {
      const file = join(dir, modulePath(name))
      mkdirSync(dirname(file), {recursive: true})
      writeFileSync(file, body, {flag: 'wx'})
    }
    return compile(entry)
  }
}
