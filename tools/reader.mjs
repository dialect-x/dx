import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'

/**
 * Instantiates the cached dX reader for an editing session.
 * @returns A source range provider shared by queries, files and replacement checks.
 */
export function standaloneReader(compiler) {
  const path = fileURLToPath(new URL('../compiler/span.dx', import.meta.url))
  const module = toolModule(compiler, path, [
    'ranges', 'length', 'copy-text', 'query', 'query-error', 'required-token', 'document', 'document-error', 'find-matches',
    'apply-patch', 'patch-error', 'patch-source',
  ])
  let ranges, hits, text
  const api = new WebAssembly.Instance(module, {
    reader: {
      range(start, end) { ranges.push([start, end]) },
      hit(start, end, h, he, n, ne) {
        const node = {start, end}
        if (he) node.head = text.slice(h, he)
        if (ne) node.name = '([{"'.includes(text[n]) ? null : text.slice(n, ne)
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
  return {
    compiler,
    form_ranges(label, source) {
      ranges = []
      load(source, label)
      check(api.ranges(source.length, label.length))
      return ranges
    },
    compileSelector(source) {
      load(source)
      const plan = api.query(source.length)
      check(api['query-error'](plan))
      return {plan, required: decode(api['required-token'](plan))}
    },
    document(label, source) {
      load(source, label)
      const doc = api.document(source.length, label.length)
      check(api['document-error'](doc))
      return doc
    },
    matches(plan, doc, source, replacement, write) {
      hits = []
      text = source
      try {
        if (replacement === undefined) {
          api['find-matches'](plan, doc)
          return {nodes: hits}
        }
        load(replacement)
        const patch = api['apply-patch'](plan, doc, replacement.length)
        check(api['patch-error'](patch))
        // A preview needs only the original hits and the requested replacement.
        const updated = write && hits.length ? decode(api['patch-source'](patch)) : undefined
        return {nodes: hits, updated}
      } finally {
        hits = text = undefined
      }
    },
  }
}

/** Reads closing-order ranges directly or decodes a bootstrap session response. */
export function rangesOf(session, path, source) {
  const ranges = session.form_ranges(path, source)
  return typeof ranges === 'string' ? JSON.parse(ranges) : ranges
}
