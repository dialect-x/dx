import type {
  AnnotatedTextEdit, CallHierarchyIncomingCall, CallHierarchyItem, CallHierarchyOutgoingCall, CompletionItem, DidChangeTextDocumentParams,
  Diagnostic, InlayHint, Position, PublishDiagnosticsParams, Range, SignatureHelp, TextDocumentEdit, TextDocumentItem, TextEdit
} from 'vscode-languageserver'
import {TextDocument} from 'vscode-languageserver-textdocument'
import {exchange, type Ref} from './bridge'
import type {Edge, Problem, SymbolInfo} from './protocol'

interface Protocol {
  open(uri: Ref, language: Ref, version: number, content: Ref): Ref
  'edit-texts'(count: number): Ref
  'set-edit-text'(texts: Ref, index: number, value: Ref): void
  change(file: Ref, message: Ref, texts: Ref): Ref
  failure(reply: Ref): Ref
  updated(reply: Ref): Ref
  content(file: Ref): Ref
  offset(file: Ref, line: number, character: number): number
  replacements(file: Ref, spans: Ref, name: Ref, opened: boolean, annotation: Ref): Ref
  sources(): Ref
  put(sources: Ref, file: Ref, content: Ref): void
  calls(sources: Ref, report: Ref): Ref
  hierarchy(sites: Ref, incoming: boolean): Ref
  'signature-help'(input: Ref, offsets: boolean): Ref
  'import-completions'(file: Ref, cursor: number, start: number, end: number, input: Ref): Ref
  'argument-hints'(file: Ref, input: Ref): Ref
  'argument-labels'(input: Ref): Ref
  'local-lint'(file: Ref, report: Ref): Ref
  'flow-lint'(file: Ref, entry: Ref, sources: Ref, report: Ref, unused: boolean, related: boolean): Ref
  warnings(checked: Ref): Ref
  'discard-edits'(checked: Ref): Ref
  reports(input: Ref, removed: Ref): Ref
}

/** Limits replacement results to literal text even when the language client supports snippets. */
interface Replacements extends TextDocumentEdit {
  edits: (TextEdit | AnnotatedTextEdit)[]
}

/** Carries an editor snapshot and the matching index used by the protocol adapter. */
export interface Buffer extends TextDocument {
  snapshot: Ref
}

/** Describes a resolved call from the perspective of the current hierarchy request. */
export interface Site {
  item: CallHierarchyItem
  range: Range
}

/** Identifies a diagnostic and the entry that reported it. */
export interface Finding {
  entry: string
  uri: string
  diagnostic: Diagnostic
}

/** Holds entry diagnostics and a possible annotation warning in an imported source. */
export interface Report {
  error?: Problem
  warnings: Diagnostic[]
  warningUnits?: number
  annotation?: {path: string, diagnostic: Diagnostic & {message: string}}
}

function localPath(file: string) {
  return file.startsWith('std/') ? './' + file : file
}

/** Adapts language-neutral versioned documents and call groups to the compiler's checked reports. */
export function protocol(bytes: Uint8Array<ArrayBuffer>, standard: Map<string, string>) {
  const {api, pack, text, answer} = exchange<Protocol>(bytes)
  const packed = new Map<string, Ref>()
  function buffer(uri: string, language: string, version: number, source: string, snapshot: Ref): Buffer {
    return Object.assign(TextDocument.create(uri, language, version, source), {snapshot})
  }

  function open({uri, languageId, version, text}: TextDocumentItem) {
    return buffer(uri, languageId, version, text, api.open(pack(uri), pack(languageId), version, pack(text)))
  }

  // Validate coordinates before the Wasm boundary can truncate a fraction or wrap an integer.
  function valid({line, character}: Position) {
    return Number.isInteger(line) && line >= 0 && line <= 0x7fffffff &&
      Number.isInteger(character) && character >= 0 && character <= 0x7fffffff
  }

  // LSP reads a character past the end of its line as the line length.
  // Read a line past the end of the document as its end, as the reference document library does.
  function nearest(file: TextDocument, position: Position) {
    return file.positionAt(file.offsetAt(position))
  }

  // Each range refers to the text after the preceding edits.
  function limited(before: Buffer, {contentChanges, textDocument}: DidChangeTextDocumentParams): DidChangeTextDocumentParams {
    const current = TextDocument.create(before.uri, before.languageId, before.version, before.getText())
    return {textDocument, contentChanges: contentChanges.map((edit, index) => {
      let next = edit
      if ('range' in edit) {
        const {start, end} = edit.range
        // Reject a reversed range before both endpoints can collapse to an insertion.
        if (!valid(start) || !valid(end) || start.line > end.line ||
            (start.line === end.line && start.character > end.character)) {
          throw new Error('invalid LSP edit at index ' + index)
        }
        next = {...edit, range: {start: nearest(current, start), end: nearest(current, end)}}
      }
      TextDocument.update(current, [next], textDocument.version)
      return next
    })}
  }

  function send(before: Buffer, event: DidChangeTextDocumentParams) {
    const {contentChanges} = event
    // Send raw UTF-16 separately so the JSON reader only sees the ranges and version.
    const texts = api['edit-texts'](contentChanges.length)
    const ranges = contentChanges.map((edit, i) => {
      api['set-edit-text'](texts, i, pack(edit.text))
      return {...edit, text: ''}
    })
    return api.change(before.snapshot, pack(JSON.stringify({...event, contentChanges: ranges})), texts)
  }

  function change(before: Buffer, event: DidChangeTextDocumentParams) {
    const {uri, languageId} = before
    const {version} = event.textDocument
    let reply = send(before, event)
    let error = text(api.failure(reply))
    // Retry an edit on a temporary document only for a new version of this buffer.
    if (error && version > before.version && event.textDocument.uri === uri) {
      reply = send(before, limited(before, event))
      error = text(api.failure(reply))
    }
    if (error) throw new Error(error)
    const next = api.updated(reply)
    return buffer(uri, languageId, version, text(api.content(next)), next)
  }

  function offset(file: Buffer, position: Position) {
    if (!valid(position)) throw new Error('Invalid dX editor position')
    let at = api.offset(file.snapshot, position.line, position.character)
    if (at < 0) {
      const {line, character} = nearest(file, position)
      at = api.offset(file.snapshot, line, character)
    }
    if (at < 0) throw new Error('Invalid dX editor position')
    return at
  }

  function replacements(file: Buffer, spans: [number, number][], name: string, opened: boolean, annotation = ''): Replacements {
    return JSON.parse(answer(api.replacements(file.snapshot, pack(JSON.stringify(spans)), pack(name), opened, pack(annotation))))
  }

  function inputs(files: Map<string, string>, report: string) {
    const sources = api.sources()
    for (const [file, source] of files) api.put(sources, pack(localPath(file)), pack(source))
    for (const [file, source] of standard) {
      if (!report.includes(JSON.stringify(file))) continue
      if (!packed.has(file)) packed.set(file, pack(source))
      api.put(sources, pack(file), packed.get(file)!)
    }
    return sources
  }

  function calls(files: Map<string, string>, report: string): Edge[] {
    return JSON.parse(answer(api.calls(inputs(files, report), pack(report))))
  }

  function incoming(sites: Site[]): CallHierarchyIncomingCall[] {
    return JSON.parse(answer(api.hierarchy(pack(JSON.stringify(sites)), true)))
  }

  function outgoing(sites: Site[]): CallHierarchyOutgoingCall[] {
    return JSON.parse(answer(api.hierarchy(pack(JSON.stringify(sites)), false)))
  }

  function signature(report: string, offsets: boolean): SignatureHelp | null {
    return report ? JSON.parse(answer(api['signature-help'](pack(report), offsets))) : null
  }

  function importCompletions(file: Buffer, cursor: number, start: number, end: number,
      provider: {target: string, at: number, text: string, functions: SymbolInfo[]}): CompletionItem[] {
    const input = pack(JSON.stringify(provider))
    return JSON.parse(answer(api['import-completions'](file.snapshot, cursor, start, end, input)))
  }

  function argumentHints(file: Buffer, hints: {start: number, label: string, insert: string}[]): InlayHint[] {
    return hints.length ? JSON.parse(answer(api['argument-hints'](file.snapshot, pack(JSON.stringify(hints))))) : []
  }

  function argumentLabels(report: string): {label: string, detail: string, documentation?: string}[] {
    return report ? JSON.parse(answer(api['argument-labels'](pack(report)))) : []
  }

  function lint(file: Buffer, entry: string, files: Map<string, string>, report: string,
    unused: boolean, flow: boolean, resolve?: (path: string) => string) {
    const checked = flow
      ? api['flow-lint'](file.snapshot, pack(localPath(entry)), inputs(files, report), pack(report), unused, !!resolve)
      : api['local-lint'](file.snapshot, pack(report))
    // Charge the index for messages, annotation locations and trace links without serializing them again.
    const encoded = answer(api.warnings(checked))
    const findings: Report = JSON.parse(encoded)
    findings.warningUnits = encoded.length
    // Resolve imported compiler paths once before caching the report for Quick Fixes.
    if (resolve) {
      for (const warning of findings.warnings) {
        for (const {location} of warning.relatedInformation ?? []) {
          if (location.uri === file.uri) continue
          const uri = resolve(location.uri)
          findings.warningUnits += uri.length - location.uri.length
          location.uri = uri
        }
      }
    }
    return {findings, discards: (): TextEdit[] => JSON.parse(answer(api['discard-edits'](checked)))}
  }

  function reports(findings: Finding[], removed?: string[]): PublishDiagnosticsParams[] {
    if (!findings.length || removed?.length === 0) return []
    return JSON.parse(answer(api.reports(pack(JSON.stringify(findings)), pack(removed ? JSON.stringify(removed) : ''))))
  }
  return {open, change, offset, replacements, calls, incoming, outgoing, signature, importCompletions, argumentLabels, argumentHints, lint, reports}
}
