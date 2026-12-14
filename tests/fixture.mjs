import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {compileStandalone, compilerArgs, compilerFeatures, sourceLayout} from '../tools/standalone.mjs'
import {fixtureCompiler} from '../tools/moonbit.mjs'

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
      if (name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid fixture path ' + name)
      const file = join(dir, name + '.dx')
      mkdirSync(dirname(file), {recursive: true})
      writeFileSync(file, body, {flag: 'wx'})
    }
    return compile(entry)
  }
}
