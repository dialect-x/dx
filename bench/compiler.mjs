import {fileURLToPath} from 'node:url'
import {localCompiler} from '../tools/local-compiler.mjs'
import {toolModule} from '../tools/standalone.mjs'

/** Selects one compiler generation for the entire benchmark. */
export function command() {
  const compiler = process.env.DX_COMPILER || localCompiler()
  if (!compiler) throw new Error('Run node tools/seed.mjs or set DX_COMPILER')
  return compiler
}

/** Builds the in-memory compiler before the timed samples begin. */
export function adapter() {
  return toolModule(command(), fileURLToPath(new URL('../compiler/adapter.dx', import.meta.url)))
}
