import * as vscode from 'vscode'

function check(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(reason)
}

async function until(test: () => boolean | Promise<boolean>, message: string) {
  for (let i = 0; i < 120; i++) {
    if (await test()) return
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw new Error(message)
}

/** Exercises actual VS Code provider commands in a fresh development profile. */
export async function run() {
  console.log('dX editor test host', typeof process === 'undefined' ? 'web' : 'node')
  const extension = vscode.extensions.getExtension('dialect-x.dialect-x')
  check(extension, 'Expected the dX extension')
  const {icon, contributes} = extension.packageJSON
  const language = contributes.languages.find((item: {id: string}) => item.id === 'dx')
  for (const path of [icon, language.icon.light, language.icon.dark]) {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(extension.extensionUri, path))
    check(bytes.length, 'Missing packaged icon ' + path)
  }
  const root = vscode.workspace.workspaceFolders?.[0].uri
  check(root, 'Expected the editor fixture folder')
  const uri = (name: string) => vscode.Uri.joinPath(root, name)
  const main = await vscode.workspace.openTextDocument(uri('main.dx'))
  await vscode.window.showTextDocument(main)
  check(main.languageId === 'dx', 'Missing language association')
  await until(() => extension.isActive, 'Opening main.dx did not activate the dX extension')
  const at = (text: string) => {
    const index = main.getText().indexOf(text)
    check(index >= 0, 'Missing editor fixture text ' + text)
    return main.positionAt(index)
  }
  // RPC cancellations can lose the request name and stack in the web extension host.
  async function during<T>(action: string, response: Thenable<T>): Promise<T> {
    const version = main.version
    try {
      return await response
    } catch (cause) {
      throw new Error(`${action} failed at main.dx version ${version} with ${String(cause)}`, {cause})
    }
  }
  const execute = <T>(command: string, ...args: unknown[]) =>
    during(command, vscode.commands.executeCommand<T>(command, ...args))
  const cursor = at('p/cost')
  const hover = await execute<vscode.Hover[]>('vscode.executeHoverProvider', main.uri, cursor)
  const docs = hover.flatMap(h => h.contents).map(c => typeof c === 'string' ? c : c.value).join(' ')
  check(/Counts(?: |&nbsp;)cents/.test(docs), 'Missing imported documentation in ' + docs)
  const definition = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', main.uri, cursor)
  check(definition.length === 1 && definition[0].uri.path.endsWith('/price.dx') &&
    definition[0].range.start.line === 1 && definition[0].range.start.character === 11, 'Wrong definition')
  const references = await execute<vscode.Location[]>('vscode.executeReferenceProvider', main.uri, cursor)
  check(references.some(ref => ref.uri.path.endsWith('/order.dx')), 'Missing unopened workspace reference')
  check(references.some(ref => ref.uri.path.endsWith('/receipt.dx') && ref.range.start.line === 3),
    'Missing reference in an unopened marked example')
  check(!references.some(ref => ref.uri.path.endsWith('/other.dx')), 'Same-name declaration mixed into references')
  const found = await execute<vscode.SymbolInformation[]>('vscode.executeWorkspaceSymbolProvider', 'cost')
  const owners = found.filter(s => s.name === 'cost').map(s => s.location.uri.path)
  check(owners.some(path => path.endsWith('/price.dx')) && owners.some(path => path.endsWith('/tax.dx')),
    'Missing same-name workspace declarations')
  const [cost] = await execute<vscode.CallHierarchyItem[]>('vscode.prepareCallHierarchy', main.uri, cursor)
  check(cost?.name === 'cost', 'Missing call hierarchy root')
  const calls = await execute<vscode.CallHierarchyIncomingCall[]>('vscode.provideIncomingCalls', cost)
  check(calls.length === 3 && calls.some(call => call.from.name === 'amount' && call.fromRanges.length === 2) &&
    calls.some(call => call.from.name === 'show') && calls.some(call => call.from.uri.path.endsWith('/receipt.dx') &&
      call.fromRanges.length === 1 && call.fromRanges[0].start.line === 3), 'Incorrect incoming call hierarchy')
  const [amount] = await execute<vscode.CallHierarchyItem[]>('vscode.prepareCallHierarchy', main.uri, at('amount'))
  const outgoing = await execute<vscode.CallHierarchyOutgoingCall[]>('vscode.provideOutgoingCalls', amount)
  check(outgoing.length === 1 && outgoing[0].to.name === 'cost' && outgoing[0].fromRanges.length === 2,
    'Incorrect outgoing call hierarchy')
  const result = await execute<vscode.CompletionList>('vscode.executeCompletionItemProvider', main.uri,
    cursor.translate(0, 2), '/')
  check(result.items.some(s => s.label === 'cost') && !result.items.some(s => s.label === 'hidden'),
    'Completions leaked a private symbol or missed the public one')
  const symbols = await execute<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', main.uri)
  check(symbols.some(s => s.name === 'amount'), 'Missing outline')
  const edit = await execute<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', main.uri, at('x i32'), 'value')
  check(edit.get(main.uri).length === 3, 'Expected three checked replacements')
  const format = await execute<vscode.TextEdit[]>('vscode.executeFormatDocumentProvider', main.uri,
    {insertSpaces: true, tabSize: 2})
  let formatted = main.getText()
  for (const change of [...format].sort((a, b) => b.range.start.compareTo(a.range.start))) {
    formatted = formatted.slice(0, main.offsetAt(change.range.start)) + change.newText +
      formatted.slice(main.offsetAt(change.range.end))
  }
  check(formatted.includes('\n  (+ x x)'), 'Missing dX indentation')
  const label = await vscode.workspace.openTextDocument(uri('label.dx'))
  const trim = label.positionAt(label.getText().indexOf('text/trim') + 6)
  const hint = await execute<vscode.SignatureHelp>('vscode.executeSignatureHelpProvider', label.uri,
    label.positionAt(label.getText().indexOf('text/trim ') + 'text/trim '.length))
  check(hint?.activeParameter === 0 && hint.signatures[0]?.label === '(fn trim [(source text/T)] text/T)',
    'Missing signature help for text/trim')
  const named = await execute<vscode.SignatureHelp>('vscode.executeSignatureHelpProvider', label.uri,
    label.positionAt(label.getText().indexOf(':index ') + ':index '.length))
  const note = named?.signatures[0]?.parameters[1]?.documentation
  check(named?.activeParameter === 1 && (typeof note === 'string' ? note : note?.value)?.includes('Zero-based position'),
    'Missing documentation for the active parameter in a pipeline')
  const labels = await execute<vscode.CompletionList>('vscode.executeCompletionItemProvider', label.uri,
    label.positionAt(label.getText().indexOf(':index ') + 1), ':')
  const index = labels.items.find(item => item.label === ':index')
  check(index?.detail === '(index i32/T)' && !labels.items.some(item => item.label === ':items'),
    'A pipeline should complete its index without suggesting the input')
  const [standard] = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', label.uri, trim)
  check(standard?.uri.scheme === 'dx-std', 'Expected a bundled standard definition')
  const bundled = await vscode.workspace.openTextDocument(standard.uri)
  check(bundled.getText(standard.range) === 'trim', 'Wrong standard name range')
  const [rootCall] = await execute<vscode.CallHierarchyItem[]>('vscode.prepareCallHierarchy',
    bundled.uri, standard.range.start)
  const cleaners = await execute<vscode.CallHierarchyIncomingCall[]>('vscode.provideIncomingCalls', rootCall)
  check(cleaners.some(call => call.from.name === 'clean' && call.from.uri.toString() === label.uri.toString()),
    'Missing workspace caller of bundled declaration')
  const call = label.positionAt(label.getText().indexOf('iter/range') + 5)
  const [iterator] = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', label.uri, call)
  const iter = await vscode.workspace.openTextDocument(iterator.uri)
  check(iter.uri.scheme === 'dx-std' && iter.getText(iterator.range) === 'range', 'Missing iterator definition')
  const usages = await execute<vscode.Location[]>('vscode.executeReferenceProvider', iter.uri, iterator.range.start)
  check(usages.some(site => site.uri.toString() === label.uri.toString() && site.range.contains(call)),
    'Missing workspace reference to a member of the iterator and array import cycle')
  const reply = await vscode.workspace.openTextDocument(uri('reply.dx'))
  const send = reply.getText().indexOf('tcp/send-interim')
  check(send >= 0, 'Missing interim reply in the service fixture')
  const [interim] = await execute<vscode.Location[]>('vscode.executeDefinitionProvider',
    reply.uri, reply.positionAt(send + 'tcp/'.length))
  check(interim?.uri.scheme === 'dx-std' && interim.uri.path.endsWith('/tcp.dx'),
    'The service and the bundled TCP library disagree')
  const tcp = await vscode.workspace.openTextDocument(interim.uri)
  check(tcp.getText(interim.range) === 'send-interim', 'Wrong interim reply definition')
  const price = await vscode.workspace.openTextDocument(uri('price.dx'))
  const overlay = new vscode.WorkspaceEdit()
  overlay.replace(price.uri, price.lineAt(1).range, '(export/fn cost [] bool/T true)')
  check(await vscode.workspace.applyEdit(overlay), 'Expected the unsaved dependency edit to apply')
  const problems = () => vscode.languages.getDiagnostics(main.uri).filter(d => d.source === 'dX')
  await until(() => problems().some(d => d.message.includes('bool/T')), 'Missing dependent diagnostic')
  const order = uri('order.dx')
  const unopened = () => vscode.languages.getDiagnostics(order).filter(d => d.source === 'dX')
  const scan = () => execute<{checked: number, errors: number, warnings?: number, skipped: number}>('dx.checkWorkspace')
  const broken = await scan()
  // The workspace check validates the library declaration without counting it as a source module.
  const fileCount = 21
  check(broken?.checked === fileCount && broken.errors === 2 && broken.skipped === 0,
    'Incorrect check summary ' + JSON.stringify(broken))
  await until(() => unopened().some(d => d.message.includes('bool/T')), 'Missing unopened caller diagnostic')
  check(!vscode.workspace.textDocuments.some(doc => doc.uri.toString() === order.toString()),
    'Workspace check opened a caller')
  const restore = new vscode.WorkspaceEdit()
  restore.replace(price.uri, price.lineAt(1).range, '(export/fn cost [] i32/T 12)')
  check(await vscode.workspace.applyEdit(restore), 'Expected corrected dependency to apply')
  await until(() => !problems().length, 'Obsolete dependent diagnostic')
  await until(() => !unopened().length, 'Obsolete unopened caller diagnostic')
  const repaired = await scan()
  check(repaired?.checked === fileCount && !repaired.errors, 'Expected the repaired workspace to pass')
  console.log('dX checked', fileCount, 'files with unsaved edits and cleared both affected callers')
  const lint = () => vscode.workspace.getConfiguration('dx.lint')
  check(lint().get('unusedLocals') === false, 'Unread name warnings should start disabled')
  const body = at('(+ x x)').line
  const editBody = async (text: string) => {
    const edit = new vscode.WorkspaceEdit()
    edit.replace(main.uri, main.lineAt(body).range, text)
    check(await during('Edit unsaved body', vscode.workspace.applyEdit(edit)), 'Could not edit the unsaved function')
  }
  await editBody('(+ 1 1))')
  const before = await scan()
  check(!before.errors && before.warnings === undefined && !problems().length, 'Unexpected lint by default')
  const unused = () => problems().find(d => d.code === 'unused-local')
  await during('Enable unread local warnings', lint().update('unusedLocals', true, vscode.ConfigurationTarget.Workspace))
  await until(() => !!unused(), 'Enabling lint did not check the unsaved function')
  const warning = unused()
  check(warning?.severity === vscode.DiagnosticSeverity.Warning && main.getText(warning.range) === 'x' &&
    warning.tags?.includes(vscode.DiagnosticTag.Unnecessary), 'Expected an unnecessary parameter warning')
  const linted = await scan()
  check(!linted.errors && linted.warnings === 1, 'Incorrect lint summary ' + JSON.stringify(linted))
  const fixture = async (file: string) => new TextDecoder().decode(await during('Read ' + file, vscode.workspace.fs.readFile(uri(file))))
  const draft = (await fixture('unread.txt')).trimEnd()
  const expected = await fixture('preview.txt')
  const unreadLet = (name: string) => problems().find(d => d.code === 'unused-local' &&
    d.range.start.line === body && main.getText(d.range) === name)
  const both = () => !!unreadLet('x') && !!unreadLet('τ')
  const replaceUnread = async (name: string) => {
    const warning = unreadLet(name)
    check(warning, 'Missing unread let warning for ' + name)
    const version = main.version
    const message = 'Missing the unread let quick fix for ' + name + ' at version ' + version
    let edit: vscode.WorkspaceEdit | undefined
    // The web host can see the diagnostic before the command supplies it to code actions.
    await until(async () => {
      const actions = await execute<vscode.CodeAction[]>('vscode.executeCodeActionProvider', main.uri, warning.range,
        vscode.CodeActionKind.QuickFix.value)
      check(main.version === version, 'The document changed while requesting the quick fix for ' + name)
      const discard = actions.find(action => action.title === "Replace unread '" + name + "' with '_'")
      // Insiders may offer generic actions while the dX provider is still waiting for the warning.
      if (!discard && actions.every(action => (action.title === 'Fix' || action.title === 'Explain') && !action.edit)) {
        return false
      }
      check(discard?.edit, message + ', received ' + JSON.stringify(actions.map(action => action.title)))
      const edits = discard.edit.get(main.uri)
      check(discard.edit.size === 1 && edits.length === 1 && edits[0].range.isEqual(warning.range) &&
        edits[0].newText === '_', 'Unexpected quick fix for ' + name)
      edit = discard.edit
      return true
    }, message)
    check(edit && await during('Discard ' + name, vscode.workspace.applyEdit(edit)),
      'Could not apply the unread let quick fix for ' + name)
  }
  await editBody(draft)
  await until(both, 'Expected both warnings before requesting the first quick fix')
  await replaceUnread('x')
  // Replacing x with _ leaves the old warning for τ at exactly the same range.
  await until(() => problems().length === 1 && !!unreadLet('τ'), 'Expected only the unread τ warning after replacing x')
  await replaceUnread('τ')
  check(main.getText() === expected, 'The editor and dx lint --preview-fix disagree')
  await until(() => !unused(), 'Discarding the unread name did not clear the warning')
  console.log('dX quick fixes matched dx lint --preview-fix on a shadowed name and a Unicode name')
  await editBody(draft)
  await until(both, 'Expected both warnings before requesting the source action')
  check(vscode.window.activeTextEditor?.document === main, 'The draft should still be active')
  const beforeAll = main.getText()
  const kind = vscode.CodeActionKind.SourceFixAll.append('dx')
  const sourceActions = () => execute<vscode.CodeAction[]>('vscode.executeCodeActionProvider', main.uri,
    new vscode.Range(cursor, cursor), kind.value)
  const action = (await sourceActions()).find(a => a.kind?.value === kind.value)
  check(action?.edit && action.edit.size === 1 && action.edit.get(main.uri).length === 2,
    'Expected a single source action with both replacements')
  check(await vscode.workspace.applyEdit(action.edit), 'Could not apply the file-wide fix')
  check(main.isDirty && main.getText() === expected, 'The file-wide fix and dx lint --preview-fix disagree')
  await until(() => !unused(), 'The source action should clear both warnings')
  check(!(await sourceActions()).length, 'No direct names remain to discard')
  await execute('undo')
  await until(() => main.getText() === beforeAll && both(), 'Undo should restore both names and warnings in one step')
  await execute('redo')
  await until(() => main.getText() === expected && !unused(), 'Redo should reapply both replacements in one step')
  console.log('dX checked both replacements in one source action and matched dx lint --preview-fix')
  await editBody('(+ 1 1))')
  await until(() => !!unused(), 'Expected the unread parameter to return')
  await lint().update('unusedLocals', false, vscode.ConfigurationTarget.Workspace)
  await until(() => !unused(), 'Disabling lint did not clear the warning')
  await editBody('(+ x x))')
  const preview = await execute<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', main.uri,
    cursor.translate(0, 3), 'charge')
  const receipt = uri('receipt.dx')
  check(preview?.size === 4 && preview.get(price.uri).length === 1 && preview.get(order).length === 1,
    'Expected changes to the declaration, both callers and the marked example')
  const [example] = preview.get(receipt)
  check(preview.get(receipt).length === 1 && example.newText === 'charge' &&
    example.range.start.line === 3 && example.range.start.character === '; (test "📦" (= (shop/'.length,
    'Expected the example edit to cover only the member after the alias')
  check(preview.get(main.uri).length === 2 && preview.get(main.uri).every(item =>
    item.newText === 'charge' && main.getText(item.range) === 'cost'), 'Rename should preserve the import alias')
  check(price.getText(preview.get(price.uri)[0].range) === 'cost', 'Rename changed the buffer before acceptance')
  const sample = await vscode.workspace.openTextDocument(receipt)
  const use = example.range.start.translate(0, 1)
  const resultAtUse = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', sample.uri, use)
  check(resultAtUse.length === 1 && resultAtUse[0].uri.toString() === price.uri.toString() &&
    resultAtUse[0].range.start.isEqual(definition[0].range.start), 'Wrong definition from a marked example')
  const fromUse = await execute<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', sample.uri, use, 'charge')
  const changes = (edit: vscode.WorkspaceEdit) => edit.entries().flatMap(([file, edits]) =>
    edits.map(item => JSON.stringify([file.toString(), item.range, item.newText]))).sort().join('\n')
  check(fromUse && changes(fromUse) === changes(preview), 'Different rename preview from a marked example')
  const accepted = new vscode.WorkspaceEdit()
  for (const [file, edits] of preview.entries()) accepted.set(file, edits)
  check(await vscode.workspace.applyEdit(accepted), 'Could not apply the reviewed workspace edits')
  await until(() => main.getText().includes('p/charge') && price.getText().includes('fn charge'),
    'The accepted rename did not reach the open documents')
  const updated = await vscode.workspace.openTextDocument(receipt)
  check(updated.lineAt(3).text === '; (test "📦" (= (shop/charge) 12))', 'The accepted rename broke a marked example')
  const renamed = await scan()
  check(renamed?.checked === fileCount && !renamed.errors && !renamed.skipped, 'The accepted rename broke a caller')
  console.log('dX renamed an exported function across an unsaved source, two callers and a marked example')
  {
    const caller = '\n(fn subtotal [(tax i32/T)] i32/T (p/quote 12 tax))\n'
    const signature = '\n; Returns the total.\n; @param tax Extra cents.\n' +
      '(export/fn quote [(base i32/T) (tax i32/T :default 0)] i32/T (+ base tax))\n'
    const append = new vscode.WorkspaceEdit()
    append.insert(main.uri, main.positionAt(main.getText().length), caller)
    append.insert(price.uri, price.positionAt(price.getText().length), signature)
    check(await vscode.workspace.applyEdit(append), 'Could not add unsaved named arguments')
    const options = () => vscode.workspace.getConfiguration('dx.inlayHints')
    const first = at('12 tax')
    const last = first.translate(0, 3)
    const hints = () => execute<vscode.InlayHint[]>('vscode.executeInlayHintProvider', main.uri,
      new vscode.Range(first, last.translate(0, 3)))
    const initial = await hints()
    check(initial.length === 1 && initial[0].label === ':base' && initial[0].position.isEqual(first),
      'Expected just the literal argument to show its parameter by default')
    await options().update('parameterNames', 'all', vscode.ConfigurationTarget.Workspace)
    await until(async () => (await hints()).length === 2, 'Enabling all parameter hints did not include the variable')
    const [, argument] = await hints()
    check(argument.label === ':tax' && argument.position.isEqual(last) && argument.kind === vscode.InlayHintKind.Parameter &&
      argument.textEdits?.length === 1 && argument.textEdits[0].newText === ':tax ', 'Missing insertion for tax')
    const labels = async () => {
      const call = at('p/quote 12')
      const actions = await execute<vscode.CodeAction[]>('vscode.executeCodeActionProvider', main.uri,
        new vscode.Range(call, call), vscode.CodeActionKind.RefactorRewrite.value)
      const action = actions.find(item => item.title === 'Add argument labels')
      check(action?.edit, 'Missing the argument label refactor')
      return action.edit
    }
    check((await labels()).get(main.uri).length === 2, 'Expected one edit per positional argument')
    const insertion = new vscode.WorkspaceEdit()
    insertion.set(main.uri, argument.textEdits)
    check(await vscode.workspace.applyEdit(insertion), 'Could not insert the parameter label')
    check(main.getText().includes('(p/quote 12 :tax tax)'), 'A hint changed the argument value')
    await options().update('parameterNames', undefined, vscode.ConfigurationTarget.Workspace)
    console.log('dX inserted the parameter label suggested for an unsaved positional argument')
    const remaining = await labels()
    check(remaining.get(main.uri).length === 1 && await vscode.workspace.applyEdit(remaining),
      'Could not label the remaining argument')
    check(main.getText().includes('(p/quote :base 12 :tax tax)'), 'The refactor changed an existing label')
    console.log('dX labeled one call using the unsaved declaration')
    const label = at(':tax tax').translate(0, 1)
    const target = price.positionAt(price.getText().indexOf('tax i32'))
    const jump = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', main.uri, label)
    check(jump.length === 1 && jump[0].uri.toString() === price.uri.toString() &&
      jump[0].range.start.isEqual(target) && price.getText(jump[0].range) === 'tax', 'Wrong parameter definition')
    const refs = await execute<vscode.Location[]>('vscode.executeReferenceProvider', price.uri, target)
    const calls = refs.filter(ref => ref.uri.toString() === main.uri.toString())
    check(calls.length === 1 && main.getText(calls[0].range) === ':tax', 'Expected just the label in the caller')
    const rename = (file: vscode.Uri, point: vscode.Position) =>
      execute<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', file, point, 'rate')
    const plan = await rename(main.uri, label)
    const fromParameter = await rename(price.uri, target)
    check(plan.size === 2 && changes(plan) === changes(fromParameter) && plan.get(price.uri).length === 3 &&
      plan.get(main.uri).length === 1 && main.getText(plan.get(main.uri)[0].range) === 'tax',
      'Expected the same four edits from either side of the named call')
    const accepted = new vscode.WorkspaceEdit()
    for (const [file, edits] of plan.entries()) accepted.set(file, edits)
    check(await vscode.workspace.applyEdit(accepted), 'Could not accept the reviewed parameter rename')
    check(main.getText().includes('(p/quote :base 12 :rate tax)') && price.getText().includes('@param rate Extra cents.'),
      'The accepted parameter rename changed the caller value or missed the parameter documentation')
    const verified = await scan()
    check(verified.checked === fileCount && !verified.errors, 'The renamed parameter broke the workspace')
    console.log('dX followed and renamed a named argument across unsaved files without changing the value')
  }
  const nested = await vscode.workspace.openTextDocument(uri('shop/sub/total.dx'))
  await vscode.window.showTextDocument(nested)
  await lint().update('unusedLocals', true, vscode.ConfigurationTarget.Workspace)
  const proposed = await fixture('loose.txt')
  const replace = new vscode.WorkspaceEdit()
  replace.replace(nested.uri, new vscode.Range(nested.positionAt(0), nested.positionAt(nested.getText().length)), proposed)
  check(await vscode.workspace.applyEdit(replace), 'Could not open an unsaved loose module')
  const spare = () => vscode.languages.getDiagnostics(nested.uri).find(d => d.code === 'unused-local')
  await until(() => !!spare(), 'Missing unread binding in a module with a loose caller')
  const unit = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', nested.uri,
    nested.positionAt(proposed.indexOf('units/one') + 'units/'.length))
  check(unit.length === 1 && unit[0].uri.toString() === uri('shop/sub/units.dx').toString(),
    'The nested module should resolve its import through shop/run.dx')
  const fixes = await execute<vscode.CodeAction[]>('vscode.executeCodeActionProvider', nested.uri, spare()!.range, kind.value)
  const discard = fixes.find(a => a.kind?.value === kind.value)
  check(discard?.edit && await vscode.workspace.applyEdit(discard.edit), 'Expected the loose module fix')
  check(nested.isDirty && nested.getText() === await fixture('loose-preview.txt'), 'The loose module preview differs from the CLI')
  await until(() => !spare(), 'The nested discard should clear the warning')
  console.log('dX resolved a loose caller for navigation and matched the CLI discard in an unsaved module')
  check(lint().get('flow') === false, 'Flow checks should start disabled')
  const flow = new vscode.WorkspaceEdit()
  flow.replace(main.uri, new vscode.Range(main.positionAt(0), main.positionAt(main.getText().length)), await fixture('flow.txt'))
  check(await vscode.workspace.applyEdit(flow), 'Could not open the flow draft')
  await until(() => !!unused() && main.getText(unused()!.range) === 'spare', 'Missing local warning before flow checks')
  check(problems().length === 1, 'Unexpected flow checks by default')
  await lint().update('flow', true, vscode.ConfigurationTarget.Workspace)
  await until(() => problems().length === 3, 'Expected all three warnings for the unsaved flow draft')
  const terminal = await fixture('flow-warnings.txt')
  const explanations = (await fixture('flow-explained.txt')).split('\n')
  // The CLI counts one-based Unicode scalar columns and the editor counts UTF-16 units.
  const position = ({start}: vscode.Range) =>
    'main.dx:' + (start.line + 1) + ':' + (Array.from(main.lineAt(start.line).text.slice(0, start.character)).length + 1)
  const span = (range: vscode.Range) => main.offsetAt(range.start) + '..' + main.offsetAt(range.end)
  for (const code of ['unused-local', 'unit-mismatch', 'double-encoding']) {
    const finding = problems().find(d => d.code === code)
    check(finding?.severity === vscode.DiagnosticSeverity.Warning, 'Missing ' + code)
    const prefix = 'main.dx:' + span(finding.range) + ' warning [' + code + ']'
    const line = terminal.split('\n').find(text => text.startsWith(prefix))
    check(line, 'The terminal and editor disagree on ' + code)
    const index = explanations.indexOf(position(finding.range) + ' warning [' + code + '] ' + finding.message)
    check(index >= 0, 'Missing terminal explanation for ' + code)
    if (code === 'unused-local') continue
    const steps = finding.relatedInformation?.map(({location, message}, offset) => {
      const source = main.getText(location.range)
      const tag = source.startsWith('@') ? ' ' + source : ''
      check(explanations[index + 1 + offset] === '  ' + position(location.range) + ' ' + message + tag,
        'The terminal and editor disagree on ' + code + ' step ' + (offset + 1))
      return location
    })
    check(steps?.length === 4 && steps.every(loc => loc.uri.toString() === main.uri.toString()),
      'Missing annotation, read or consumer in ' + code)
    const tags = code === 'unit-mismatch' ? ['@returns-unit ms', '@param-unit delay s'] : ['@encode value url', '@encode delay url']
    check(main.getText(steps[0].range) === tags[0] && main.getText(steps[3].range) === tags[1],
      'The related locations must select both tags in ' + code)
    check(line.includes('via ' + span(steps[1].range)) && line.endsWith('at ' + span(steps[2].range) + '.'),
      'The terminal and editor disagree on the path for ' + code)
  }
  await lint().update('flow', false, vscode.ConfigurationTarget.Workspace)
  await until(() => problems().length === 1 && !!unused(), 'Disabling flow should keep the unread name warning')
  console.log('dX matched the CLI warnings and related locations on the unsaved draft')

  // Open the same timestamp example that the packaged CLI checks during installation.
  const replaceDraft = async (name: string) => {
    const change = new vscode.WorkspaceEdit()
    change.replace(main.uri, new vscode.Range(main.positionAt(0), main.positionAt(main.getText().length)), await fixture(name))
    check(await vscode.workspace.applyEdit(change), 'Could not apply ' + name)
  }
  await replaceDraft('stamp.txt')
  await lint().update('flow', true, vscode.ConfigurationTarget.Workspace)
  await until(() => problems().length === 2 && problems().some(issue =>
    issue.code === 'double-encoding' && main.getText(issue.range) === '(json/quote (timestamp/format instant))'),
    'Missing standard library warnings on the timestamp')
  const targets = [
    ['unit-mismatch', 'duration.dx', '@returns-unit ms'],
    ['unit-mismatch', 'timestamp.dx', '@param-unit seconds s'],
    ['double-encoding', 'json.dx', '@encode value json']
  ]
  for (const [code, file, tag] of targets) {
    const links = problems().find(issue => issue.code === code)?.relatedInformation ?? []
    const sites = links.filter(({location}) =>
      location.uri.scheme === 'dx-std' && location.uri.path.endsWith('/' + file))
    check(sites.length === 1, 'Expected a single link to ' + file)
    const {uri, range} = sites[0].location
    const library = await vscode.workspace.openTextDocument(uri)
    check(library.getText(range) === tag, 'Wrong annotation selected in ' + file)
  }
  await replaceDraft('corrected.txt')
  await until(() => !problems().length, 'The checked correction should clear both warnings')
  console.log('dX followed the timestamp through standard library annotations and checked its correction')

  await replaceDraft('segment.txt')
  await until(() => problems().length === 1 && problems()[0].code === 'double-encoding' &&
    main.getText(problems()[0].range) === '(url/encode-component id)', 'Missing URL component warning')
  const [encoder, read, success, receiver] = problems()[0].relatedInformation ?? []
  check(encoder?.location.uri.scheme === 'dx-std' && encoder.location.uri.path.endsWith('/url.dx'),
    'Expected the URL encoder declaration')
  const url = await vscode.workspace.openTextDocument(encoder.location.uri)
  check(url.getText(encoder.location.range) === '@encode-ok s url', 'Wrong URL encoder annotation')
  check(read && main.getText(read.location.range) === 'escaped' &&
    success && main.getText(success.location.range) === '(try/result escaped)' &&
    receiver && main.getText(receiver.location.range) === '(url/encode-component (try/result escaped))',
    'Expected a read, the extracted Ok payload and a second call')
  const matched = new vscode.WorkspaceEdit()
  matched.replace(main.uri, receiver.location.range, '(if/let (Ok value) escaped (url/encode-component value) escaped)')
  check(await vscode.workspace.applyEdit(matched), 'Cannot replace the propagation with a conditional binding')
  await until(() => problems().length === 1 && problems()[0].code === 'double-encoding' &&
    problems()[0].relatedInformation?.length === 5, 'Expected a warning through the successful binding')
  const links = problems()[0].relatedInformation!.slice(1)
  check(links.every(link => link.location.uri.toString() === main.uri.toString()) &&
    links.map(link => main.getText(link.location.range)).join('|') === 'escaped|(Ok value)|value|(url/encode-component value)',
    'Expected the checked subject, pattern, read and receiver in that order')
  await replaceDraft('once.txt')
  await until(() => !problems().length, 'Returning the first result should clear the warning')
  console.log('dX followed URL encoding through try/result and if/let and cleared the warning')
  const tryCall = async (cents: number) => {
    const draft = [
      '(export/struct Quote [(price i32/T) (label text/T)])',
      '(export/fn today [] Quote (new Quote ' + cents + ' "café 🐾"))',
      '; (main/today)',
      '; :type (main/today)',
      '; :help main/today'
    ].join('\n')
    const change = new vscode.WorkspaceEdit()
    change.replace(main.uri, new vscode.Range(main.positionAt(0), main.positionAt(main.getText().length)), draft)
    check(await vscode.workspace.applyEdit(change) && main.isDirty, 'Expected an unsaved offer')
    const select = async (line: number) => {
      const active = await vscode.window.showTextDocument(main)
      active.selection = new vscode.Selection(new vscode.Position(line, 2), main.lineAt(line).range.end)
      return execute<string | undefined>('dx.tryExpression')
    }
    check(await select(2) === '{:price ' + cents + ' :label "café 🐾"} : main/Quote', 'Incorrect record preview')
    check(await select(3) === 'main/Quote', 'Incorrect inferred type')
    check((await select(4))?.includes('(fn today [] Quote)'), 'Missing signature in the expression output')
  }
  await tryCall(125)
  await tryCall(220)
  console.log('dX tried a public call, its type and its signature before and after an unsaved change')

  const setCaller = async (text: string) => {
    const change = new vscode.WorkspaceEdit()
    change.replace(main.uri, new vscode.Range(main.positionAt(0), main.positionAt(main.getText().length)), text)
    check(await vscode.workspace.applyEdit(change) && main.isDirty, 'Expected an unsaved caller')
  }
  const saved = await fixture('main.dx')
  await setCaller((await fixture('need-tax.txt')).replace('tax/cost', 'tax/coOld'))
  const point = at('coOld').translate(0, 2)
  const completions = await execute<vscode.CompletionList>('vscode.executeCompletionItemProvider', main.uri, point)
  const taxCost = completions.items.find(item => (typeof item.label === 'string' ? item.label : item.label.label) === 'cost')
  const name = taxCost?.insertText ?? taxCost?.textEdit?.newText
  const word = taxCost?.range instanceof vscode.Range ? taxCost.range : taxCost?.range?.replacing ?? taxCost?.textEdit?.range
  check(word && main.getText(word) === 'coOld' && name === 'cost' && taxCost?.additionalTextEdits?.length === 1 &&
    taxCost.detail?.includes('(import tax)'), 'Expected the public tax/cost completion and one import')
  const complete = new vscode.WorkspaceEdit()
  complete.set(main.uri, [vscode.TextEdit.replace(word, name), ...taxCost.additionalTextEdits])
  check(await vscode.workspace.applyEdit(complete) && main.getText() === await fixture('with-tax.txt'),
    'The completed call and import differ from the CLI preview')
  const [target] = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', main.uri, at('tax/cost'))
  check(target?.uri.toString() === uri('tax.dx').toString(), 'Expected the completed call to resolve to tax.dx')

  await setCaller(await fixture('need-cli.txt'))
  const missing = () => vscode.languages.getDiagnostics(main.uri).find(d => d.message.includes("unbound name 'cli/println'"))
  await until(() => !!missing(), 'No diagnostic for the missing standard import')
  const problem = missing()!
  const version = main.version
  let add: vscode.WorkspaceEdit | undefined
  await until(async () => {
    const fixes = await execute<vscode.CodeAction[]>('vscode.executeCodeActionProvider', main.uri, problem.range,
      vscode.CodeActionKind.QuickFix.value)
    check(main.version === version, 'The caller changed while resolving the standard import')
    if (!fixes.length) return false
    const action = fixes.find(f => f.title === 'Import std/cli')
    check(action?.edit && action.edit.size === 1 && action.edit.get(main.uri).length === 1,
      'Expected one standard import for the current document')
    add = action.edit
    return true
  }, 'The import Quick Fix did not appear')
  check(add && await vscode.workspace.applyEdit(add) && main.getText() === await fixture('with-cli.txt'),
    'The import Quick Fix differs from the checked CLI preview')
  await until(() => !missing(), 'The missing import diagnostic did not clear')
  check(main.isDirty && await fixture('main.dx') === saved, 'The import edit wrote to disk')
  console.log('dX matched both import previews and resolved the completed call without saving')
  const [pkg] = await execute<{name: string, uri: string, expose: string[], subjects?: string[]}[]>('dx.listPackages')
  const manifest = uri('stable/tax plans/lib.dx').toString()
  check(pkg?.name === 'rates' && pkg.uri === manifest && pkg.expose[0] === 'amount' && pkg.subjects?.[0] === 'billing',
    'Missing package in the workspace search ' + JSON.stringify(pkg))
  await vscode.commands.executeCommand('dx.findPackage')
  check(vscode.window.activeTextEditor?.document.uri.toString() === manifest, 'The package command opened the wrong manifest')
  console.log('dX found the workspace package and opened its declaration')
  const rates = vscode.window.activeTextEditor!.document
  const orders = await vscode.workspace.openTextDocument(uri('orders/lib.dx'))
  await vscode.window.showTextDocument(orders)
  const savedOrders = orders.getText()
  const dependency = '(library "orders" (depend prices (path "../stable/tax plans")))'
  const proposal = new vscode.WorkspaceEdit()
  proposal.replace(orders.uri, new vscode.Range(orders.positionAt(0), orders.positionAt(savedOrders.length)), dependency)
  check(await vscode.workspace.applyEdit(proposal), 'Could not propose an editable dependency')
  const definitions = await execute<vscode.Location[]>('vscode.executeDefinitionProvider', orders.uri,
    orders.positionAt(dependency.indexOf('prices')))
  check(definitions.length === 1 && definitions[0].uri.toString() === manifest &&
    rates.getText(definitions[0].range) === '"rates"', 'The dependency did not lead to its library name')
  const consumers = await execute<vscode.Location[]>('vscode.executeReferenceProvider', rates.uri,
    rates.positionAt(rates.getText().indexOf('rates')))
  const direct = consumers.filter(ref => ref.uri.toString() === orders.uri.toString())
  check(direct.length === 1 && orders.getText(direct[0].range) === 'prices', 'Expected one direct dependency nickname')
  check(orders.isDirty && await fixture('orders/lib.dx') === savedOrders, 'Package navigation wrote to disk')
  console.log('dX followed an unsaved dependency to its provider and back')
  console.log('dX editor navigation, calls, completion, outline, rename, formatting and overlays passed')
}
