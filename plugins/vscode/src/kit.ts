import {ConsoleStdout, Directory, File, OpenFile, PreopenDirectory, WASI, type Inode} from '@bjorn3/browser_wasi_shim'
import {bounded, bridge, projectPath, type Ref} from './bridge'

type Bytes = Uint8Array<ArrayBuffer>

interface Archive {
  buffer(size: number): Ref
  'copy-input'(target: Ref, offset: number, count: number): void
  inspect(data: Ref, release: boolean): Ref
  error(reply: Ref): Ref
  count(reply: Ref): number
  name(reply: Ref, index: number): Ref
  'first-byte'(reply: Ref, index: number): number
  'after-byte'(reply: Ref, index: number): number
}

/** Reads the files selected by the dX archive reader without creating host files. */
export function unpack(reader: Bytes, data: Bytes, release: boolean) {
  const {api, page, text} = bridge<Archive>(reader)
  const bytes = api.buffer(data.length)
  for (let at = 0; at < data.length; at += page.length) {
    const chunk = data.subarray(at, at + page.length)
    page.set(chunk)
    api['copy-input'](bytes, at, chunk.length)
  }
  const reply = api.inspect(bytes, release)
  const error = text(api.error(reply))
  if (error) throw new Error(error)
  const files = new Map<string, Bytes>()
  for (let i = 0; i < api.count(reply); i++) {
    files.set(text(api.name(reply, i)), data.subarray(api['first-byte'](reply, i), api['after-byte'](reply, i)))
  }
  return files
}

function put(root: Map<string, Inode>, file: string, bytes: Uint8Array) {
  const parts = projectPath(file).split('/')
  const name = parts.pop()!
  for (const part of parts) {
    if (!root.has(part)) root.set(part, new Directory([]))
    const folder = root.get(part)
    if (!(folder instanceof Directory)) throw new Error('Invalid dX project directory')
    root = folder.contents
  }
  root.set(name, new File(bytes, {readonly: true}))
}

function run(module: WebAssembly.Module, args: string[], directories: PreopenDirectory[]) {
  const output = new File([])
  const error = new TextDecoder()
  let message = ''
  const wasi = new WASI(['dx', ...args], [], [
    new OpenFile(new File([])), new OpenFile(output),
    new ConsoleStdout(bytes => { message += error.decode(bytes, {stream: true}) }),
    ...directories
  ], {debug: false})
  const instance = new WebAssembly.Instance(module, {wasi_snapshot_preview1: wasi.wasiImport})
  const exit = wasi.start(instance as Parameters<WASI['start']>[0])
  if (exit !== 0) throw new Error((message + error.decode()).trim() || 'dX command failed')
  return Uint8Array.from(output.data)
}

/** Runs the bundled dx new generator with an empty, in-memory output directory. */
export function projectFiles(module: WebAssembly.Module, kind: 'command' | 'library', name: string) {
  if (name.includes('\0')) throw new Error('A project name cannot contain a null character.')
  const root = new Map<string, Inode>()
  run(module, [kind, name], [new PreopenDirectory('.', root)])
  const files = new Map<string, Uint8Array>()
  for (const [path, file] of root) {
    if (!(file instanceof File)) throw new Error('Expected a file in the dX starter project')
    files.set(projectPath(path), file.data)
  }
  return files
}

/** Instantiates a fresh compiler with only in-memory inputs and captures its Wasm output. */
export async function compiler(reader: Bytes, archive: Bytes, version: string) {
  const packed = new Blob([archive]).stream().pipeThrough(new DecompressionStream('gzip'))
  const kit = unpack(reader, await bounded(packed, 32 * 1024 * 1024), true)
  const decoder = new TextDecoder('utf-8', {fatal: true})
  if (decoder.decode(kit.get('tools/version.txt')).trim() !== version) {
    throw new Error('The compiler archive version does not match the GitHub release')
  }
  const module = await WebAssembly.compile(kit.get('lib/dx.wasm')!)
  const standard = new Map<string, Inode>()
  for (const [name, data] of kit) if (name.startsWith('std/')) put(standard, name.slice(4), data)
  return (entry: string, files: Map<string, string>, mode: 'module' | 'build' | 'tests'): Bytes => {
    const workspace = new Map<string, Inode>()
    const encoder = new TextEncoder()
    for (const [name, source] of files) put(workspace, name, encoder.encode(source))
    const args = ['--std-preopen', '--entry', projectPath(entry), '--library', '--find-library', mode]
    const bytes = run(module, args, [
      new PreopenDirectory('.', workspace), new PreopenDirectory('std', new Map(standard))
    ])
    if (!WebAssembly.validate(bytes)) throw new Error('The compiler did not return a valid WebAssembly module')
    return bytes
  }
}
