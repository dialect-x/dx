import {URI, Utils} from 'vscode-uri'
import {
  LSPErrorCodes, ResponseError, type CancellationToken, type Range, type TextDocumentItem, type WorkDoneProgressReporter
} from 'vscode-languageserver'
import type {Buffer, Report} from './document'
import {InputLimitError, type Language, type PackageQuery, type Prepared} from './engine'
import type {AffectedTests, Edge, Files, Hit, Source, WorkspacePackage} from './protocol'
import {isProjectPath, projectPath, type Ref} from './bridge'
import {searchLimit, skipped} from './worker'

const maxSource = 2 * 1024 * 1024
const budget = 8 * 1024 * 1024
// One scan may span many independent projects, each subject to its own graph limit.
const testScanBudget = 16 * 1024 * 1024
const batchSize = 12
const yieldInterval = 150

type RenameProgress = WorkDoneProgressReporter & {readonly token?: CancellationToken}

interface SavedInput {
  path: string
  source: Source
}

interface TestSelection {
  id: number
  root: URI
  pending?: {inline: boolean, suites: string[], reads: SavedInput[]}
  modules: Map<string, {entry: string, files: Map<string, string>, reads: SavedInput[]}>
}

// A project with many callers can read the same dependency thousands of times in one request.
class Inputs {
  readonly stamp = Symbol()
  readonly values = new Map<string, SavedInput>()
  entries?: Iterable<string>
  readonly directories = new Map<string, string[]>()

  constructor(private readonly operation?: string, private remaining = budget) {}

  // Retain only queried direct children under the same budget as ordinary dependencies.
  children(parent: string) {
    const prior = this.directories.get(parent)
    if (prior) return prior
    const names: string[] = []
    for (const uri of this.entries ?? []) {
      if (uri.endsWith('.dx') && parentOf(uri) === parent) names.push(projectPath(Utils.basename(URI.parse(uri))))
    }
    names.sort()
    const units = names.reduce((total, name) => total + name.length + 32, parent.length + 64)
    if (units <= this.remaining) {
      this.remaining -= units
      this.directories.set(parent, names)
    }
    return names
  }

  async read(uri: string, path: string, load: () => Promise<Source>) {
    const prior = this.values.get(uri)
    if (prior) return prior.source
    const source = await load()
    const units = uri.length + path.length + 64 + ('content' in source ? source.content.length : source.error.length)
    if (units <= this.remaining) {
      this.remaining -= units
      this.values.set(uri, {path, source})
    } else if (this.operation) throw new InputLimitError('Open a smaller folder to ' + this.operation)
    return source
  }
}

interface Outline {
  items: {kind: string, name: string, range: Range}[]
  units: number
}

interface Checked {
  calls?: Edge[]
  occurrences?: {name: string, definition: string, hits: Hit[]}
  checked?: Report & {stamp: symbol, context: ReturnType<Prepared['context']>}
}

interface Indexed extends Checked {
  source: string
  dependencies: Set<string>
  units: number
}

function parentOf(uri: string) {
  return uri.slice(0, uri.lastIndexOf('/') + 1)
}

// A new .dx file can supply a caller even when that path has never been read.
function dependsOn(inputs: Set<string> | undefined, uri: string) {
  return inputs?.has(uri) || (uri.endsWith('.dx') && inputs?.has(parentOf(uri)))
}

function within(uri: URI, root: URI) {
  return uri.scheme === root.scheme && uri.authority === root.authority &&
    uri.path.startsWith(root.path.replace(/\/$/, '') + '/')
}

function relative(uri: URI, root?: URI) {
  return root ? uri.path.slice(root.path.replace(/\/$/, '').length + 1) : Utils.basename(uri)
}

function entry(uri: URI, root?: URI) {
  const name = relative(uri, root)
  return name.endsWith('.dx') ? projectPath(name) : 'untitled.dx'
}

/** Resolves editor overlays, compiler-requested dependencies and workspace search candidates. */
export class Project {
  /** Enables binding warnings for live and workspace checks together. */
  unusedLocals = false
  /** Checks units and repeated encodings in the same pass as binding warnings. */
  flow = false
  /** Enables trace links for clients that support related diagnostic locations. */
  relatedInformation = false

  /** Applies only explicit boolean settings and indicates whether diagnostics need refreshing. */
  configure(lint?: {unusedLocals?: boolean, flow?: boolean}) {
    const unused = typeof lint?.unusedLocals === 'boolean' ? lint.unusedLocals : this.unusedLocals
    const flow = typeof lint?.flow === 'boolean' ? lint.flow : this.flow
    if (this.unusedLocals === unused && this.flow === flow) return false
    this.unusedLocals = unused
    this.flow = flow
    return true
  }

  readonly open = new Map<string, Buffer>()
  readonly roots = new Map<string, URI>()
  private readonly dependencies = new Map<string, Set<string>>()
  private readonly prepared = new Map<string, Promise<Prepared & {dependencies: ReadonlySet<string>}>>()
  private readonly versions = new Map<string, number>()
  private readonly index = new Map<string, Indexed>()
  private indexUnits = 0
  private checkedInputs?: Inputs
  private readonly outlines = new Map<string, Outline>()
  private outlineUnits = 0
  private readonly modules = new Map<string, string>()
  private revision = 0
  private nextSelection = 0
  private selection?: TestSelection

  constructor(readonly engine: Language, private readonly files: Files, public trusted: boolean,
      private readonly standardRoot = URI.from({scheme: 'dx-std', path: '/'})) {
    for (const path of engine.standard.keys()) this.modules.set(Utils.joinPath(standardRoot, path).toString(), path)
  }

  /** Recognizes only installed standard sources, even when the server lives inside a workspace. */
  standardPath(uri: string) {
    return this.modules.get(uri)
  }

  /** Invalidates open buffers and indexed callers that used a changed or previously missing input. */
  invalidate(changed?: string) {
    const affected: Buffer[] = []
    this.revision++
    this.selection = undefined
    if (changed) {
      this.checkedInputs?.values.delete(changed)
      for (const [uri, entry] of this.index) {
        if (uri !== changed && !dependsOn(entry.dependencies, changed)) continue
        this.indexUnits -= entry.units
        this.index.delete(uri)
      }
      // Top-level declarations only depend on the file containing them.
      this.outlineUnits -= this.outlines.get(changed)?.units ?? 0
      this.outlines.delete(changed)
    } else {
      this.index.clear()
      this.indexUnits = 0
      this.checkedInputs = undefined
      this.outlineUnits = 0
      this.outlines.clear()
    }
    for (const [uri, document] of this.open) {
      if (changed && uri !== changed && !dependsOn(this.dependencies.get(uri), changed)) continue
      this.prepared.delete(uri)
      this.dependencies.delete(uri)
      this.versions.set(uri, this.revision)
      affected.push(document)
    }
    return affected
  }

  /** Releases a closed overlay and restores the on-disk version for its consumers. */
  close(uri: string) {
    this.open.delete(uri)
    this.prepared.delete(uri)
    this.dependencies.delete(uri)
    this.versions.delete(uri)
    return this.invalidate(uri)
  }

  /** Returns a revision identity that changes when the entry or an input changes. */
  version(uri: string) {
    return this.versions.get(uri) ?? this.revision
  }

  /** Selects the innermost granted workspace folder. */
  root(uri: string) {
    if (!this.trusted || this.standardPath(uri)) return
    const path = URI.parse(uri)
    let best: URI | undefined
    for (const root of this.roots.values()) {
      if (within(path, root) && (!best || root.path.length > best.path.length)) best = root
    }
    return best
  }

  /** Maps a compiler path to a project URI or to the bundled standard library. */
  target(document: Buffer, path: string) {
    if (path.startsWith('std/')) return Utils.joinPath(this.standardRoot, projectPath(path)).toString()
    const root = this.root(document.uri)
    return root ? Utils.joinPath(root, projectPath(path)).toString() : document.uri
  }

  private async read(root: URI | undefined, file: string, dependencies?: Set<string>, inputs?: Inputs): Promise<Source> {
    if (!root) return {error: file === 'lib.dx' ? 'not found' : 'open a trusted workspace folder to resolve project imports'}
    const path = projectPath(file)
    const uri = Utils.joinPath(root, path).toString()
    dependencies?.add(uri)
    const overlay = this.open.get(uri)
    const load = () => this.files.read(root.toString(), path)
    const source = overlay ? {content: overlay.getText()} : inputs ? await inputs.read(uri, path, load) : await load()
    if ('content' in source && source.content.length > maxSource) return {error: 'source exceeds the editor size limit'}
    return source
  }

  // Workspace checks and renames already have a complete list, including unsaved files.
  private async callers(root: URI, directory: string, dependencies: Set<string>, inputs?: Inputs) {
    const parent = (directory ? Utils.joinPath(root, directory) : root).toString().replace(/\/$/, '') + '/'
    dependencies.add(parent)
    if (inputs?.entries) return inputs.children(parent)
    const names = new Set<string>()
    for (const name of await this.files.list(root.toString(), directory)) {
      if (!name.includes('/') && name.endsWith('.dx') && isProjectPath(name)) names.add(projectPath(name))
    }
    for (const uri of this.open.keys()) {
      if (uri.endsWith('.dx') && parentOf(uri) === parent && this.root(uri) === root) {
        const name = Utils.basename(URI.parse(uri))
        if (isProjectPath(name)) names.add(name)
      }
    }
    return [...names].sort()
  }

  /** Opens a protocol document with a matching dX index. */
  buffer(item: TextDocumentItem) {
    if (item.text.length > maxSource) throw new Error('The file exceeds the dX editor size limit')
    return this.engine.documents.open(item)
  }

  /** Loads an unopened caller or a target while respecting the current folder grant. */
  async file(uri: string, containing?: string, inputs?: Inputs) {
    const open = this.open.get(uri)
    if (open) return open
    const name = URI.parse(uri)
    const root = this.root(uri)
    const module = this.standardPath(uri)
    const source = module ? {content: this.engine.standard.get(module)} :
      await this.read(root, entry(name, root), undefined, inputs)
    if ('content' in source && source.content !== undefined && (!containing || source.content.includes(containing))) {
      return this.buffer({uri, text: source.content, languageId: 'dx', version: 0})
    }
  }

  /** Resolves the graph lazily and shares a bounded number of prepared open buffers. */
  prepare(document: Buffer, source?: string, inputs?: Inputs) {
    const uri = document.uri
    const live = this.open.get(uri) === document
    const reuse = source === undefined && live
    const current = reuse && this.prepared.get(uri)
    if (current) return current
    const root = this.root(uri)
    // Repaired buffers share dependency invalidation with every other query for this revision.
    const dependencies = (live && this.dependencies.get(uri)) || new Set<string>()
    if (live) this.dependencies.set(uri, dependencies)
    const bundled = this.standardPath(uri)
    const input = {
      uri, entry: bundled ?? entry(URI.parse(uri), root), bundled: !!bundled,
      stamp: this.version(uri), source: source ?? document.getText()
    }
    // A navigation request may reuse a graph first loaded for diagnostics.
    const pending = this.engine.prepare(input, path => this.read(root, path, dependencies, inputs),
      root && (directory => this.callers(root, directory, dependencies, inputs)))
      .then(compiler => ({...compiler, dependencies}))
    if (reuse) {
      this.prepared.set(uri, pending)
      if (this.prepared.size > 4) this.prepared.delete(this.prepared.keys().next().value!)
      void pending.catch(() => { if (this.prepared.get(uri) === pending) this.prepared.delete(uri) })
    }
    return pending
  }

  /** Uses the suite's imports only for positions in marked code. */
  prepareAt(file: Buffer, at: number) {
    return this.prepare(file, this.engine.testSource(file.getText(), at))
  }

  /** Guards a workspace query and its cached results across asynchronous reads. */
  checkpoint(token: CancellationToken) {
    const revision = this.revision
    return () => {
      if (token.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled')
      if (revision !== this.revision) throw new ResponseError(LSPErrorCodes.ContentModified, 'The workspace changed')
    }
  }

  private saved(file: Buffer) {
    const entry = this.index.get(file.uri)
    return entry?.source === file.getText() ? entry : undefined
  }

  private remember(file: Buffer, inputs: ReadonlySet<string>, update: Checked) {
    // Keep one reference query and one edge list per source, without retaining compiler graphs.
    const source = file.getText()
    const prior = this.saved(file)
    const {calls, occurrences, checked} = {...prior, ...update}
    const problem = checked?.error
    const dependencies = new Set(prior?.dependencies)
    for (const uri of inputs) dependencies.add(uri)
    let units = source.length + file.uri.length + 128 +
      (calls?.reduce((n, e) => n + e.path.length + 64, 0) ?? 0) +
      (occurrences ? occurrences.name.length + occurrences.definition.length + 32 * occurrences.hits.length : 0) +
      (problem ? problem.message.length + (problem.target?.path.length ?? 0) + 64 : 0) +
      (checked?.warningUnits ?? 0) +
      (checked?.context.modules.reduce((n, name) => n + name.length + 32, 0) ?? 0)
    for (const uri of dependencies) units += uri.length + 32
    const next = this.indexUnits - (this.index.get(file.uri)?.units ?? 0) + units
    // Allow one full compiler project under the same source budget as the editor.
    if (next <= budget) {
      this.index.set(file.uri, {source, units, calls, occurrences, checked, dependencies})
      this.indexUnits = next
    }
  }

  // Only the leading comment marker changes on an exposed line.
  private mergeExamples<T extends {start: number}>(file: Buffer, expanded: string, ordinary: T[], extra: T[]) {
    const source = file.getText()
    for (const item of extra) {
      const start = item.start - file.positionAt(item.start).character
      if (source.slice(start, item.start) !== expanded.slice(start, item.start)) ordinary.push(item)
    }
    return ordinary
  }

  /** Preserves ordinary callers even while an example contains a syntax error. */
  callSymbols(file: Buffer) {
    const source = file.getText()
    const ordinary = this.engine.symbols(source)
    const expanded = this.engine.testSource(source)
    return expanded === undefined ? ordinary : this.mergeExamples(file, expanded, ordinary, this.engine.symbols(expanded))
  }

  // Keep results from the ordinary graph even when an example is incomplete.
  private async sites<T extends {start: number}>(file: Buffer, check: () => void, query: (entry: Prepared) => T[]) {
    const compiler = await this.prepare(file)
    check()
    const sites = query(compiler)
    const source = file.getText()
    const expanded = this.engine.testSource(source)
    if (expanded === undefined) return {sites, dependencies: compiler.dependencies}
    try {
      const suite = await this.prepare(file, expanded)
      check()
      const examples = query(suite)
      const dependencies = new Set([...compiler.dependencies, ...suite.dependencies])
      return {sites: this.mergeExamples(file, expanded, sites, examples), dependencies}
    } catch {
      check()
      // Leave this partial result out of the cache so that the next request can retry the example.
      return {sites}
    }
  }

  /** Checks occurrences against the definition path and position even when two libraries export the same name. */
  async occurrences(file: Buffer, name: string, definition: string, check: () => void) {
    check()
    const prior = this.saved(file)?.occurrences
    if (prior?.name === name && prior.definition === definition) return prior.hits
    const {sites: hits, dependencies} = await this.sites(file, check, entry => entry.occurrences(name, definition))
    hits.sort((a, b) => a.start - b.start)
    if (dependencies) this.remember(file, dependencies, {occurrences: {name, definition, hits}})
    return hits
  }

  /** Collects insertions from checked calls and marked examples in the visible range. */
  async argumentHints(file: Buffer, start: number, end: number, literals: boolean, check: () => void) {
    check()
    if (start >= end) return []
    const {sites} = await this.sites(file, check, entry => entry.argumentHints(start, end, literals))
    return sites.sort((a, b) => a.start - b.start)
  }

  /** Retains checked edges until the entry or one of its inputs changes. */
  async calls(file: Buffer, check: () => void) {
    check()
    const prior = this.saved(file)?.calls
    if (prior) return prior
    const {sites: calls, dependencies} = await this.sites(file, check, entry => entry.calls())
    calls.sort((a, b) => a.start - b.start)
    if (dependencies) this.remember(file, dependencies, {calls})
    return calls
  }

  /** Retains both checked errors and unreadable entries until their inputs change. */
  hasCheck(uri: string) {
    const source = this.checkedInputs?.values.get(uri)?.source
    return this.index.get(uri)?.checked !== undefined || (source !== undefined && 'error' in source)
  }

  // Clients can miss a file notification and some stdio clients never send one.
  private async unchanged(file: Buffer, prior: Indexed, inputs: Inputs, check: () => void) {
    const before = this.checkedInputs
    if (!before || before.stamp !== prior.checked?.stamp) return false
    const root = this.root(file.uri)
    for (const uri of prior.dependencies) {
      if (this.open.has(uri)) continue
      if (uri.endsWith('/')) {
        const saved = before.directories.get(uri)
        const current = inputs.children(uri)
        if (!saved || current.length !== saved.length || current.some((name, i) => name !== saved[i])) return false
        continue
      }
      const saved = before.values.get(uri)
      if (!saved) return false
      const source = await this.read(root, saved.path, undefined, inputs)
      check()
      if ('content' in source ? !('content' in saved.source) || saved.source.content !== source.content :
          !('error' in saved.source) || saved.source.error !== source.error) return false
    }
    return true
  }

  /** Chooses one compiler pass for both live and workspace diagnostics. */
  diagnostics(file: Buffer, compiler: Prepared, scan?: Ref, metadata?: boolean): Report {
    if ((this.unusedLocals || this.flow) && !(metadata ?? compiler.context().metadata)) {
      const resolve = this.relatedInformation ? (path: string) => this.target(file, path) : undefined
      return compiler.lint(file, scan, this.unusedLocals, this.flow, resolve)
    }
    return {error: compiler.problem(scan), warnings: []}
  }

  private async diagnose(file: Buffer, check: () => void, inputs: Inputs, scan?: Ref) {
    check()
    const prior = this.saved(file)
    if (prior?.checked && await this.unchanged(file, prior, inputs, check)) {
      check()
      prior.checked.stamp = inputs.stamp
      return prior.checked
    }
    check()
    const current = this.index.get(file.uri)
    if (current) {
      this.index.delete(file.uri)
      this.indexUnits -= current.units
    }
    this.prepared.delete(file.uri)
    const compiler = await this.prepare(file, undefined, inputs)
    check()
    const context = compiler.context()
    const checked = {stamp: inputs.stamp, ...this.diagnostics(file, compiler, scan, context.metadata), context}
    this.remember(file, compiler.dependencies, {checked})
    return checked
  }

  // A file can exist under a name that no dX import or command accepts.
  private named(uri: string) {
    return isProjectPath(relative(URI.parse(uri), this.root(uri)))
  }

  // Directories that the host could not read join the unchecked names with a final slash.
  private async collect(uris: Set<string>, roots: URI[], check: () => void, unchecked?: Set<string>) {
    for (const folder of roots) {
      check()
      for (const path of await this.files.list(folder.toString())) {
        if (!path.endsWith('.dx') && !path.endsWith('/')) continue
        const uri = Utils.joinPath(folder, path).toString()
        if (this.root(uri) === folder) (path.endsWith('.dx') && isProjectPath(path) ? uris : unchecked)?.add(uri)
      }
    }
    check()
  }

  private async *batches(uris: Set<string>, roots: URI[], check: () => void, unchecked?: Set<string>) {
    await this.collect(uris, roots, check, unchecked)
    const inputs = [...uris]
    for (let i = 0; i < inputs.length; i += batchSize) {
      check()
      yield inputs.slice(i, i + batchSize)
    }
    check()
  }

  // A closed source or an absent manifest can change before the editor sends a notification.
  private async verifyInputs(root: URI, reads: SavedInput[], check: () => void, changed: () => Error) {
    for (let i = 0; i < reads.length; i += batchSize) {
      const batch = reads.slice(i, i + batchSize)
      const actual = await Promise.all(batch.map(({path}) => this.read(root, path)))
      check()
      for (const [j, {source}] of batch.entries()) {
        const next = actual[j]
        if ('content' in source ? !('content' in next) || source.content !== next.content :
            !('error' in next) || source.error !== next.error) throw changed()
      }
    }
  }

  private async testFiles(root: URI, inline: boolean, check: () => void) {
    const uris = new Set([...this.open.keys()].filter(uri => this.root(uri) === root && this.named(uri)))
    await this.collect(uris, [root], check)
    const suites = []
    for (const uri of uris) {
      if (!uri.endsWith(inline ? '.dx' : '.test.dx')) continue
      const parts = entry(URI.parse(uri), root).split('/')
      if (parts.some(p => p.startsWith('.') || skipped.includes(p))) continue
      // The CLI sorts siblings by name and descends into each directory before its next sibling.
      suites.push({uri, key: parts.join('\0')})
    }
    suites.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    return suites.map(s => s.uri)
  }

  /** Resolves test callers of an open input without opening their documents or compiling bodies. */
  async affectedTests(document: Buffer, token: CancellationToken, inline: boolean): Promise<AffectedTests> {
    const root = this.root(document.uri)
    if (!root) throw new Error('Open a dX file in a trusted workspace folder to find affected tests')
    const target = entry(URI.parse(document.uri), root)
    const current = this.checkpoint(token)
    const id = ++this.nextSelection
    const check = () => {
      current()
      if (id !== this.nextSelection) throw new ResponseError(LSPErrorCodes.ContentModified, 'The test selection changed')
    }
    this.selection = undefined
    const paths = await this.testFiles(root, inline, check)
    const inputs = new Inputs('select affected dX tests', testScanBudget)
    const modules: TestSelection['modules'] = new Map()
    const suites: AffectedTests['suites'] = []
    let last = Date.now()
    for (const uri of paths) {
      check()
      const file = await this.file(uri, undefined, inputs)
      check()
      const path = entry(URI.parse(uri), root)
      if (!file) throw new Error('Could not read test suite ' + path)
      const reads = new Set([uri])
      const result = await this.engine.affected(
        {uri, entry: path, stamp: this.version(uri), source: file.getText()}, target,
        name => {
          check()
          return this.read(root, name, reads, inputs)
        })
      check()
      if (result.tests.length) {
        // Open buffers are covered by the revision guard and closed inputs require a fresh read.
        const saved = [...reads].filter(key => !this.open.has(key)).map(key => inputs.values.get(key)!)
        modules.set(uri, {entry: path, files: result.files, reads: saved})
        suites.push({uri, tests: result.tests.map(test => ({...test,
          range: {start: file.positionAt(test.start), end: file.positionAt(test.end)}
        }))})
      }
      if (Date.now() - last >= yieldInterval) {
        await new Promise(resolve => setTimeout(resolve, 0))
        last = Date.now()
      }
    }
    await new Promise(resolve => setTimeout(resolve, 0))
    check()
    if (suites.length) {
      this.selection = {id, root, modules, pending: {inline, suites: paths, reads: [...inputs.values.values()]}}
    }
    return {selection: id, suites}
  }

  /** Supplies the exact files used to select this suite or rejects a stale selection. */
  async selectedTests(id: number, uri: string, token: CancellationToken) {
    const selected = this.selection
    const module = selected?.modules.get(uri)
    const stale = () => new ResponseError(LSPErrorCodes.ContentModified, 'The affected tests changed. Select them again.')
    if (!selected || selected.id !== id || !module || this.root(uri) !== selected.root) throw stale()
    const changed = () => {
      if (this.selection === selected) this.selection = undefined
      return stale()
    }
    const current = this.checkpoint(token)
    const check = () => {
      current()
      if (this.selection !== selected) throw stale()
    }
    check()
    // Before the first compile, a formerly unrelated suite may have become a caller.
    const pending = selected.pending
    if (pending) {
      const paths = await this.testFiles(selected.root, pending.inline, check)
      if (paths.length !== pending.suites.length || paths.some((path, i) => path !== pending.suites[i])) throw changed()
    }
    await this.verifyInputs(selected.root, pending?.reads ?? module.reads, check, changed)
    check()
    return {entry: module.entry, files: module.files, owner: selected, complete() {
      check()
      selected.pending = undefined
    }}
  }

  private async renameFiles(root: URI, check: () => void) {
    const files = new Set<string>()
    const unchecked = new Set<string>()
    await this.collect(files, [root], check, unchecked)
    for (const uri of this.open.keys()) {
      if (files.has(uri) || this.root(uri) !== root || !uri.endsWith('.dx')) continue
      const path = relative(URI.parse(uri), root)
      if (path.split('/').some(part => skipped.includes(part))) continue
      if (!isProjectPath(path)) {
        unchecked.add(uri)
        continue
      }
      // Include a new unsaved file only if the host confirms that it has no disk entry.
      const disk = await this.files.read(root.toString(), path)
      check()
      if (!('error' in disk) || disk.error !== 'not found') throw new Error('Cannot verify workspace file ' + path)
      files.add(uri)
    }
    // Either kind could still hold a call, so a complete rename cannot leave it out.
    const [refused] = unchecked
    if (refused) {
      const why = refused.endsWith('/') ? 'the directory cannot be read' : 'its name is not a valid dX project path'
      throw new Error('Cannot check ' + relative(URI.parse(refused), root) + ' because ' + why)
    }
    return [...files].sort()
  }

  /** Checks every entry in one trusted folder and returns the exact reviewed documents for a versioned edit. */
  async renameInProject(document: Buffer, at: number, name: string, token: CancellationToken,
      monitor: (large: boolean) => Promise<RenameProgress>) {
    const current = this.checkpoint(token)
    const root = this.root(document.uri)
    if (!root) throw new Error('Open a trusted workspace folder to rename a dX function or parameter')
    if ([...this.roots.values()].some(other => other !== root && (within(other, root) || within(root, other)))) {
      throw new Error('Open a single folder to rename across overlapping dX workspace roots')
    }
    const uris = await this.renameFiles(root, current)
    if (!uris.includes(document.uri)) throw new Error('Rename must start inside the project source files')
    const progress = await monitor(uris.length > batchSize)
    const check = () => {
      current()
      if (progress.token?.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled')
    }
    progress.begin('Checking dX rename', undefined, undefined, true)
    try {
      check()
      return await this.renameEntries(document, at, name, root, uris, check, progress)
    } finally {
      progress.done()
    }
  }

  private async renameEntries(document: Buffer, at: number, name: string, root: URI, uris: string[],
      check: () => void, progress: WorkDoneProgressReporter) {
    const inputs = new Inputs('rename a dX function or parameter')
    inputs.entries = uris
    // A previous navigation request may predate an unwatched change to a closed file.
    const before = await this.prepare(document, document.getText(), inputs)
    check()
    const example = this.engine.testSource(document.getText(), at)
    const anchor = example === undefined ? before : await this.prepare(document, example, inputs)
    check()
    const plan = anchor.beginRename(at, name)
    await before.visitRename(plan)
    check()
    let last = Date.now()
    for (let i = 0; i < uris.length; i += batchSize) {
      const batch = await Promise.all(uris.slice(i, i + batchSize).map(uri => this.file(uri, undefined, inputs)))
      for (const [j, file] of batch.entries()) {
        check()
        if (!file) throw new Error('Could not check ' + uris[i + j])
        if (document !== file) {
          const next = await this.prepare(file, file.getText(), inputs)
          check()
          await next.visitRename(plan)
          check()
        }
        // Give cancellation and file notifications a turn even in a batch of expensive graphs.
        if (j + 1 === batch.length || Date.now() - last >= yieldInterval) {
          progress.report((i + j + 1) + ' of ' + uris.length + (uris.length === 1 ? ' file' : ' files'))
          await new Promise(resolve => setTimeout(resolve, 0))
          check()
          last = Date.now()
        }
      }
    }
    const preview = this.engine.finishRename(plan)
    progress.report('Verifying workspace inputs')
    const changed = () => new ResponseError(LSPErrorCodes.ContentModified, 'The project changed during rename')
    const latest = await this.renameFiles(root, check)
    if (latest.length !== uris.length || latest.some((uri, i) => uri !== uris[i])) throw changed()
    await this.verifyInputs(root, [...inputs.values.values()], check, changed)
    const files = await Promise.all(preview.files.map(async ({path, spans}) => {
      const uri = Utils.joinPath(root, projectPath(path)).toString()
      const file = await this.file(uri, undefined, inputs)
      if (!file || !uris.includes(uri)) throw changed()
      const source = file.getText()
      if (spans.some(([start, end]) => source.slice(start, end) !== preview.original)) throw changed()
      return {file, spans, opened: this.open.has(uri)}
    }))
    check()
    return {...preview, files}
  }

  /** Checks source entries and unsaved overlays without retaining closed compiler graphs or running tests. */
  async *checks(check: () => void) {
    if (!this.trusted) throw new Error('Trust this workspace before checking project files')
    if (!this.roots.size) throw new Error('Open a workspace folder to check dX files')
    const uris = new Set<string>()
    const unchecked = new Set<string>()
    for (const uri of this.open.keys()) if (this.root(uri)) (this.named(uri) ? uris : unchecked).add(uri)
    const inputs = new Inputs()
    inputs.entries = uris
    // Keep at most one folder's checks alive and discard them on cancellation or completion.
    let folder: URI | undefined
    let scan: Ref | undefined
    let last = Date.now()
    for await (const paths of this.batches(uris, [...this.roots.values()], check, unchecked)) {
      const sources = paths.filter(uri => uri.endsWith('.dx'))
      const batch = await Promise.all(sources.map(uri => this.file(uri, undefined, inputs)))
      for (const [i, file] of batch.entries()) {
        // A single large graph can take longer than a batch of cached files.
        if (Date.now() - last >= yieldInterval) {
          await new Promise(resolve => setTimeout(resolve, 0))
          last = Date.now()
        }
        check()
        const uri = sources[i]
        if (!file) {
          const source = inputs.values.get(uri)?.source
          const why = source && 'error' in source ? ' (' + source.error + ')' : ''
          yield {uri, skipped: 'Could not read this file for the dX workspace check' + why}
          continue
        }
        try {
          const root = this.root(uri)
          if (root !== folder) {
            folder = root
            scan = root && this.engine.beginCheck()
          }
          const {error, warnings, annotation, context} = await this.diagnose(file, check, inputs, scan)
          yield {uri, file, error, warnings, annotation, context}
        } catch (reason) {
          check()
          if (!(reason instanceof InputLimitError)) throw reason
          yield {uri, skipped: reason.message}
        }
      }
    }
    for (const uri of unchecked) {
      if (uri.endsWith('/')) yield {uri: uri.slice(0, -1), skipped: 'Could not read this directory for the dX workspace check'}
      if (uri.endsWith('.dx')) yield {uri, skipped: 'Rename this file to check it. Its name is not a valid dX project path'}
    }
    // Process edits and cancellation queued during the last file before publishing results.
    await new Promise(resolve => setTimeout(resolve, 0))
    check()
    inputs.entries = undefined
    this.checkedInputs = inputs
  }

  private async outline(uri: string, check: () => void) {
    const prior = this.outlines.get(uri)
    if (prior) return prior.items
    const file = await this.file(uri)
    check()
    if (!file) return []
    const items = this.engine.symbols(file.getText()).filter(s => s.kind !== 'import').map(s => ({
      name: s.name, kind: s.kind, range: {start: file.positionAt(s.at), end: file.positionAt(s.to)}
    }))
    const units = items.reduce((n, s) => n + s.name.length + 128, uri.length + 64)
    if (!this.outlines.has(uri) && this.outlineUnits + units <= 4 * 1024 * 1024) {
      this.outlines.set(uri, {items, units})
      this.outlineUnits += units
    }
    return items
  }

  private async scanPackages(root: URI, check: () => void, limit: {units: number},
    query?: PackageQuery) {
    check()
    const dirs = new Set<string>()
    const add = (path: string) => {
      if ((path !== 'lib.dx' && !path.endsWith('/lib.dx')) || !isProjectPath(path)) return
      const file = projectPath(path)
      if (this.root(Utils.joinPath(root, file).toString()) !== root) return
      dirs.add(file === 'lib.dx' ? '.' : file.slice(0, -'/lib.dx'.length))
      if (dirs.size > searchLimit) throw new Error('Open a smaller folder to find dX packages')
    }
    const files = await this.files.list(root.toString(), undefined, true)
    check()
    for (const path of files) add(path)
    for (const uri of this.open.keys()) {
      if (this.root(uri) === root && URI.parse(uri).path.endsWith('/lib.dx')) add(relative(URI.parse(uri), root))
    }
    check()
    const packages = await this.engine.packages([...dirs].sort(), batchSize, async path => {
      check()
      const source = await this.read(root, path)
      check()
      if ('error' in source) {
        if (source.error === 'cannot read a symbolic link') return ''
        throw new Error(path + ': ' + source.error)
      }
      limit.units -= path.length + source.content.length
      if (limit.units < 0) throw new Error('Package declarations exceed the editor size limit')
      return source.content
    }, query)
    check()
    return packages
  }

  /** Discovers packages from reachable manifests and open overlays without reading package sources. */
  async packages(token: CancellationToken) {
    if (!this.trusted || !this.roots.size) throw new Error('Open a trusted folder to find dX packages')
    const check = this.checkpoint(token)
    const found: WorkspacePackage[] = []
    const limit = {units: budget}
    for (const root of this.roots.values()) {
      const packages = await this.scanPackages(root, check, limit)
      for (const item of packages) {
        const uri = Utils.joinPath(root, item.directory, 'lib.dx').toString()
        found.push({...item, uri})
      }
    }
    return found
  }

  /** Looks up a local dependency by its owning folder and resolved manifest path. */
  async packageLocations(file: Buffer, at: number, mode: 'definition' | 'references' | 'all', token: CancellationToken) {
    if (!file.uri.endsWith('/lib.dx') || !this.trusted) return
    const root = this.root(file.uri)
    if (!root) return
    const path = entry(URI.parse(file.uri), root)
    const sites = this.engine.packageSites(path, file.getText())
    if (!sites) return
    const hit = (span: Hit) => span.start <= at && at < span.end
    const target = hit(sites.name) ? path : sites.uses.find(use => hit(use.nickname) || hit(use.path))?.target
    if (!target) return []
    const uri = Utils.joinPath(root, projectPath(target)).toString()
    if (this.root(uri) !== root) return []
    const check = this.checkpoint(token)
    const provider = target === path ? file : await this.file(uri)
    check()
    if (!provider) return []
    const declaration = target === path ? sites : this.engine.packageSites(target, provider.getText())
    if (!declaration) return []
    const results: {file: Buffer, hit: Hit}[] = []
    if (mode !== 'references') results.push({file: provider, hit: declaration.name})
    if (mode === 'definition') return results
    const clients = new Map<string, {text: string, hits: Hit[]}>()
    await this.scanPackages(root, check, {units: budget}, {
      target, visit: (name, text, hits) => clients.set(name, {text, hits})
    })
    for (const name of [...clients.keys()].sort()) {
      const client = clients.get(name)!
      const uri = Utils.joinPath(root, name).toString()
      const source = this.open.get(uri) ?? this.buffer({uri, languageId: 'dx', version: 0, text: client.text})
      for (const hit of client.hits) results.push({file: source, hit})
    }
    return results
  }

  /** Lists top-level declarations in trusted workspace folders, including unopened modules. */
  async *symbols(query: string, token: CancellationToken) {
    if (!this.trusted) return
    const check = this.checkpoint(token)
    const needle = query.toLowerCase()
    const uris = new Set([...this.open.keys()].filter(uri => this.root(uri) && this.named(uri)))
    for await (const paths of this.batches(uris, [...this.roots.values()], check)) {
      const outlines = await Promise.all(paths.map(uri => this.outline(uri, check)))
      check()
      for (const [i, items] of outlines.entries()) {
        for (const {name, kind, range} of items) {
          if (name.toLowerCase().includes(needle)) yield {name, kind, location: {uri: paths[i], range}}
        }
      }
    }
  }

  /** Searches only on explicit navigation and checks each candidate with its own compiler graph. */
  async *candidates(document: Buffer, name: string, token: CancellationToken, owner: string, qualified = true) {
    const check = this.checkpoint(token)
    const root = this.root(document.uri)
    const standard = this.standardPath(owner)
    const roots = standard && this.trusted ? [...this.roots.values()] : root ? [root] : []
    // An explicit definition can live in a fetched package or in the bundled standard library.
    const uris = new Set([document.uri, owner])
    if (root || (standard && this.trusted)) {
      for (const uri of this.open.keys()) {
        if (this.named(uri) && (standard ? !this.standardPath(uri) : this.root(uri) === root)) uris.add(uri)
      }
    }
    for await (const paths of this.batches(uris, roots, check)) {
      const batch = await Promise.all(paths.map(uri => this.file(uri, name)))
      for (const file of batch) {
        check()
        if (!file || !file.getText().includes(name)) continue
        const source = file.getText()
        const external = qualified && file.uri !== owner
        if (this.engine.mentions(source, name, external)) yield file
        else {
          const examples = this.engine.testSource(source)
          if (examples && this.engine.mentions(examples, name, external)) yield file
        }
      }
    }
  }
}
