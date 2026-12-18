import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'
import {transfer} from './transfer.mjs'

/**
 * Instantiates the cached dX reader for an editing session.
 * Rejects unpaired UTF-16 surrogates in labels, source text and selector requests.
 * @returns A source range provider shared by queries, files and replacement checks.
 */
export function standaloneReader(compiler) {
  const path = fileURLToPath(new URL('../compiler/span.dx', import.meta.url))
  const module = toolModule(compiler, path)
  let hits, file, replacements
  const api = new WebAssembly.Instance(module, {
    reader: {
      ranges(count) {
        for (let i = 0; i < count * 8; i += 8) {
          hits.push([page.getInt32(i, true), page.getInt32(i + 4, true)])
        }
      },
      hit(start, end, h, he, n, ne, rule, line, column) {
        const {label: path, source} = file
        const node = {path, line, column, start, end, text: source.slice(start, end)}
        if (he) {
          node.head = source.slice(h, he)
          node.name = ne ? source.slice(n, ne) : undefined
        }
        if (rule >= 0) node.replacement = replacements[rule]
        hits.push(node)
      },
    },
  }).exports
  const page = new DataView(api.memory.buffer)
  const {inputText: load, readText: decode} = transfer(api)
  function check(message) {
    if (api.units(message)) throw new Error(decode(message))
  }
  function edit(operation, label, source) {
    const result = operation(load(source), load(label))
    check(api['edit-error'](result))
    return decode(api['edit-source'](result))
  }
  return {
    compiler,
    form_ranges(label, source) {
      hits = []
      check(api['edit-error'](api.ranges(load(source), load(label))))
      return hits
    },
    format(label, source) {
      return edit(api.format, label, source)
    },
    repair(label, source) {
      return edit(api.repair, label, source)
    },
    jsonDocument(label, source, maxBytes = 64 * 1024 * 1024) {
      const roots = api['json-document'](load(source), load(label), maxBytes)
      check(api['document-error'](roots))
      return {roots, source: decode(api['document-source'](roots)) + '\n'}
    },
    compileRequest(source) {
      const plan = api.query(load(source))
      check(api['query-error'](plan))
      return {plan, ...JSON.parse(decode(api['query-info'](plan)))}
    },
    document(label, source) {
      const doc = api.document(load(source), load(label))
      check(api['document-error'](doc))
      return doc
    },
    spans({plan}, {roots}, batch, emit) {
      const view = api.spans(plan, roots)
      let first = 0
      for (;;) {
        const [count, text] = api.rows(view, first, batch)
        if (count < 0) throw new Error(decode(text))
        if (!count) return first
        emit(decode(text))
        first += count
      }
    },
    matches({plan, replacement}, input, write, details) {
      hits = []
      file = input
      replacements = replacement
      try {
        const [count, text] = api['find-matches'](plan, input.roots, details)
        if (count < 0) throw new Error(decode(text))
        // A preview needs only the original hits and the requested replacement.
        const updated = write && count ? decode(text) : undefined
        return {nodes: hits, count, updated}
      } finally {
        hits = file = replacements = undefined
      }
    },
  }
}

/** Reads written form ranges in closing order. */
export function rangesOf(session, path, source) {
  return session.form_ranges(path, source)
}
