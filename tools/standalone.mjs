import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {basename, dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const standard = fileURLToPath(new URL('../std', import.meta.url))

/** Extracts the optional compiler argument before a tool parses its own flags. */
export function takeCompiler(args) {
  if (args[0] !== '--compiler') return null
  const [, path] = args.splice(0, 2)
  if (!path) throw new Error('--compiler requires FILE.wasm')
  return resolve(path)
}

/**
 * Runs a trusted compiler with independent source and standard library directories.
 * @returns The compiler output without consuming the script's stdin.
 */
export function compileStandalone(compiler, entry, query, {block, names = []} = {}) {
  const root = dirname(resolve(entry))
  if (root.includes('::') || standard.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
  try {
    return execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
      '--dir', root + '::.', '--dir', standard + '::std', resolve(compiler),
      '--std-preopen', '--entry', basename(entry), ...(block ? ['--test-block'] : []), query, ...names],
      {input: block?.source, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
  } catch (error) {
    throw new Error(error.stderr?.toString().trimEnd() || error.message)
  }
}

if (import.meta.main) {
  const [, , compiler, entry, output] = process.argv
  try {
    const bytes = compileStandalone(compiler, entry, output ? 'build' : 'check')
    if (output) {
      const imports = WebAssembly.Module.imports(new WebAssembly.Module(bytes))
      const needs = (module, name) => imports.some(i => i.module === module && i.name === name)
      writeFileSync(output, bytes, {flag: 'wx'})
      console.log(needs('wasi:clocks/monotonic-clock@0.2.0', 'now'), needs('dx_process_v1', 'run'))
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
