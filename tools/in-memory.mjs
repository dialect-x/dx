/**
 * Instantiates the dX compiler with source files supplied by its host.
 * Omit the export names when compiling to use the source module’s own exports.
 * Call buildCommand to emit a WASI command without instantiating the program.
 * Checks and position queries return the same replies as a resident checker with workspace-relative paths.
 * A snapshot keeps the same operations with its source files fixed at creation.
 * @param {WebAssembly.Module} module Built from compiler/adapter.dx.
 * @param {Record<string, string>} [standardLibrary] Library sources keyed by std/...dx paths.
 * @param {{evaluateScalar?: Function}} [options] Optional synchronous host for isolated build-time values.
 * @returns A compiler that returns {bytes} on success or {error} for a source diagnostic.
 */
export function createCompiler(module, standardLibrary, {evaluateScalar} = {}) {
  return instantiate(module, standardLibrary, undefined, evaluateScalar)
}

function instantiate(module, standardLibrary, prepared, evaluateScalar) {
  const host = new WebAssembly.Instance(module).exports

  if (!host.memory || !host.offsets) throw new TypeError('Rebuild compiler/adapter.dx with --module for the in-memory transfer page')
  const page = new Uint8Array(host.memory.buffer)
  const view = new DataView(page.buffer)

  function inputBuffer(items) {
    const text = typeof items === 'string'
    const buffer = (text ? host.units : host.offsets)(items.length)
    const copy = text ? host['copy-units'] : host['copy-offsets']
    const capacity = page.length / (text ? 2 : 4)
    for (let offset = 0; offset < items.length; offset += capacity) {
      const count = Math.min(items.length - offset, capacity)
      if (text) {
        for (let i = 0; i < count; i++) view.setUint16(2 * i, items.charCodeAt(offset + i), true)
      } else {
        for (let i = 0; i < count; i++) view.setInt32(4 * i, items[offset + i], true)
      }
      copy(buffer, offset, count)
    }
    return buffer
  }

  function pack(s) {
    if (typeof s !== 'string') throw new TypeError('Expected a string')
    return host.pack(inputBuffer(s))
  }

  function unpack(text) {
    const length = host.length(text)
    // Limit the argument list and preserve individual UTF-16 units from foreign modules.
    const capacity = 8192
    const codes = new Array(Math.min(length, capacity))
    let result = ''
    for (let offset = 0; offset < length; offset += capacity) {
      const count = Math.min(length - offset, capacity)
      host['copy-text'](text, offset, count)
      codes.length = count
      for (let i = 0; i < count; i++) codes[i] = view.getUint16(2 * i, true)
      result += String.fromCharCode(...codes)
    }
    return result
  }

  function table(sources) {
    const files = host.files()
    for (const [path, source] of Object.entries(sources)) host.put(files, pack(path), pack(source))
    return files
  }

  const texts = prepared ?? Object.entries(standardLibrary ?? {}).map(([path, source]) => [pack(path), pack(source)])
  const library = host.files()
  for (const [path, source] of texts) host.put(library, path, source)
  const empty = host.files()
  function packNames(name) {
    const requested = Array.isArray(name) ? name : [name]
    const names = host.names(requested.length)
    requested.forEach((value, i) => host.name(names, i, pack(value)))
    return names
  }

  function output(result) {
    const error = unpack(host.message(result))
    if (error) return {error}
    return {bytes: copyBytes(host.bytes(result))}
  }

  function copyBytes(data) {
    const bytes = new Uint8Array(host.size(data))
    for (let offset = 0; offset < bytes.length; offset += page.length) {
      const count = Math.min(bytes.length - offset, page.length)
      host['copy-bytes'](data, offset, count)
      bytes.set(page.subarray(0, count), offset)
    }
    return bytes
  }

  function reply(result, field) {
    const diagnostic = unpack(host.diagnostic(result))
    if (diagnostic) return {ok: false, diagnostic}
    if (field === 'check') return {ok: true}
    const answer = unpack(host.answer(result))
    if (field === 'rename') return {ok: true, source: answer}
    if (field === 'matches' || field === 'references' || field === 'details') {
      return {ok: true, matches: Object.freeze(JSON.parse(answer).map(Object.freeze))}
    }
    if (field === 'types' || field === 'definitions') return {ok: true, [field]: Object.freeze(JSON.parse(answer))}
    return {ok: true, [field]: answer || null}
  }

  // Reject fractional and overflowing coordinates before Wasm can coerce them to valid positions.
  function coordinate(value, minimum = 1) {
    return Number.isInteger(value) && value >= minimum && value <= 0x7fffffff ? value : minimum - 1
  }

  function offsets(values) {
    if (!Array.isArray(values) || !values.length) throw new TypeError('Expected a nonempty array of offsets')
    return Array.from(values, n => coordinate(n, 0))
  }

  function inspect({input, enabled}, field, position) {
    if (field === 'rename') {
      const [target, second, third] = position
      const name = pack(position.at(-1))
      if (typeof target === 'string') return host['rename-selector'](input, enabled, pack(target), name)
      if (third === undefined) return host['rename-offset'](input, enabled, target, name)
      return host.rename(input, enabled, target, second, name)
    }
    if (field === 'check') return host.check(input)
    if (field === 'effects') return typeof position[0] === 'string'
      ? host['effect-selector'](input, pack(position[0]))
      : host.effects(input, packNames(position[0]))
    if (field === 'references') {
      if (typeof position[0] === 'string') return host['references-selector'](input, pack(position[0]))
      if (position.length === 1) return host['references-offset'](input, position[0])
      return host.references(input, position[0], position[1])
    }
    if (field === 'matches') return host['query-selector'](input, pack(position[0]), Number(position[1]))
    if (field === 'details' && typeof position[0] === 'string') return host['selector-details'](input, pack(position[0]))
    if (field === 'types' || field === 'definitions' || field === 'details') {
      const buffer = inputBuffer(position[0])
      if (field === 'details') return host['query-details'](input, buffer)
      return host['query-offsets'](input, buffer, Number(field === 'definitions'))
    }
    const definition = Number(field === 'definition')
    return position.length === 1 ? host['query-offset'](input, position[0], definition)
      : host.query(input, position[0], position[1], definition)
  }

  // Retain a single copy of the source text for repeated requests against a fixed graph.
  function snapshot(sources) {
    return fromFiles(table(sources))
  }

  function fromFiles(files) {
    const loader = standard => host.loader(files, standard ? library : empty)
    // Keep pending modules separate from ordinary diagnostics and from cached source queries.
    function build(standard, compile) {
      const workspace = loader(standard)
      if (!evaluateScalar || !host['begin-evaluation']) return output(compile(workspace))
      host['begin-evaluation'](workspace)
      for (;;) {
        const result = output(compile(workspace))
        if (!result.error) return result
        let header = unpack(host['evaluation-request'](workspace))
        if (!header) return result
        do {
          const request = JSON.parse(header)
          const bytes = copyBytes(host['evaluation-wasm'](workspace))
          let reply
          try {
            reply = evaluateScalar(request.kind, bytes, Object.freeze(request))
          } catch {
            reply = {error: 'compile-time evaluator failed'}
          }
          const success = typeof reply?.value === 'string' && reply.error === undefined
          const text = success ? reply.value : reply?.error
          const valid = typeof text === 'string' && text.length <= 1024 && text.isWellFormed()
          if (!host['supply-evaluation'](workspace, pack(request.id), Number(success && valid),
            pack(valid ? text : 'invalid compile-time result'))) return result
          header = unpack(host['evaluation-request'](workspace))
        } while (header)
      }
    }
    // The tables never change within this snapshot, but cursor positions are unbounded.
    let answers
    // Keep at most one full source preview while the user tries different names.
    let previewKey
    // Keep only the active graph since each entry may bring its own import tree.
    let active
    function query(field, path, standard, ...position) {
      if (typeof path !== 'string') throw new TypeError('Expected a string')
      if (field === 'matches' && typeof position[0] !== 'string') throw new TypeError('Expected a selector string')
      if (field === 'rename' && typeof position.at(-1) !== 'string') throw new TypeError('Expected a replacement name')
      const key = JSON.stringify([field, path, Boolean(standard), ...position])
      let answer = answers?.get(key)
      if (answer) {
        answers.delete(key)
      } else {
        const enabled = standard ? 1 : 0
        if (active?.path !== path || active.enabled !== enabled) {
          active = {path, enabled, input: host.open(pack(path), loader(standard), enabled)}
        }
        const result = inspect(active, field, position)
        answer = Object.freeze(reply(result, field))
        answers ??= new Map()
        if (field === 'rename') {
          answers.delete(previewKey)
          previewKey = key
        }
        if (answers.size === 64) answers.delete(answers.keys().next().value)
      }
      answers.set(key, answer)
      return answer
    }
    return {
      /** Applies sequential UTF-16 changes to an existing file and returns an independent snapshot. */
      withChanges(path, changes) {
        const key = pack(path)
        if (!Array.isArray(changes)) throw new TypeError('Expected an array of changes')
        const batch = host.changes()
        for (const {range, text} of changes) {
          if (typeof text !== 'string' || !text.isWellFormed()) throw new TypeError('Expected well-formed text')
          if (range === undefined) host.replace(batch, pack(text))
          else host.change(batch, coordinate(range.start.line, 0), coordinate(range.start.character, 0),
            coordinate(range.end.line, 0), coordinate(range.end.character, 0), pack(text))
        }
        const result = host['apply-changes'](files, key, batch)
        const error = unpack(host.diagnostic(result))
        if (error) throw new RangeError(error)
        const copy = host['copy-files'](files)
        host.put(copy, key, host.answer(result))
        return fromFiles(copy)
      },
      check(path, standard = standardLibrary !== undefined) {
        return query('check', path, standard)
      },
      /** Reports host dependencies for a function or a nonempty array of function names. */
      effects(path, names, standard = standardLibrary !== undefined) {
        const list = Array.isArray(names) ? Array.from(names) : [names]
        if (!list.length || list.some(name => typeof name !== 'string')) throw new TypeError('Expected one or more function names')
        return query('effects', path, standard, list)
      },
      /** Reports the selected functions in source order, including an empty selection. */
      selectEffects(path, selector, standard = standardLibrary !== undefined) {
        if (typeof selector !== 'string') throw new TypeError('Expected a selector string')
        return query('effects', path, standard, selector)
      },
      typeAt(path, line, column, standard = standardLibrary !== undefined) {
        return query('type', path, standard, coordinate(line), coordinate(column))
      },
      definitionAt(path, line, column, standard = standardLibrary !== undefined) {
        return query('definition', path, standard, coordinate(line), coordinate(column))
      },
      typeAtOffset(path, offset, standard = standardLibrary !== undefined) {
        return query('type', path, standard, coordinate(offset, 0))
      },
      definitionAtOffset(path, offset, standard = standardLibrary !== undefined) {
        return query('definition', path, standard, coordinate(offset, 0))
      },
      typesAtOffsets(path, values, standard = standardLibrary !== undefined) {
        return query('types', path, standard, offsets(values))
      },
      definitionsAtOffsets(path, values, standard = standardLibrary !== undefined) {
        return query('definitions', path, standard, offsets(values))
      },
      /** Returns paired answers for a nonempty list of UTF-16 offsets in request order. */
      detailsAtOffsets(path, values, standard = standardLibrary !== undefined) {
        return query('details', path, standard, offsets(values))
      },
      /** Resolves types and definitions for selected atoms in this snapshot. */
      selectDetails(path, selector, standard = standardLibrary !== undefined) {
        if (typeof selector !== 'string') throw new TypeError('Expected a selector string')
        return query('details', path, standard, selector)
      },
      selectTypes(path, selector, standard = standardLibrary !== undefined) {
        return query('matches', path, standard, selector, false)
      },
      selectDefinitions(path, selector, standard = standardLibrary !== undefined) {
        return query('matches', path, standard, selector, true)
      },
      referencesAt(path, line, column, standard = standardLibrary !== undefined) {
        return query('references', path, standard, coordinate(line), coordinate(column))
      },
      referencesAtOffset(path, offset, standard = standardLibrary !== undefined) {
        return query('references', path, standard, coordinate(offset, 0))
      },
      selectReferences(path, selector, standard = standardLibrary !== undefined) {
        if (typeof selector !== 'string') throw new TypeError('Expected a selector string')
        return query('references', path, standard, selector)
      },
      renameAt(path, line, column, name, standard = standardLibrary !== undefined) {
        return query('rename', path, standard, coordinate(line), coordinate(column), name)
      },
      renameAtOffset(path, offset, name, standard = standardLibrary !== undefined) {
        return query('rename', path, standard, coordinate(offset, 0), name)
      },
      renameSelected(path, selector, name, standard = standardLibrary !== undefined) {
        if (typeof selector !== 'string') throw new TypeError('Expected a selector string')
        return query('rename', path, standard, selector, name)
      },
      compile(path, names, standard = standardLibrary !== undefined) {
        return build(standard, workspace => names === undefined
          ? host['compile-module'](pack(path), workspace, Number(standard))
          : host['compile-selected'](pack(path), workspace, packNames(names), Number(standard)))
      },
      buildCommand(path, standard = standardLibrary !== undefined) {
        return build(standard, workspace => host['build-command'](pack(path), workspace, Number(standard)))
      },
    }
  }

  return {
    pack,
    unpack,
    snapshot,
    /** Instantiates another trusted dX adapter sharing only sealed standard library texts. */
    withAdapter(module) {
      return instantiate(module, standardLibrary, texts, evaluateScalar)
    },
    check(sources, path, standard) {
      return snapshot(sources).check(path, standard)
    },
    /** Reports host dependencies for named functions in a fresh snapshot. */
    effects(sources, path, names, standard) {
      return snapshot(sources).effects(path, names, standard)
    },
    /** Reports host dependencies for functions selected in a fresh snapshot. */
    selectEffects(sources, path, selector, standard) {
      return snapshot(sources).selectEffects(path, selector, standard)
    },
    typeAt(sources, path, line, column, standard) {
      return snapshot(sources).typeAt(path, line, column, standard)
    },
    definitionAt(sources, path, line, column, standard) {
      return snapshot(sources).definitionAt(path, line, column, standard)
    },
    typeAtOffset(sources, path, offset, standard) {
      return snapshot(sources).typeAtOffset(path, offset, standard)
    },
    definitionAtOffset(sources, path, offset, standard) {
      return snapshot(sources).definitionAtOffset(path, offset, standard)
    },
    typesAtOffsets(sources, path, values, standard) {
      return snapshot(sources).typesAtOffsets(path, values, standard)
    },
    definitionsAtOffsets(sources, path, values, standard) {
      return snapshot(sources).definitionsAtOffsets(path, values, standard)
    },
    /** Checks the supplied sources for types and definitions at the requested offsets. */
    detailsAtOffsets(sources, path, values, standard) {
      return snapshot(sources).detailsAtOffsets(path, values, standard)
    },
    /** Checks the supplied sources for types and definitions at selected atoms. */
    selectDetails(sources, path, selector, standard) {
      return snapshot(sources).selectDetails(path, selector, standard)
    },
    selectTypes(sources, path, selector, standard) {
      return snapshot(sources).selectTypes(path, selector, standard)
    },
    selectDefinitions(sources, path, selector, standard) {
      return snapshot(sources).selectDefinitions(path, selector, standard)
    },
    referencesAt(sources, path, line, column, standard) {
      return snapshot(sources).referencesAt(path, line, column, standard)
    },
    referencesAtOffset(sources, path, offset, standard) {
      return snapshot(sources).referencesAtOffset(path, offset, standard)
    },
    selectReferences(sources, path, selector, standard) {
      return snapshot(sources).selectReferences(path, selector, standard)
    },
    renameAt(sources, path, line, column, name, standard) {
      return snapshot(sources).renameAt(path, line, column, name, standard)
    },
    renameAtOffset(sources, path, offset, name, standard) {
      return snapshot(sources).renameAtOffset(path, offset, name, standard)
    },
    renameSelected(sources, path, selector, name, standard) {
      return snapshot(sources).renameSelected(path, selector, name, standard)
    },
    compile(sources, path, names, standard) {
      return snapshot(sources).compile(path, names, standard)
    },
    buildCommand(sources, path, standard) {
      return snapshot(sources).buildCommand(path, standard)
    },
  }
}
