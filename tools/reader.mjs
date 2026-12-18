import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'

/**
 * Instantiates the cached dX reader for an editing session.
 * @returns A source range provider shared by queries, files and replacement checks.
 */
export function standaloneReader(compiler) {
  const path = fileURLToPath(new URL('../compiler/span.dx', import.meta.url))
  const module = toolModule(compiler, path, [
    'ranges', 'length', 'copy-text', 'json-view', 'query', 'query-error', 'query-info', 'document', 'document-error',
    'find-matches', 'format', 'repair', 'edit-error', 'edit-source',
  ])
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
  function reserve(bytes) {
    const extra = bytes - api.memory.buffer.byteLength
    if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
    return Buffer.from(api.memory.buffer, 0, bytes)
  }
  function load(source, label = '') {
    reserve((source.length + label.length) * 2).write(source + label, 'utf16le')
  }
  function decode(value) {
    const buffer = reserve(api.length(value) * 2)
    api['copy-text'](value)
    return buffer.toString('utf16le')
  }
  function check(message) {
    if (api.length(message)) throw new Error(decode(message))
  }
  function edit(operation, label, source, ...args) {
    load(source, label)
    const result = operation(source.length, label.length, ...args)
    check(api['edit-error'](result))
    return decode(api['edit-source'](result))
  }
  return {
    compiler,
    form_ranges(label, source) {
      hits = []
      load(source, label)
      check(api.ranges(source.length, label.length))
      return hits
    },
    format(label, source, strict = true) {
      return edit(api.format, label, source, strict)
    },
    repair(label, source) {
      return edit(api.repair, label, source)
    },
    jsonView(label, source, maxBytes = 64 * 1024 * 1024) {
      load(source)
      const result = api['json-view'](source.length)
      const error = api['edit-error'](result)
      if (api.length(error)) throw new Error(label + ': ' + decode(error))
      // Include the final newline in the same output budget as the JSON command.
      const value = api['edit-source'](result)
      const view = api.length(value) < maxBytes ? decode(value) + '\n' : undefined
      if (view === undefined || Buffer.byteLength(view) > maxBytes) throw new Error(label + ': JSON view exceeds output limit')
      return view
    },
    compileRequest(source) {
      load(source)
      const plan = api.query(source.length)
      check(api['query-error'](plan))
      return {plan, ...JSON.parse(decode(api['query-info'](plan)))}
    },
    document(label, source) {
      load(source, label)
      const doc = api.document(source.length, label.length)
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
