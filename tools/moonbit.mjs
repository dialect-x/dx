import {createCompilerSession} from './compiler-session.mjs'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/**
 * Compiles a dX client and its module sources with the bootstrap compiler.
 * @returns Wasm bytes assembled from the generated WAT.
 */
export function compileMoonBit(work, source, modules = new Map(), assembler = 'wasm-tools') {
  const args = Array.from(modules, ([name, body]) => ['--module-source', name, body]).flat()
  const output = execFileSync('moon', ['run', 'src/cmd/dx', '--', ...args, source], {cwd: root, maxBuffer: 64 * 1024 * 1024})
  return assembleWat(work, output, assembler)
}

/**
 * Writes WAT in the working directory and assembles it into Wasm bytes.
 */
export function assembleWat(work, output, assembler = 'wasm-tools') {
  const wat = join(work, 'client.wat')
  const wasm = join(work, 'client.wasm')
  writeFileSync(wat, output)
  const flags = assembler === 'moon-wasm-opt' ? ['--all-features', '--disable-custom-descriptors'] : ['parse']
  execFileSync(assembler, [...flags, wat, '-o', wasm])
  return readFileSync(wasm)
}

/**
 * Creates a session for compiling multiple fixtures.
 * The session prefers direct Wasm emission unless the caller selects an assembler.
 */
export function fixtureCompiler(work) {
  let compiler
  return function compile(source, modules = new Map(), assembler) {
    compiler ??= createCompilerSession(path => { throw new Error('Unexpected file import: ' + path) })
    const inputs = JSON.stringify(Object.fromEntries(modules))
    // Explicit assembler comparisons must always exercise the selected tool.
    const output = assembler === undefined
      ? compiler.compile_fixture(source, inputs)
      : compiler.compile(source, inputs)
    if (output.startsWith('wasm:')) return Buffer.from(output.slice(5), 'base64')
    return assembleWat(work, output, assembler)
  }
}
