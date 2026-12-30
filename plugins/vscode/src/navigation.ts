import type {TextDocument} from 'vscode-languageserver-textdocument'
import {URI, Utils} from 'vscode-uri'
import {SymbolKind, type CallHierarchyItem, type CallHierarchyIncomingCall, type CallHierarchyOutgoingCall,
  type CancellationToken, type Location,
  type Position, type Range} from 'vscode-languageserver'
import type {Buffer, Site} from './document'
import type {Project} from './project'
import type {Details, SymbolInfo, Target} from './protocol'

/** Converts a compiler span to a half-open UTF-16 range. */
export function range(document: TextDocument, start: number, end: number): Range {
  return {start: document.positionAt(start), end: document.positionAt(end)}
}

/** Describes the complete identifier around an LSP cursor, including namespace slashes. */
export function word(document: TextDocument, at: number) {
  const text = document.getText()
  const delimiter = /[\s,()[\]{}";]/
  let start = at
  let end = at
  while (start && !delimiter.test(text[start - 1])) start--
  while (end < text.length && !delimiter.test(text[end])) end++
  return {start, end}
}

/** Constructs an LSP location, including the name span for a top-level definition. */
export function location(project: Project, file: Buffer, target: Target, symbol?: SymbolInfo): Location {
  const start = {line: target.line, character: target.character}
  const uri = project.target(file, target.path)
  const end = symbol ? {...start, character: start.character + symbol.name.length} :
    uri === file.uri ? file.positionAt(word(file, target.offset).end) : start
  return {uri, range: {start, end}}
}

/** Searches every checked file for references to one resolved definition. */
export async function references(project: Project, file: Buffer, at: number, include: boolean, token: CancellationToken) {
  const check = project.checkpoint(token)
  const current = await project.prepare(file)
  check()
  const {symbol, target, definition} = current.details(at)
  if (!target) return []
  const declaration = location(project, file, target, symbol)
  const results: Location[] = []
  const add = (source: Buffer, hits: {start: number, end: number}[]) => {
    for (const hit of hits) {
      if (source.uri === declaration.uri && hit.start === target.offset) continue
      results.push({uri: source.uri, range: range(source, hit.start, hit.end)})
    }
  }
  if (include) results.push(declaration)
  if (!symbol || !definition) {
    add(file, current.references(at))
  } else {
    // A virtual standard file is checked as a loose entry and imported by its full standard path.
    const owner = declaration.uri
    const standard = owner.startsWith('dx-std:') ? URI.parse(owner) : undefined
    const suffix = definition.slice(target.path.length)
    const local = standard ? Utils.basename(standard) + suffix : definition
    const imported = standard ? standard.path.slice(1) + suffix : definition
    for await (const candidate of project.candidates(file, symbol.name, token, owner, callable(symbol))) {
      try {
        const key = candidate.uri === owner ? local : imported
        add(candidate, await project.occurrences(candidate, symbol.name, key, check))
      } catch {
        check()
        // Broken or incomplete candidates have no checked references.
      }
    }
  }
  return results
}

function item(doc: TextDocument, symbol: SymbolInfo): CallHierarchyItem {
  return {
    uri: doc.uri, name: symbol.name, detail: symbol.signature, kind: SymbolKind.Function,
    range: range(doc, symbol.start, symbol.end), selectionRange: range(doc, symbol.at, symbol.to)
  }
}

function callable(symbol: SymbolInfo) {
  return symbol.kind === 'fn' || symbol.kind === 'import/fn' || symbol.kind === 'test'
}

/** Resolves a function under the cursor to its defining document. */
export async function prepareCalls(project: Project, file: Buffer, details: Details) {
  if (!details.target || !details.symbol || !callable(details.symbol)) return []
  const owner = await project.file(project.target(file, details.target.path))
  return owner ? [item(owner, details.symbol)] : []
}

function same(a: Position, b: Position) {
  return a.line === b.line && a.character === b.character
}

/** Groups verified source calls, including calls through immutable aliases, in encounter order. */
export function hierarchy(project: Project, selected: CallHierarchyItem, incoming: true,
    token: CancellationToken): Promise<CallHierarchyIncomingCall[]>
/** Returns the call sites grouped by their destination declaration. */
export function hierarchy(project: Project, selected: CallHierarchyItem, incoming: false,
    token: CancellationToken): Promise<CallHierarchyOutgoingCall[]>
export async function hierarchy(project: Project, selected: CallHierarchyItem, incoming: boolean,
    token: CancellationToken) {
  const check = project.checkpoint(token)
  const owner = await project.file(selected.uri)
  check()
  if (!owner) return []
  const target = project.engine.symbols(owner.getText()).find(symbol => symbol.name === selected.name &&
    same(owner.positionAt(symbol.at), selected.selectionRange.start) && callable(symbol))
  if (!target) return []
  const sites: Site[] = []
  if (incoming) {
    for await (const candidate of project.candidates(owner, target.name, token, owner.uri)) {
      let calls
      try {
        calls = await project.calls(candidate, check)
      } catch {
        check()
        continue
      }
      const symbols = project.engine.symbols(candidate.getText()).filter(callable)
      for (const call of calls) {
        if (call.at !== target.at || project.target(candidate, call.path) !== owner.uri) continue
        const caller = symbols.find(symbol => symbol.start <= call.start && call.end <= symbol.end)
        if (caller) sites.push({item: item(candidate, caller), range: range(candidate, call.start, call.end)})
      }
    }
    return project.engine.documents.incoming(sites)
  }
  const calls = await project.calls(owner, check)
  const targets = new Map<string, {document: TextDocument, symbols: SymbolInfo[]}>()
  for (const call of calls) {
    if (call.start < target.start || call.end > target.end) continue
    const uri = project.target(owner, call.path)
    let source = targets.get(uri)
    if (!source) {
      const document = await project.file(uri)
      check()
      if (!document) continue
      source = {document, symbols: project.engine.symbols(document.getText())}
      targets.set(uri, source)
    }
    const callee = source.symbols.find(symbol => symbol.at === call.at && callable(symbol))
    if (callee) sites.push({item: item(source.document, callee), range: range(owner, call.start, call.end)})
  }
  return project.engine.documents.outgoing(sites)
}
