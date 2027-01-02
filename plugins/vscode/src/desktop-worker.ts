import {readFileSync, readdirSync, promises as fs} from 'node:fs'
import {join} from 'node:path'
import {parentPort} from 'node:worker_threads'
import {
  createConnection, PortMessageReader, PortMessageWriter, StreamMessageWriter, type Message
} from 'vscode-languageserver/node'
import {URI} from 'vscode-uri'
import {serve} from './server'
import {inputPath, inputLimit, searchLimit, skipped} from './worker'
import {projectPath} from './bridge'
import {Spellings} from './uri'
import type {Files} from './protocol'

function directory(root: string) {
  const uri = URI.parse(root)
  if (uri.scheme !== 'file' || uri.authority) throw new Error('Expected a local workspace folder')
  return uri.fsPath
}

const files: Files = {
  async read(root, name) {
    try {
      let path = directory(root)
      for (const part of inputPath(name).split('/')) {
        path = join(path, part)
        const info = await fs.lstat(path)
        if (info.isSymbolicLink()) return {error: 'cannot read a symbolic link'}
        if (info.isFile() && info.size > inputLimit) return {error: 'source exceeds the editor size limit'}
        if (!info.isFile() && !info.isDirectory()) return {error: 'expected a regular file'}
      }
      return {content: new TextDecoder('utf-8', {fatal: true}).decode(await fs.readFile(path))}
    } catch (error) {
      return {error: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'not found' : 'cannot read source'}
    }
  },
  async list(root, parent, manifests) {
    const names: string[] = []
    const add = (name: string) => {
      if (names.length >= searchLimit) {
        throw new Error(manifests ? 'Open a smaller folder to find dX packages' : 'Open a smaller workspace to search dX callers')
      }
      names.push(name)
    }
    const visit = async (folder: string, prefix: string) => {
      let items
      try {
        items = await fs.readdir(folder, {withFileTypes: true})
      } catch (error) {
        const {code} = error as NodeJS.ErrnoException
        if (!prefix || (code !== 'EACCES' && code !== 'EPERM' && code !== 'ENOENT')) throw error
        // A directory can also disappear during the scan.
        if (!manifests && code !== 'ENOENT') add(prefix)
        return
      }
      for (const item of items) {
        const omit = manifests ? item.name.startsWith('.') || item.name === '_build' || item.name === 'node_modules' : skipped.includes(item.name)
        if (parent === undefined && item.isDirectory() && !omit) {
          await visit(join(folder, item.name), prefix + item.name + '/')
        } else if (item.isFile() && (manifests ? item.name === 'lib.dx' : item.name.endsWith('.dx'))) {
          add(prefix + item.name)
        }
      }
    }
    let start = directory(root)
    if (parent) {
      for (const part of projectPath(parent).split('/')) {
        start = join(start, part)
        if (!(await fs.lstat(start)).isDirectory()) throw new Error('Expected a project directory')
      }
    }
    await visit(start, '')
    return names.sort()
  }
}

/** Writes each message with the URI spellings of a client other than VS Code. */
class ClientWriter extends StreamMessageWriter {
  constructor(private readonly spellings: Spellings) { super(process.stdout) }
  override write(message: Message) { return super.write(this.spellings.outgoing(message)) }
}

if (parentPort) {
  serve(createConnection(new PortMessageReader(parentPort), new PortMessageWriter(parentPort)))
} else {
  const load = (file: string) => Uint8Array.from(readFileSync(join(__dirname, file)))
  const root = URI.file(join(__dirname, '..'))
  const standard = new Map<string, Uint8Array<ArrayBuffer>>()
  for (const file of readdirSync(join(root.fsPath, 'std'), {withFileTypes: true})) {
    if (file.isFile() && file.name.endsWith('.dx')) standard.set('std/' + file.name, load('../std/' + file.name))
  }
  if (!standard.has('std/text.dx')) throw new Error('Extract the complete dx-lsp archive, including std/')
  const assets = {editor: load('editor.wasm'), protocol: load('protocol.wasm'), standard}
  const spellings = new Spellings()
  // Keep stdin as a stream so the connection still exits when the client closes it.
  const output = new ClientWriter(spellings) as unknown as NodeJS.WritableStream
  serve(createConnection(process.stdin, output, {
    messageStrategy: {handleMessage: (message, next) => next(spellings.incoming(message))}
  }), {files, assets, root})
}
