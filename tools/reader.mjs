import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'
import {transfer} from './transfer.mjs'

/**
 * Writes a complete preview and fails quietly if the downstream reader closes its pipe.
 */
export function writePreview(source) {
  process.stdout.once('error', error => {
    if (error.code !== 'EPIPE') throw error
    process.exitCode = 1
  })
  process.stdout.write(source)
}

/**
 * Instantiates the cached dX reader for an editing session.
 * Rejects unpaired UTF-16 surrogates in labels, source text and selector requests.
 * @returns A source range provider shared by queries, files and replacement checks.
 */
export function standaloneReader(compiler) {
  const path = fileURLToPath(new URL('../compiler/span.dx', import.meta.url))
  const module = toolModule(compiler, path)
  // Reuse each literal or replacement without retaining completed requests.
  const decoded = new WeakMap()
  let hits, file
  const api = new WebAssembly.Instance(module, {
    reader: {
      argument(args, index) { return load(args[index]) },
      contains(source, word) {
        return source.includes(decoded.getOrInsertComputed(word, decode))
      },
      ranges(count) {
        for (let i = 0; i < count * 8; i += 8) {
          hits.push([page.getInt32(i, true), page.getInt32(i + 4, true)])
        }
      },
      hit(start, end, h, he, n, ne, replacement, line, column, lo, hi) {
        const {label: path, source} = file
        const node = {path, line, column, start, end, text: source.slice(start, end)}
        if (he) {
          node.head = source.slice(h, he)
          node.name = ne ? source.slice(n, ne) : undefined
        }
        if (hi >= 0) node.original = {path: path.slice(0, -'#sexp'.length), start: lo, end: hi}
        if (replacement !== null) node.replacement = decoded.getOrInsertComputed(replacement, decode)
        hits.push(node)
      },
    },
  }).exports
  const page = new DataView(api.memory.buffer)
  const {inputText: load, readText: decode} = transfer(api)
  function check(message) {
    if (api.units(message)) throw new Error(decode(message))
  }
  function request(plan) {
    check(api['query-error'](plan))
    const [name, groups, metadata, patch] = api['query-info'](plan)
    const skipped = (text, roots = null) => !api['may-match'](groups, text, roots, plan)
    return {plan, file: name === null ? undefined : decode(name), metadata, patch, skipped, groups}
  }
  function edit(operation, label, source) {
    const result = operation(load(source), load(label))
    check(api['edit-error'](result))
    const output = api['edit-source'](result)
    return output === null ? source : decode(output)
  }
  function rows(read, emit, source, total = Infinity) {
    let first = 0
    while (first < total) {
      const [count, text, start, end, at] = read(first)
      if (count < 0) throw new Error(decode(text))
      if (!count) break
      const chunk = decode(text)
      emit(end ? chunk.slice(0, at) + source.slice(start, end) + chunk.slice(at) : chunk)
      first += count
    }
    return first
  }
  return {
    compiler,
    form_ranges(label, source) {
      hits = []
      check(api['edit-error'](api.ranges(load(source), load(label))))
      return hits
    },
    format(label, source) {
      if (!api['format-file']) throw new Error('The source reader cannot format named files. Update the dX tools.')
      return edit(api['format-file'], label, source)
    },
    repair(label, source, edits = false) {
      return edit(edits ? api['repair-edits'] : api.repair, label, source)
    },
    compileRequest(source) {
      return request(api.query(load(source)))
    },
    command(args) {
      const [plan, mode, first, workspace, write, check] = api.command(args, args.length)
      return {request: request(plan), mode: decode(mode), paths: args.slice(first),
        workspace: workspace < 0 ? undefined : args[workspace], write, check}
    },
    sessionPaths(paths) {
      check(api['session-paths'](paths, paths.length))
    },
    viewKind(label) {
      return decode(api['view-kind'](load(label)))
    },
    document(label, source, {groups = null, room = 0x7fffffff, limit = 64 * 1024 * 1024} = {}) {
      const [roots, projected, units, skip] = api.document(load(source), load(label), source,
        groups, Math.min(room, 0x7fffffff), limit)
      check(api['document-error'](roots))
      if (skip && units < 0) return null
      if (projected !== null) {
        source = decode(projected) + '\n'
        label += '#sexp'
      }
      return {label, source, roots, units, skip}
    },
    spans({plan}, {roots}, batch, emit) {
      const view = api.spans(plan, roots)
      return rows(first => api.rows(view, first, batch), emit)
    },
    matches({plan}, input, write, mode, batch) {
      hits = []
      file = input
      try {
        const [count, text, view] = api['find-matches'](plan, input.roots,
          mode === 'details', mode === 'forms', mode === 'preview' && batch)
        if (count < 0) throw new Error(decode(text))
        // Keep the original ranges available until a checked edit can be printed.
        const updated = write && count ? decode(text) : undefined
        if (mode === 'preview') {
          const render = emit => rows(first => api['preview-rows'](view, first), emit, input.source, count)
          return {count, updated, render}
        }
        return {nodes: hits, count, updated}
      } finally {
        hits = file = undefined
      }
    },
  }
}

/** Reads written form ranges in closing order. */
export function rangesOf(session, path, source) {
  return session.form_ranges(path, source)
}
