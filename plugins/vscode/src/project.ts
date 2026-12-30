import {URI, Utils} from 'vscode-uri'
import {LSPErrorCodes, ResponseError, type CancellationToken, type TextDocumentItem} from 'vscode-languageserver'
import type {Buffer} from './document'
import type {Language, Prepared} from './engine'
import type {Files, Source} from './protocol'
import {projectPath} from './bridge'

const maxSource = 2 * 1024 * 1024

function within(uri: URI, root: URI) {
  return uri.scheme === root.scheme && uri.authority === root.authority &&
    uri.path.startsWith(root.path.replace(/\/$/, '') + '/')
}

function entry(uri: URI, root?: URI) {
  const name = root ? uri.path.slice(root.path.replace(/\/$/, '').length + 1) : Utils.basename(uri)
  return name.endsWith('.dx') ? projectPath(name) : 'untitled.dx'
}

/** Resolves editor overlays, compiler-requested dependencies and workspace search candidates. */
export class Project {
  readonly open = new Map<string, Buffer>()
  readonly roots = new Map<string, URI>()
  private readonly dependencies = new Map<string, Set<string>>()
  private readonly prepared = new Map<string, Promise<Prepared>>()
  private readonly versions = new Map<string, number>()
  private revision = 0

  constructor(readonly engine: Language, private readonly files: Files, public trusted: boolean) {}

  /** Invalidates open inputs that used a changed or previously missing dependency. */
  invalidate(changed?: string) {
    const affected: Buffer[] = []
    this.revision++
    for (const [uri, document] of this.open) {
      if (changed && uri !== changed && !this.dependencies.get(uri)?.has(changed)) continue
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
    if (!this.trusted) return
    const path = URI.parse(uri)
    let best: URI | undefined
    for (const root of this.roots.values()) {
      if (within(path, root) && (!best || root.path.length > best.path.length)) best = root
    }
    return best
  }

  /** Maps a compiler path to a project URI or to the bundled standard library. */
  target(document: Buffer, path: string) {
    if (path.startsWith('std/')) return URI.from({scheme: 'dx-std', path: '/' + projectPath(path)}).toString()
    const root = this.root(document.uri)
    return root ? Utils.joinPath(root, projectPath(path)).toString() : document.uri
  }

  private async read(root: URI | undefined, file: string, dependencies?: Set<string>): Promise<Source> {
    if (!root) return {error: 'open a trusted workspace folder to resolve project imports'}
    const path = projectPath(file)
    const uri = Utils.joinPath(root, path).toString()
    dependencies?.add(uri)
    const overlay = this.open.get(uri)
    const source = overlay ? {content: overlay.getText()} : await this.files.read(root.toString(), path)
    if ('content' in source && source.content.length > maxSource) return {error: 'source exceeds the editor size limit'}
    return source
  }

  /** Opens a protocol document with a matching dX index. */
  buffer(item: TextDocumentItem) {
    if (item.text.length > maxSource) throw new Error('The file exceeds the dX editor size limit')
    return this.engine.documents.open(item)
  }

  /** Loads an unopened caller or a target while respecting the current folder grant. */
  async file(uri: string, containing?: string) {
    const open = this.open.get(uri)
    if (open) return open
    const name = URI.parse(uri)
    const root = this.root(uri)
    const source = name.scheme === 'dx-std' ? {content: this.engine.standard.get(name.path.slice(1))} :
      await this.read(root, entry(name, root))
    if ('content' in source && source.content !== undefined && (!containing || source.content.includes(containing))) {
      return this.buffer({uri, text: source.content, languageId: 'dx', version: 0})
    }
  }

  /** Resolves the graph lazily and shares a bounded number of prepared open buffers. */
  prepare(document: Buffer, source?: string) {
    const uri = document.uri
    const live = this.open.get(uri) === document
    const reuse = source === undefined && live
    const current = reuse && this.prepared.get(uri)
    if (current) return current
    const root = this.root(uri)
    // Repaired buffers share dependency invalidation with every other query for this revision.
    const dependencies = (live && this.dependencies.get(uri)) || new Set<string>()
    if (live) this.dependencies.set(uri, dependencies)
    const input = {
      uri, entry: entry(URI.parse(uri), root), stamp: this.version(uri), source: source ?? document.getText()
    }
    const pending = this.engine.prepare(input, path => this.read(root, path, dependencies))
    if (reuse) {
      this.prepared.set(uri, pending)
      if (this.prepared.size > 4) this.prepared.delete(this.prepared.keys().next().value!)
      void pending.catch(() => { if (this.prepared.get(uri) === pending) this.prepared.delete(uri) })
    }
    return pending
  }

  /** Searches only on explicit navigation and checks each candidate with its own compiler graph. */
  async *candidates(document: Buffer, name: string, token: CancellationToken) {
    const revision = this.revision
    const check = () => {
      if (token.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled')
      if (revision !== this.revision) throw new ResponseError(LSPErrorCodes.ContentModified, 'The workspace changed')
    }
    const root = this.root(document.uri)
    const standard = document.uri.startsWith('dx-std:')
    const roots = standard && this.trusted ? [...this.roots.values()] : root ? [root] : []
    const uris = new Set([document.uri])
    if (root || standard) {
      for (const uri of this.open.keys()) {
        if (standard ? !uri.startsWith('dx-std:') : this.root(uri) === root) uris.add(uri)
      }
    }
    for (const folder of roots) {
      check()
      for (const path of await this.files.list(folder.toString())) {
        if (!path.endsWith('.dx')) continue
        const uri = Utils.joinPath(folder, projectPath(path)).toString()
        if (this.root(uri) === folder) uris.add(uri)
      }
    }
    const inputs = [...uris]
    for (let i = 0; i < inputs.length; i += 12) {
      check()
      const batch = await Promise.all(inputs.slice(i, i + 12).map(uri => this.file(uri, name)))
      for (const file of batch) {
        check()
        if (file && file.getText().includes(name)) yield file
      }
    }
    check()
  }
}
