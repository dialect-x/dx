import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'

/**
 * Instantiates the cached dX reader for an editing session.
 * @returns A source range provider shared by queries, files and replacement checks.
 */
export function standaloneReader(compiler) {
  const path = fileURLToPath(new URL('../compiler/span.dx', import.meta.url))
  const module = toolModule(compiler, path, [
    'ranges', 'length', 'copy-text', 'json-view', 'query', 'query-error', 'required-token', 'document', 'document-error', 'find-matches',
    'compile-patch', 'plan-error', 'patch-token', 'apply-patch', 'format', 'repair', 'edit-error', 'edit-source',
  ])
  let ranges, hits, text
  const api = new WebAssembly.Instance(module, {
    reader: {
      range(start, end) { ranges.push([start, end]) },
      hit(start, end, h, he, n, ne, rule) {
        const node = {start, end}
        if (he) node.head = text.slice(h, he)
        if (ne) node.name = '([{"'.includes(text[n]) ? null : text.slice(n, ne)
        if (rule >= 0) node.rule = rule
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
      ranges = []
      load(source, label)
      check(api.ranges(source.length, label.length))
      return ranges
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
    compileSelector(source) {
      load(source)
      const plan = api.query(source.length)
      check(api['query-error'](plan))
      return {plan, required: decode(api['required-token'](plan))}
    },
    compilePatch(rules) {
      const clauses = rules.map(({expression, replacement}) => '(replace ' + expression + ' ' + replacement + ')')
      const source = '(patch ' + clauses.join(' ') + ')'
      load(source)
      const plan = api['compile-patch'](source.length)
      check(api['plan-error'](plan))
      return {plan, required: decode(api['patch-token'](plan)), replacement: rules.map(rule => rule.replacement)}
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
          check(api['find-matches'](plan, doc))
          return {nodes: hits}
        }
        const patch = api['apply-patch'](plan, doc)
        check(api['edit-error'](patch))
        // A preview needs only the original hits and the requested replacement.
        const updated = write && hits.length ? decode(api['edit-source'](patch)) : undefined
        return {nodes: hits, updated}
      } finally {
        hits = text = undefined
      }
    },
  }
}

/** Reads written form ranges in closing order. */
export function rangesOf(session, path, source) {
  return session.form_ranges(path, source)
}
