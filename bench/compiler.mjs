import {localCompiler} from '../tools/local-compiler.mjs'

/** Selects one compiler generation for the entire benchmark. */
export function command() {
  const compiler = process.env.DX_COMPILER || localCompiler()
  if (!compiler) throw new Error('Run tools/seed.sh or set DX_COMPILER')
  return compiler
}
