import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'
import {transfer} from './transfer.mjs'

/** Builds the cached reader with the selected command. */
export function buildReader(compiler) {
  return compileReader(source => toolModule(compiler, source))
}

/** Compiles the reader by path and shares one transfer page for input, labels and output. */
export function compileReader(compile) {
  const source = fileURLToPath(new URL('./wasm-to-dx.dx', import.meta.url))
  const api = new WebAssembly.Instance(compile(source)).exports
  const {input, readText} = transfer(api)

  function labels(names) {
    const selection = api.labels(names.length)
    names.forEach((name, i) => api['set-label'](selection, i, input(Buffer.from(name))))
    return selection
  }

  return {input, labels, recover: api.recover, readText}
}
