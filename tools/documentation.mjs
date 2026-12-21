import {existsSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {transfer} from './transfer.mjs'

// Bundled help has no compiler or cache requirements.
const bundled = new URL('../lib/catalog.wasm', import.meta.url)
const checkout = existsSync(bundled) ? null : await import('./standalone.mjs')

/**
 * Opens the bundled reader or builds the checkout reader when a compiler is available.
 * Rejects unpaired UTF-16 surrogates in sources and search terms.
 */
export function catalogReader(compiler, heap) {
  const module = checkout
    ? compiler && checkout.toolModule(compiler, fileURLToPath(new URL('../pkg/catalog.dx', import.meta.url)), undefined, heap)
    : new WebAssembly.Module(readFileSync(bundled))
  if (!module) return
  const api = new WebAssembly.Instance(module).exports
  const {inputText, readText} = transfer(api)
  function checked(source, term = false) {
    const [failed, text] = api.checked(inputText(source), term)
    if (failed) throw new Error(readText(text))
    return text
  }
  function format(label, source) {
    const [failed, text] = api['format-file'](checked(label), checked(source))
    if (failed) throw new Error(readText(text))
    return text === null ? source : readText(text)
  }
  return {
    catalog(source, name, {symbol = '', term = '', sexp = false, local = false, extra = []} = {}) {
      const page = api.catalog(checked(source), checked(name), checked(symbol), checked(term, true), sexp, local)
      for (const source of extra) api.operations(page, checked(source))
      return readText(api.render(page))
    },
    format: api['format-file'] && format,
    examples: (source, term = '') => JSON.parse(readText(api.examples(checked(source), checked(term, true)))),
    exampleSource: source => readText(api['example-source'](checked(source))) || undefined,
  }
}
