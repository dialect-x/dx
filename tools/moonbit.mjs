import {createCompilerSession} from './compiler-session.mjs'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/**
 * Use to build a dX client with the bootstrap compiler.
 * Pass module sources to the command and assemble its WAT into Wasm bytes.
 */
export function compileMoonBit(work, source, modules = new Map(), assembler = 'wasm-tools') {
  const args = Array.from(modules, ([name, body]) => ['--module-source', name, body]).flat()
  const output = execFileSync('moon', ['run', 'src/cmd/dx', '--', ...args, source], {cwd: root, maxBuffer: 64 * 1024 * 1024})
  return assembleWat(work, output, assembler)
}

/**
 * Use to turn compiler text output into an executable module.
 * Write the WAT in the working directory and return bytes from the selected assembler.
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
 * Use to compile multiple fixtures with one session.
 * Return a compiler that prefers direct Wasm emission unless an assembler is explicitly requested.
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
