import {existsSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'
import {transfer} from './transfer.mjs'

/**
 * Opens the bundled reader or builds the checkout reader when a compiler is available.
 * Rejects unpaired UTF-16 surrogates in sources and search terms.
 */
export function catalogReader(compiler) {
  const path = new URL('../lib/catalog.wasm', import.meta.url)
  const module = existsSync(path) ? new WebAssembly.Module(readFileSync(path))
    : compiler && toolModule(compiler, fileURLToPath(new URL('../pkg/catalog.dx', import.meta.url)))
  if (!module) return
  const api = new WebAssembly.Instance(module).exports
  const {inputText, readText} = transfer(api)
  function checked(source, term = false) {
    const [failed, text] = api.checked(inputText(source), term)
    if (failed) throw new Error(readText(text))
    return text
  }
  return {
    catalog(source, name, {symbol = '', term = '', sexp = false, local = false, extra = []} = {}) {
      const page = api.catalog(checked(source), checked(name), checked(symbol), checked(term, true), sexp, local)
      for (const op of extra) api.builtin(page, checked(op.symbol), checked(op.signature), checked(op.doc), !!op.requiresImport)
      return readText(api.render(page))
    },
    formatExamples: source => readText(api['format-examples'](checked(source))) || source,
    examples: (source, term = '') => JSON.parse(readText(api.examples(checked(source), checked(term, true)))),
    exampleSource: source => readText(api['example-source'](checked(source))) || undefined,
  }
}
