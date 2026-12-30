import {
  CodeActionKind, CompletionItemKind, DiagnosticSeverity, ErrorCodes, LSPErrorCodes, MarkupKind, ResponseError,
  SymbolKind, TextDocumentSyncKind, type CancellationToken, type Connection, type Diagnostic,
  type InitializeResult, type Position
} from 'vscode-languageserver'
import {URI} from 'vscode-uri'
import type {Buffer} from './document'
import {language} from './engine'
import {compiler} from './kit'
import {hierarchy, location, prepareCalls, range, references, word} from './navigation'
import {Project} from './project'
import type {Assets, Files, Installed, Problem, ReleaseInput, SymbolInfo} from './protocol'

function kind(tag: string) {
  switch (tag) {
    case 'fn': case 'import/fn': return SymbolKind.Function
    case 'struct': case 'struct/opaque': return SymbolKind.Struct
    case 'enum': case 'enum/opaque': return SymbolKind.Enum
    case 'type/alias': return SymbolKind.TypeParameter
    case 'trait': return SymbolKind.Interface
    case 'namespace': return SymbolKind.Namespace
    case 'library': case 'import': return SymbolKind.Module
    case 'test': return SymbolKind.Event
    default: return SymbolKind.Variable
  }
}

function completion(symbol: SymbolInfo) {
  switch (kind(symbol.kind)) {
    case SymbolKind.Function: return CompletionItemKind.Function
    case SymbolKind.Module: return CompletionItemKind.Module
    case SymbolKind.Variable: return CompletionItemKind.Variable
    default: return CompletionItemKind.Class
  }
}

function whole(file: Buffer) {
  return range(file, 0, file.getText().length)
}

function problem(project: Project, file: Buffer, error: Problem): Diagnostic {
  const related = error.target && location(project, file, error.target)
  const imported = related && related.uri !== file.uri
  const at = imported ? 0 : error.target?.offset ?? 0
  const token = word(file, at)
  const result: Diagnostic = {
    source: 'dX', severity: DiagnosticSeverity.Error, message: error.message,
    range: range(file, token.start, Math.max(token.end, Math.min(file.getText().length, at + 1)))
  }
  if (imported) {
    result.message = error.target!.path + ': ' + error.message
    result.relatedInformation = [{location: related, message: error.message}]
  }
  return result
}

function modified() {
  return new ResponseError(LSPErrorCodes.ContentModified, 'The dX source changed during the request')
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/** Serves LSP requests over a worker transport or a standalone stdio connection. */
export function serve(connection: Connection, local?: {assets: Installed, files: Files, root: URI}) {
  let project: Project
  let kit: Assets['kit']
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const cancel = (uri: string) => {
    clearTimeout(timers.get(uri))
    timers.delete(uri)
  }

  connection.onInitialize((params): InitializeResult => {
    const assets: Assets | Installed = local?.assets ?? params.initializationOptions?.assets
    if ('kit' in assets) kit = assets.kit
    const files: Files = local?.files ?? {
      list: root => connection.sendRequest('dx/list', {root}),
      read: (root, path) => connection.sendRequest('dx/read', {root, path})
    }
    project = new Project(language(assets), files, !!local || params.initializationOptions?.trusted === true, local?.root)
    const roots = params.workspaceFolders?.map(folder => folder.uri) ?? (params.rootUri ? [params.rootUri] : [])
    for (const uri of roots) project.roots.set(uri, URI.parse(uri))
    return {
      serverInfo: {name: 'dX'},
      capabilities: {
        positionEncoding: 'utf-16', textDocumentSync: {openClose: true, change: TextDocumentSyncKind.Incremental},
        hoverProvider: true, definitionProvider: true, referencesProvider: true, callHierarchyProvider: true,
        documentSymbolProvider: true, workspaceSymbolProvider: true,
        documentFormattingProvider: true, renameProvider: {prepareProvider: true},
        completionProvider: {triggerCharacters: ['/']}, codeActionProvider: {codeActionKinds: [CodeActionKind.QuickFix]},
        workspace: {workspaceFolders: {supported: true, changeNotifications: true}}
      }
    }
  })

  const publish = (file: Buffer, diagnostics: Diagnostic[]) =>
    connection.sendDiagnostics({uri: file.uri, version: file.version, diagnostics})

  function schedule(files: Buffer[]) {
    for (const file of files) {
      const {uri} = file
      cancel(uri)
      if (project.standardPath(uri)) continue
      const revision = project.version(uri)
      timers.set(uri, setTimeout(async () => {
        timers.delete(uri)
        let error: Problem | undefined
        try {
          error = (await project.prepare(file)).problem()
        } catch (reason) {
          error = {message: message(reason)}
        }
        if (project.open.get(uri) === file && project.version(uri) === revision) {
          await publish(file, error ? [problem(project, file, error)] : [])
        }
      }, 160))
    }
  }

  connection.onDidOpenTextDocument(({textDocument}) => {
    const file = project.buffer(textDocument)
    project.open.set(file.uri, file)
    schedule(project.invalidate(file.uri))
  })
  connection.onDidChangeTextDocument(event => {
    const uri = event.textDocument.uri
    const before = project.open.get(uri)
    if (!before) return
    try {
      const file = project.engine.documents.change(before, event)
      project.open.set(uri, file)
      schedule(project.invalidate(uri))
    } catch (error) {
      connection.console.warn('dX ignored an invalid document change. ' + message(error))
    }
  })
  connection.onDidCloseTextDocument(({textDocument}) => {
    cancel(textDocument.uri)
    schedule(project.close(textDocument.uri))
    void connection.sendDiagnostics({uri: textDocument.uri, diagnostics: []})
  })
  connection.onDidChangeWatchedFiles(({changes}) => {
    for (const change of changes) schedule(project.invalidate(change.uri))
  })
  connection.onNotification('workspace/didChangeWorkspaceFolders', ({event}) => {
    for (const folder of event.removed) project.roots.delete(folder.uri)
    for (const folder of event.added) project.roots.set(folder.uri, URI.parse(folder.uri))
    schedule(project.invalidate())
  })
  connection.onNotification('dx/trust', () => {
    project.trusted = true
    schedule(project.invalidate())
  })
  connection.onShutdown(() => { for (const uri of timers.keys()) cancel(uri) })

  async function revision<T>(uri: string, token: CancellationToken, run: (file: Buffer) => T | Promise<T>): Promise<T> {
    const file = project.open.get(uri)
    if (!file) throw new ResponseError(ErrorCodes.InvalidParams, 'Open a dX document first')
    const stamp = project.version(uri)
    const reply = await run(file)
    if (token.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled')
    if (stamp !== project.version(uri) || file !== project.open.get(uri)) throw modified()
    return reply
  }

  function cursor(file: Buffer, position: Position) {
    return word(file, project.engine.documents.offset(file, position)).start
  }

  connection.onWorkspaceSymbol(async ({query}, token) => {
    const symbols = []
    for await (const symbol of project.symbols(query, token)) {
      symbols.push({...symbol, kind: kind(symbol.kind)})
    }
    return symbols
  })
  connection.onDocumentSymbol(({textDocument}, token) => revision(textDocument.uri, token, file =>
    project.engine.symbols(file.getText()).map(s => ({
      name: s.name, detail: s.kind, kind: kind(s.kind), range: range(file, s.start, s.end),
      selectionRange: range(file, s.at, s.to)
    }))))

  connection.onHover(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const at = cursor(file, position)
    try {
      const info = (await project.prepare(file)).details(at)
      if (!info.type && !info.symbol) return null
      const parts = [info.symbol && '(' + info.symbol.signature + ')', info.type, info.symbol?.docs]
      return {contents: {kind: MarkupKind.PlainText, value: parts.filter(Boolean).join('\n\n')},
        range: range(file, at, word(file, at).end)}
    } catch {
      return null
    }
  }))
  connection.onDefinition(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    try {
      const {target, symbol} = (await project.prepare(file)).details(cursor(file, position))
      return target ? location(project, file, target, symbol) : null
    } catch {
      return null
    }
  }))
  connection.onReferences(({textDocument, position, context}, token) => revision(textDocument.uri, token, file =>
    references(project, file, cursor(file, position), context.includeDeclaration, token)))
  connection.languages.callHierarchy.onPrepare(({textDocument, position}, token) =>
    revision(textDocument.uri, token, async file => {
      const current = await project.prepare(file)
      return prepareCalls(project, file, current.details(cursor(file, position)))
    }))
  connection.languages.callHierarchy.onIncomingCalls(({item}, token) => hierarchy(project, item, true, token))
  connection.languages.callHierarchy.onOutgoingCalls(({item}, token) => hierarchy(project, item, false, token))

  connection.onPrepareRename(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const at = cursor(file, position)
    return (await project.prepare(file)).local(at) ? range(file, at, word(file, at).end) : null
  }))
  connection.onRenameRequest(({textDocument, position, newName}, token) => revision(textDocument.uri, token, async file => {
    try {
      const result = (await project.prepare(file)).rename(cursor(file, position), newName)
      return {changes: {[file.uri]: result.spans.map(([start, end]) =>
        ({range: range(file, start, end), newText: result.replacement}))}}
    } catch (error) {
      return new ResponseError(ErrorCodes.InvalidParams, message(error))
    }
  }))
  connection.onCompletion(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const at = project.engine.documents.offset(file, position)
    const source = file.getText()
    const {start, end} = word(file, at)
    const prefix = source.slice(start, at)
    const slash = prefix.indexOf('/')
    const alias = slash < 0 ? '' : prefix.slice(0, slash)
    const replace = range(file, start + slash + 1, end)
    const fixed = alias && project.engine.repair(source)
    const symbols = alias ?
      (await project.prepare(file, fixed === source ? undefined : fixed)).members(alias) : project.engine.symbols(source)
    return symbols.filter(s => s.kind !== 'test' && s.kind !== 'library').map(s => ({
      label: s.name, kind: completion(s), detail: '(' + s.signature + ')', documentation: s.docs,
      textEdit: {range: replace, newText: s.name}
    }))
  }))
  connection.onDocumentFormatting(({textDocument}, token) => revision(textDocument.uri, token, file => {
    try {
      const result = project.engine.format('input.dx', file.getText())
      return result === file.getText() ? [] : [{range: whole(file), newText: result}]
    } catch {
      return []
    }
  }))
  connection.onCodeAction(({textDocument, context}, token) => revision(textDocument.uri, token, file => {
    const diagnostics = context.diagnostics.filter(d => d.source === 'dX')
    if (!diagnostics.length) return []
    const fixed = project.engine.repair(file.getText())
    if (fixed === file.getText()) return []
    return [{title: 'Insert missing dX delimiters', kind: CodeActionKind.QuickFix, diagnostics,
      edit: {changes: {[file.uri]: [{range: whole(file), newText: fixed}]}}}]
  }))

  connection.onRequest('dx/testList', (request: {uri: string, version: number}, token) =>
    revision(request.uri, token, file => {
      if (file.version !== request.version) throw modified()
      return project.engine.tests(file.getText())
    }))
  connection.onRequest('dx/standard', ({path}) => project.engine.standard.get(path) ?? '')
  if (!local) {
    function requireTrust() {
      if (!project.trusted) throw new Error('Trust this workspace before using the dX release compiler')
    }
    connection.onRequest('dx/verify', async ({archive, version}: ReleaseInput) => {
      requireTrust()
      const run = await compiler(kit, archive, version)
      run('main.dx', new Map([['main.dx', '(fn main [] unit/T ())']]), 'build')
      return true
    })
    connection.onRequest('dx/testModule', (request: ReleaseInput & {uri: string, documentVersion: number}, token) =>
      revision(request.uri, token, async file => {
        requireTrust()
        if (file.version !== request.documentVersion) throw modified()
        const current = await project.prepare(file)
        const run = await compiler(kit, request.archive, request.version)
        return run(current.input.entry, current.files, 'tests')
      }))
    connection.onRequest('dx/build', (request: ReleaseInput & {uri: string, asModule: boolean}, token) =>
      revision(request.uri, token, async file => {
        requireTrust()
        const current = await project.prepare(file)
        const run = await compiler(kit, request.archive, request.version)
        return run(current.input.entry, current.files, request.asModule ? 'module' : 'build')
      }))
  }
  connection.listen()
}
