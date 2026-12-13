import {execFileSync} from 'node:child_process'
import {realpathSync, statSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const standard = fileURLToPath(new URL('../std', import.meta.url))

/** Extracts the optional compiler argument before a tool parses its own flags. */
export function takeCompiler(args) {
  if (args[0] !== '--compiler') return null
  const [, path] = args.splice(0, 2)
  if (!path) throw new Error('--compiler requires FILE.wasm')
  return resolve(path)
}

/** Resolves a compiler workspace independently of the script's runtime grants. */
export function sourceLayout(entry, workspace) {
  const dir = realpathSync(dirname(resolve(entry)))
  const root = workspace ? realpathSync(workspace) : dir
  const prefix = relative(root, dir)
  if (prefix === '..' || prefix.startsWith('../')) throw new Error('Expected an entry inside the granted workspace')
  const library = !!statSync(join(dir, 'dx.lib'), {throwIfNoEntry: false})
  // Preserve the standard namespace only for an entry in this installation's own library.
  if (!library && dir === realpathSync(standard)) return {root: dir, file: join('std', basename(entry)), library}
  // A loose script needs only its own directory even when a suite spans many projects.
  return library ? {root, file: join(prefix, basename(entry)), library} : {root: dir, file: basename(entry), library}
}

/** Resolves a definition relative to the same grants used to read its source. */
export function definitionPath(answer, layout) {
  return resolve(answer.startsWith('std/') ? dirname(standard) : layout.root, answer)
}

/** Builds the Wasmtime arguments shared by one-shot and resident invocations. */
export function compilerArgs(compiler, layout, query, names = [], block = false) {
  const {root, file, library} = layout
  if (root.includes('::') || standard.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
  return ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
    '--dir', root + '::.', '--dir', standard + '::std', resolve(compiler),
    '--std-preopen', '--entry', file, ...(library ? ['--library'] : []), ...(block ? ['--test-block'] : []), query, ...names]
}

/**
 * Runs a trusted compiler with independent source and standard library directories.
 * @returns The compiler output without consuming the script's stdin.
 */
export function compileStandalone(compiler, entry, query, {block, names = [], layout = sourceLayout(entry)} = {}) {
  try {
    return execFileSync('wasmtime', compilerArgs(compiler, layout, query, names, block),
      {input: block?.source, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
  } catch (error) {
    throw new Error(error.stderr?.toString().trimEnd() || error.message)
  }
}

/** Validates a private build artifact with the target engine when Node lacks a Wasm proposal. */
export function validateWithWasmtime(path, bytes) {
  // Wasmtime also accepts text and components, while the compiler must return a core binary.
  if (!bytes.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) {
    throw new Error('Invalid standalone Wasm output')
  }
  // Both build paths use a fresh temporary directory and remove the compiled file with it.
  execFileSync('wasmtime', ['compile', '-O', 'opt-level=0',
    '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y,wide-arithmetic=y,custom-page-sizes=y',
    '-o', path + '.cwasm', path], {stdio: 'pipe'})
}

// A validated core module starts with optional custom, type and import sections.
// Stop before function declarations so Node never needs to decode the instruction stream.
function importPrefix(bytes) {
  let end = 8
  while (end < bytes.length && bytes[end] <= 2) {
    const id = bytes[end++]
    let size = 0
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = bytes[end++]
      size += (byte & 127) * 2 ** shift
      if (byte < 128) break
    }
    end += size
    if (id === 2) break
  }
  return bytes.subarray(0, end)
}

function commandImports(bytes, path) {
  let module
  try {
    module = new WebAssembly.Module(bytes)
  } catch (error) {
    if (!(error instanceof WebAssembly.CompileError)) throw error
    validateWithWasmtime(path, bytes)
    module = new WebAssembly.Module(importPrefix(bytes))
  }
  return WebAssembly.Module.imports(module)
}

if (import.meta.main) {
  const [, , compiler, workspace, entry, output] = process.argv
  try {
    const bytes = compileStandalone(compiler, entry, output ? 'build' : 'check', {layout: sourceLayout(entry, workspace)})
    if (output) {
      writeFileSync(output, bytes, {flag: 'wx'})
      const imports = commandImports(bytes, output)
      const needs = (module, name) => imports.some(i => i.module === module && i.name === name)
      console.log(needs('wasi:clocks/monotonic-clock@0.2.0', 'now'), needs('dx_process_v1', 'run'))
    }
  } catch (error) {
    console.error(error.stderr?.toString().trimEnd() || error.message)
    process.exitCode = 1
  }
}
