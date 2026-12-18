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
      range(start, end) { hits.push([start, end]) },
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
  const page = Buffer.from(api.memory.buffer)
  const capacity = page.length / 2
  const {readText: decode} = transfer(api)
  function load(text) {
    const input = api.buffer(text.length)
    for (let offset = 0; offset < text.length; offset += capacity) {
      const units = page.write(text.slice(offset, offset + capacity), 'utf16le') / 2
      api['copy-input'](input, offset, units)
    }
    return input
  }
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
    jsonView(label, source, maxBytes = 64 * 1024 * 1024) {
      const result = api['json-view'](load(source), load(label))
      check(api['edit-error'](result))
      // Include the final newline in the same output budget as the JSON command.
      const value = api['edit-source'](result)
      const view = api.units(value) < maxBytes ? decode(value) + '\n' : undefined
      if (view === undefined || Buffer.byteLength(view) > maxBytes) throw new Error(label + ': JSON view exceeds output limit')
      return view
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
    matches({plan, replacement}, input, write, details) {
      hits = []
      file = input
      replacements = replacement
      try {
        const patch = api['find-matches'](plan, input.roots, details)
        check(api['edit-error'](patch))
        // A preview needs only the original hits and the requested replacement.
        const updated = write && hits.length ? decode(api['edit-source'](patch)) : undefined
        return {nodes: hits, updated}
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
