import {existsSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {transfer} from './transfer.mjs'

// The bundled example reader needs no compiler or cache.
const bundled = new URL('../lib/documentation-reader.wasm', import.meta.url)
const checkout = existsSync(bundled) ? null : await import('./standalone.mjs')

/**
 * Opens the bundled reader or builds the checkout reader when a compiler is available.
 * Rejects unpaired UTF-16 surrogates in sources and search terms.
 */
export function documentationReader(compiler, heap) {
  const module = checkout
    ? compiler && checkout.toolModule(compiler, fileURLToPath(new URL('../support/documentation-reader.dx', import.meta.url)), undefined, heap)
    : new WebAssembly.Module(readFileSync(bundled))
  if (!module) return
  const api = new WebAssembly.Instance(module).exports
  const {inputText, readText} = transfer(api)
  function checked(source, term = false) {
    const [failed, text] = api.checked(inputText(source), term)
    if (failed) throw new Error(readText(text))
    return text
  }
  return {
    examples: (source, term = '') => JSON.parse(readText(api.examples(checked(source), checked(term, true)))),
    exampleSource: source => readText(api['example-source'](checked(source))) || undefined,
  }
}
