import {
  CodeActionKind, CodeActionTriggerKind, CompletionItemKind, DiagnosticSeverity, ErrorCodes, FileChangeType, LSPErrorCodes, MarkupKind, ResponseError,
  SymbolKind, TextDocumentSyncKind, WorkDoneProgressReporter, type CancellationToken, type CodeAction, type Connection,
  type Diagnostic, type InitializeResult, type Position, type Range, type TextEdit, type WorkspaceEdit
} from 'vscode-languageserver'
import {TextDocument} from 'vscode-languageserver-textdocument'
import {URI} from 'vscode-uri'
import type {Buffer} from './document'
import {InputLimitError, language, type Prepared} from './engine'
import {compiler} from './kit'
import {hierarchy, location, prepareCalls, range, references, word} from './navigation'
import {Project} from './project'
import {live, problem, WorkspaceChecks} from './diagnostic'
import {expressionLimit, type Assets, type Files, type Installed, type ReleaseInput, type SymbolInfo} from './protocol'

const fixAll = CodeActionKind.SourceFixAll + '.dx'
const labelArguments = CodeActionKind.RefactorRewrite + '.dx.argumentLabels'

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

function compare(left: Position, right: Position) {
  return left.line - right.line || left.character - right.character
}

function sameRange(left: Range, right: Range) {
  return compare(left.start, right.start) === 0 && compare(left.end, right.end) === 0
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
  let versionedEdits = false
  let annotations = false
  let labelOffsets = false
  let labelDetails = false
  let parameterNames: 'none' | 'literals' | 'all' = 'literals'
  let refreshSupport = false
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  const hinted = new Set<string>()

  // Refresh only when a setting or another buffer changes a previously requested view.
  function refreshHints() {
    if (!refreshSupport || !hinted.size) return
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => {
      void connection.languages.inlayHint.refresh().catch(reason => connection.console.warn(message(reason)))
    }, 160)
  }

  function configureHints(mode: unknown) {
    if (mode !== parameterNames && (mode === 'none' || mode === 'literals' || mode === 'all')) {
      parameterNames = mode
      refreshHints()
    }
  }

  const workspace = new WorkspaceChecks(connection)
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const cancel = (uri: string) => {
    clearTimeout(timers.get(uri))
    timers.delete(uri)
  }

  connection.onInitialize((params): InitializeResult => {
    const edits = params.capabilities.workspace?.workspaceEdit
    const signatures = params.capabilities.textDocument?.signatureHelp?.signatureInformation
    labelOffsets = signatures?.parameterInformation?.labelOffsetSupport === true
    labelDetails = params.capabilities.textDocument?.completion?.completionItem?.labelDetailsSupport === true
    versionedEdits = edits?.documentChanges === true
    annotations = !!edits?.changeAnnotationSupport && params.capabilities.textDocument?.rename?.honorsChangeAnnotations === true
    const assets: Assets | Installed = local?.assets ?? params.initializationOptions?.assets
    if ('kit' in assets) kit = assets.kit
    const files: Files = local?.files ?? {
      list: (root, directory, manifests) => connection.sendRequest('dx/list', {root, directory, manifests}),
      read: (root, path) => connection.sendRequest('dx/read', {root, path})
    }
    project = new Project(language(assets), files, !!local || params.initializationOptions?.trusted === true, local?.root)
    project.relatedInformation = params.capabilities.textDocument?.publishDiagnostics?.relatedInformation === true
    project.configure(params.initializationOptions?.lint)
    refreshSupport = params.capabilities.workspace?.inlayHint?.refreshSupport === true
    configureHints(params.initializationOptions?.inlayHints?.parameterNames)
    const roots = params.workspaceFolders?.map(folder => folder.uri) ?? (params.rootUri ? [params.rootUri] : [])
    for (const uri of roots) project.roots.set(uri, URI.parse(uri))
    return {
      serverInfo: {name: 'dX'},
      capabilities: {
        positionEncoding: 'utf-16', textDocumentSync: {openClose: true, change: TextDocumentSyncKind.Incremental},
        hoverProvider: true, definitionProvider: true, referencesProvider: true, callHierarchyProvider: true,
        documentSymbolProvider: true, workspaceSymbolProvider: true, inlayHintProvider: true,
        signatureHelpProvider: {triggerCharacters: [' ', ',']},
        executeCommandProvider: {commands: ['dx.checkWorkspace', 'dx.listPackages'], workDoneProgress: true},
        documentFormattingProvider: true, renameProvider: {prepareProvider: true, workDoneProgress: true},
        completionProvider: {triggerCharacters: ['/', ':']},
        codeActionProvider: {codeActionKinds: [CodeActionKind.QuickFix, fixAll, labelArguments]},
        workspace: {workspaceFolders: {supported: true, changeNotifications: true}}
      }
    }
  })

  const publish = (file: Buffer, diagnostics: Diagnostic[]) =>
    connection.sendDiagnostics({uri: file.uri, version: file.version, diagnostics})

  function schedule(files: Buffer[], changed?: string) {
    if (parameterNames !== 'none' && files.some(file => file.uri !== changed && hinted.has(file.uri))) refreshHints()
    workspace.invalidate(project)
    for (const file of files) {
      const {uri} = file
      cancel(uri)
      if (project.standardPath(uri)) continue
      const revision = project.version(uri)
      timers.set(uri, setTimeout(async () => {
        timers.delete(uri)
        if (workspace.covers(uri, revision)) return
        let diagnostics: Diagnostic[]
        try {
          const compiler = await project.prepare(file)
          if (project.open.get(uri) !== file || project.version(uri) !== revision) return
          diagnostics = live(project, file, project.diagnostics(file, compiler))
        } catch (reason) {
          diagnostics = [problem(project, file, {message: message(reason)})]
        }
        if (project.open.get(uri) === file && project.version(uri) === revision && !workspace.covers(uri, revision)) {
          await publish(file, diagnostics)
        }
      }, 160))
    }
  }

  connection.onDidChangeConfiguration(({settings}) => {
    configureHints(settings?.dx?.inlayHints?.parameterNames)
    if (project.configure(settings?.dx?.lint)) schedule(project.invalidate())
  })
  connection.onDidOpenTextDocument(({textDocument}) => {
    const file = project.buffer(textDocument)
    project.open.set(file.uri, file)
    schedule(project.invalidate(file.uri), file.uri)
  })
  connection.onDidChangeTextDocument(event => {
    const uri = event.textDocument.uri
    const before = project.open.get(uri)
    if (!before) return
    try {
      const file = project.engine.documents.change(before, event)
      project.open.set(uri, file)
      schedule(project.invalidate(uri), uri)
    } catch (error) {
      connection.console.warn('dX ignored an invalid document change. ' + message(error))
    }
  })
  connection.onDidCloseTextDocument(({textDocument}) => {
    cancel(textDocument.uri)
    hinted.delete(textDocument.uri)
    schedule(project.close(textDocument.uri))
    void connection.sendDiagnostics({uri: textDocument.uri, diagnostics: []})
  })
  connection.onDidChangeWatchedFiles(({changes}) => {
    for (const {uri, type} of changes) {
      // A delayed save notification cannot change the buffer that supplies this input.
      if (type === FileChangeType.Changed && project.open.has(uri)) continue
      schedule(project.invalidate(uri), uri)
    }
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
  connection.onShutdown(() => {
    clearTimeout(refreshTimer)
    for (const uri of timers.keys()) cancel(uri)
  })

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

  connection.onExecuteCommand(async ({command}, token, progress) => {
    if (command === 'dx.listPackages') return project.packages(token)
    if (command !== 'dx.checkWorkspace') throw new ResponseError(ErrorCodes.InvalidParams, 'Unknown dX command')
    progress.begin('Checking dX workspace', undefined, undefined, true)
    try {
      return await workspace.run(project, token, progress)
    } finally {
      progress.done()
    }
  })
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
      const info = (await project.prepareAt(file, at)).details(at)
      if (!info.type && !info.symbol) return null
      const parts = [info.symbol && '(' + info.symbol.signature + ')', info.type, info.symbol?.docs]
      return {contents: {kind: MarkupKind.PlainText, value: parts.filter(Boolean).join('\n\n')},
        range: range(file, at, word(file, at).end)}
    } catch {
      return null
    }
  }))
  connection.onDefinition(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const sites = await project.packageLocations(file, project.engine.documents.offset(file, position), 'definition', token)
    if (sites) {
      const site = sites[0]
      return site ? {uri: site.file.uri, range: range(site.file, site.hit.start, site.hit.end)} : null
    }
    try {
      const at = cursor(file, position)
      const {target, symbol} = (await project.prepareAt(file, at)).details(at)
      return target ? location(project, file, target, symbol) : null
    } catch {
      return null
    }
  }))
  connection.onReferences(({textDocument, position, context}, token) => revision(textDocument.uri, token, async file => {
    const sites = await project.packageLocations(file, project.engine.documents.offset(file, position),
      context.includeDeclaration ? 'all' : 'references', token)
    if (sites) return sites.map(({file, hit}) => ({uri: file.uri, range: range(file, hit.start, hit.end)}))
    return references(project, file, cursor(file, position), context.includeDeclaration, token)
  }))
  connection.languages.callHierarchy.onPrepare(({textDocument, position}, token) =>
    revision(textDocument.uri, token, async file => {
      const at = cursor(file, position)
      const current = await project.prepareAt(file, at)
      return prepareCalls(project, file, current.details(at))
    }))
  connection.languages.callHierarchy.onIncomingCalls(({item}, token) => hierarchy(project, item, true, token))
  connection.languages.callHierarchy.onOutgoingCalls(({item}, token) => hierarchy(project, item, false, token))

  connection.onPrepareRename(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const at = cursor(file, position)
    const current = await project.prepareAt(file, at)
    const end = word(file, at).end
    const name = current.projectName(at)
    if (!name) return current.local(at) ? range(file, at, end) : null
    if (!project.root(file.uri) || (!versionedEdits && !current.local(at))) return null
    return range(file, end - name.length, end)
  }))
  connection.onRenameRequest(({textDocument, position, newName}, token, progress) => revision(textDocument.uri, token, async file => {
    try {
      const at = cursor(file, position)
      const current = await project.prepareAt(file, at)
      // A parameter is also a local binder, but callers can refer to it through a label.
      if (!current.projectName(at) && current.local(at)) {
        const result = current.rename(at, newName)
        const change = project.engine.documents.replacements(file, result.spans, result.replacement, true)
        return {changes: {[file.uri]: change.edits}}
      }
      const requireVersions = 'A project rename requires versioned document changes'
      if (!versionedEdits && !current.local(at)) throw new Error(requireVersions)
      const preview = await project.renameInProject(file, at, newName, token, async large => {
        if (!large || !WorkDoneProgressReporter.isNullInstance(progress)) return progress
        // Some clients can display server progress but omit a work token on F2.
        return connection.window.createWorkDoneProgress().catch(() => progress)
      })
      if (!versionedEdits) {
        // Older clients can still accept a checked parameter edit confined to the requesting buffer.
        const [only] = preview.files
        if (!preview.parameterOf || preview.files.length !== 1 || !only.opened || only.file.uri !== file.uri)
          throw new Error(requireVersions)
        const change = project.engine.documents.replacements(file, only.spans, preview.replacement, true)
        return {changes: {[file.uri]: change.edits}}
      }
      const subject = preview.parameterOf ? 'parameter ' + preview.original + ' of ' + preview.parameterOf : preview.original
      const label = 'Rename ' + subject + ' to ' + preview.replacement +
        (preview.implicitWasmExport ? ' (including its automatic Wasm export)' : '')
      const description = preview.implicitWasmExport ?
        'Building ' + preview.definition.replace(/:\d+:\d+$/, '') + ' as a Wasm module also changes its automatic export from ' +
          preview.original + ' to ' + preview.replacement + '.' : undefined
      const documentChanges = preview.files.map(({file, spans, opened}) =>
        project.engine.documents.replacements(file, spans, preview.replacement, opened, annotations ? 'rename' : ''))
      const result: WorkspaceEdit = {documentChanges}
      if (annotations) result.changeAnnotations = {rename: {label, description, needsConfirmation: true}}
      else if (description) void connection.sendNotification('window/showMessage', {type: 2, message: description})
      return result
    } catch (error) {
      if (error instanceof ResponseError) throw error
      return new ResponseError(ErrorCodes.InvalidParams, message(error))
    }
  }))
  async function callAt(file: Buffer, token: CancellationToken, at: number, overlay?: string) {
    const source = overlay ?? file.getText()
    const call = project.engine.callAt(source, at)
    if (!call) return
    const current = project.checkpoint(token)
    const snapshot = await project.prepare(file, call.suffix ? source + call.suffix : overlay)
    current()
    return {snapshot, site: call.site}
  }
  connection.languages.inlayHint.on(({textDocument, range}, token) => revision(textDocument.uri, token, async file => {
    hinted.add(file.uri)
    const mode = parameterNames
    if (mode === 'none') return []
    const hints = await project.argumentHints(file, file.offsetAt(range.start), file.offsetAt(range.end),
      mode === 'literals', project.checkpoint(token))
    if (mode !== parameterNames) throw modified()
    return project.engine.documents.argumentHints(file, hints)
  }))
  connection.onSignatureHelp(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const at = project.engine.documents.offset(file, position)
    const call = await callAt(file, token, at, project.engine.testSource(file.getText(), at))
    return call ? call.snapshot.signature(call.site, labelOffsets) : null
  }))
  // Resolve the visible import paths as independent revisions, including unsaved project modules.
  // An absent local module or an oversized graph must not hide a usable standard function.
  async function* importedCalls(file: Buffer, source: string, current: Prepared, start: number, check: () => void) {
    if (project.standardPath(file.uri)) return
    for (const choice of current.importChoices(start)) {
      const {at, text, alias, target} = choice
      if (target.startsWith('std/') ? !project.engine.standard.has(target + '.dx') : !project.root(file.uri)) continue
      if (source.slice(0, at) !== file.getText().slice(0, at)) continue
      check()
      const edit = {range: range(file, at, at), newText: text}
      const proposed = source.slice(0, at) + text + source.slice(at)
      try {
        const prepared = await project.prepare(file, proposed)
        check()
        const functions = prepared.members(alias).filter(s => s.kind === 'fn' || s.kind === 'import/fn')
        if (functions.length) yield {choice, edit, prepared, functions}
      } catch (reason) {
        if (!(reason instanceof InputLimitError)) throw reason
      }
    }
  }

  connection.onCompletion(({textDocument, position}, token) => revision(textDocument.uri, token, async file => {
    const at = project.engine.documents.offset(file, position)
    const example = project.engine.testSource(file.getText(), at)
    const source = example ?? file.getText()
    const {start, end} = word(file, at)
    const prefix = source.slice(start, at)
    if (prefix.startsWith(':')) {
      // Replace the entire label in the temporary buffer so a bare colon parses and the old spelling is free.
      const overlay = source.slice(0, start) + '0' + source.slice(end)
      const call = await callAt(file, token, start + 1, overlay)
      if (!call) return []
      return call.snapshot.argumentLabels(call.site).filter(item => item.label.startsWith(prefix)).map(item => ({
        ...item, kind: CompletionItemKind.Field, textEdit: {range: range(file, start, end), newText: item.label}
      }))
    }
    const slash = prefix.indexOf('/')
    const alias = slash < 0 ? '' : prefix.slice(0, slash)
    const replace = range(file, start + slash + 1, end)
    const item = (s: SymbolInfo) => ({
      label: s.name, kind: completion(s), detail: '(' + s.signature + ')', documentation: s.docs,
      textEdit: {range: replace, newText: s.name}
    })
    const fixed = alias && project.engine.repair(source)
    const current = alias ? await project.prepare(file, fixed === source ? example : fixed) : undefined
    const symbols = current ? current.members(alias) : project.engine.symbols(source)
    if (!current || symbols.length || example !== undefined || fixed.slice(0, end) !== source.slice(0, end)) {
      return symbols.filter(s => s.kind !== 'test' && s.kind !== 'library').map(item)
    }

    const result = []
    const member = prefix.slice(slash + 1)
    for await (const {choice, functions} of importedCalls(file, fixed, current, start, project.checkpoint(token))) {
      const matches = functions.filter(fn => fn.name.startsWith(member))
      if (!matches.length) continue
      const items = project.engine.documents.importCompletions(file, at, start + slash + 1, end, {...choice, functions: matches})
      for (const completion of items) {
        completion.kind = CompletionItemKind.Function
        if (!labelDetails) delete completion.labelDetails
        result.push(completion)
      }
    }
    return result
  }))
  connection.onDocumentFormatting(({textDocument}, token) => revision(textDocument.uri, token, file => {
    try {
      const result = project.engine.format('input.dx', file.getText())
      return result === file.getText() ? [] : [{range: whole(file), newText: result}]
    } catch {
      return []
    }
  }))
  connection.onCodeAction(({textDocument, context, range}, token) => revision(textDocument.uri, token, async file => {
    const quick = !context.only || context.only.includes(CodeActionKind.QuickFix)
    const all = context.only?.some(kind => kind === fixAll || fixAll.startsWith(kind + '.'))
    const actions: CodeAction[] = []
    const diagnostics = quick ? context.diagnostics.filter(d => d.source === 'dX') : []
    const warnings = diagnostics.filter(d => d.code === 'unused-local' && d.severity === DiagnosticSeverity.Warning &&
      compare(d.range.start, range.end) <= 0 && compare(range.start, d.range.end) <= 0)
    const errors = diagnostics.filter(d => d.severity === undefined || d.severity === DiagnosticSeverity.Error)
    if (errors.length && !warnings.length) {
      const fixed = project.engine.repair(file.getText())
      if (fixed !== file.getText()) actions.push({title: 'Insert missing dX delimiters', kind: CodeActionKind.QuickFix,
        diagnostics: errors, edit: {changes: {[file.uri]: [{range: whole(file), newText: fixed}]}}})
    }

    if (!versionedEdits) return actions
    const check = project.checkpoint(token)
    function append(action: CodeAction, edits: TextEdit[]) {
      const change = {textDocument: {uri: file.uri, version: file.version}, edits}
      actions.push({...action, edit: {documentChanges: [change]}})
    }
    async function offer(action: CodeAction, changes: TextEdit[], example = false) {
      if (!changes.length || token.isCancellationRequested) return
      const proposed = TextDocument.applyEdits(file, changes)
      const source = example ? project.engine.testSource(proposed) : proposed
      if (source === undefined || (await project.prepare(file, source)).problem()) return
      check()
      append(action, changes)
    }

    const nearby = errors.filter(d => compare(d.range.start, range.end) <= 0 && compare(range.start, d.range.end) <= 0)
    if (nearby.length && !project.standardPath(file.uri)) {
      const current = await project.prepare(file)
      check()
      const issue = current.problem()
      const error = issue && problem(project, file, issue)
      if (error && !error.relatedInformation && nearby.some(d => sameRange(d.range, error.range) && d.message === error.message)) {
        const start = cursor(file, error.range.start)
        for await (const {choice, edit, prepared, functions} of importedCalls(file, file.getText(), current, start, check)) {
          if (!functions.some(fn => fn.name === choice.member) || prepared.problem()) continue
          append({title: 'Import ' + choice.target, kind: CodeActionKind.QuickFix, diagnostics: [error]}, [edit])
        }
      }
    }

    // Avoid preparing a second program on every cursor move.
    const labels = context.only ? context.only.some(kind => kind === labelArguments || labelArguments.startsWith(kind + '.'))
      : context.triggerKind !== CodeActionTriggerKind.Automatic
    if (labels && !project.standardPath(file.uri)) {
      const start = project.engine.documents.offset(file, range.start)
      const end = project.engine.documents.offset(file, range.end)
      const example = project.engine.testSource(file.getText(), start)
      const current = await project.prepare(file, example)
      check()
      const hints = project.engine.documents.argumentHints(file, current.labelArguments(start, end))
      await offer({title: 'Add argument labels', kind: labelArguments}, hints.flatMap(h => h.textEdits ?? []),
        example !== undefined)
    }

    if ((!all && warnings.length !== 1) || !project.unusedLocals) return actions
    // A source action covers the whole buffer, even when the client sends no diagnostics.
    const compiler = await project.prepare(file)
    const current = project.diagnostics(file, compiler).warnings
    if (!current.length || token.isCancellationRequested) return actions
    const edits = compiler.discardEdits()
    if (!edits.length) return actions
    if (warnings.length === 1) {
      const [requested] = warnings
      const warning = current.find(d => d.code === requested.code && d.message === requested.message &&
        sameRange(d.range, requested.range))
      const edit = warning && edits.find(e => sameRange(e.range, warning.range))
      if (edit) await offer({title: "Replace unread '" + file.getText(edit.range) + "' with '_'",
        kind: CodeActionKind.QuickFix, diagnostics: [warning]}, [edit])
    }
    if (all) await offer({title: "Replace all unread local bindings with '_'", kind: fixAll}, edits)
    return actions
  }))

  connection.onRequest('dx/prepareExpression', (request: {uri: string, version: number, expression: string}, token) =>
    revision(request.uri, token, async file => {
      if (file.version !== request.version) throw modified()
      if (!project.root(file.uri)) throw new ResponseError(ErrorCodes.InvalidParams, 'Open a trusted dX workspace folder')
      if (typeof request.expression !== 'string' || request.expression.length > expressionLimit) {
        throw new ResponseError(ErrorCodes.InvalidParams, 'Expected an expression of at most ' + expressionLimit + ' UTF-16 units')
      }
      // Reopen saved inputs for explicit runs even when the client has no file watcher.
      const compiler = await project.prepare(file, file.getText())
      if (token.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled')
      try {
        return compiler.expression(request.expression)
      } catch (error) {
        return new ResponseError(ErrorCodes.InvalidParams, message(error))
      }
    }))
  connection.onRequest('dx/testList', (request: {uri: string, version: number}, token) =>
    revision(request.uri, token, file => {
      if (file.version !== request.version) throw modified()
      return project.engine.tests(file.getText())
    }))
  connection.onRequest('dx/affectedTests', (request: {uri: string, version: number, inline?: boolean}, token) =>
    revision(request.uri, token, file => {
      if (file.version !== request.version) throw modified()
      return project.affectedTests(file, token, request.inline === true)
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
    // Unpack the release once per selection, keeping each WASI instance and its inputs private to one suite.
    const releases = new WeakMap<object, {version: string, run: Awaited<ReturnType<typeof compiler>>}>()
    type TestRequest = {uri: string} & ((ReleaseInput & {documentVersion: number}) |
      {selection: number, version: string, archive?: ReleaseInput['archive']})
    connection.onRequest('dx/testModule', async (request: TestRequest, token) => {
      requireTrust()
      if ('selection' in request) {
        const {archive, version, selection, uri} = request
        const run = archive && await compiler(kit, archive, version)
        const current = await project.selectedTests(selection, uri, token)
        if (run) releases.set(current.owner, {version, run})
        const release = releases.get(current.owner)
        if (!release || release.version !== version) throw new Error('Supply the selected dX compiler for this test run')
        const bytes = release.run(current.entry, current.files, 'tests')
        await new Promise(resolve => setTimeout(resolve, 0))
        current.complete()
        return bytes
      }
      return revision(request.uri, token, async file => {
        if (file.version !== request.documentVersion) throw modified()
        const current = await project.prepare(file, project.engine.testSource(file.getText()))
        const run = await compiler(kit, request.archive, request.version)
        return run(current.input.entry, current.files, 'tests')
      })
    })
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
