import {spawnSync} from 'node:child_process'
import {closeSync, existsSync, readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/**
 * Use to answer a type or definition query at a cursor position.
 * Return the type directly or resolve a definition location against the checkout root.
 */
export function queryPosition(compiler, entry, kind, line, column) {
  if (kind === 'type') return compiler.type_at(entry, line, column)
  const location = compiler.definition_at(entry, line, column)
  // Embedded standard library names are relative to this checkout.
  return location && resolve(root, location)
}

function buildSession() {
  if (process.env.DX_SESSION_BUILD_FD === '3') {
    delete process.env.DX_SESSION_BUILD_FD
    const data = readFileSync(3, 'utf8')
    closeSync(3)
    const end = /\n(\d+)\n$/.exec(data)
    if (!end) throw new Error('Incomplete compiler build output')
    return {status: Number(end[1]), stdout: data.slice(0, end.index)}
  }
  return spawnSync('bash', ['tools/build-session.sh'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  })
}

/**
 * Use to build the compiler for an in-process session.
 * Return Wasm bytes on success and throw a compiler error on build failure when recovery is enabled.
 */
export function compilerBinary({recover = false} = {}) {
  const build = buildSession()
  if (build.error) throw build.error
  if (build.status !== 0) {
    if (recover) throw new CompilerError(build.stdout.trim() || 'Compiler build failed')
    process.stderr.write(build.stdout)
    process.exit(build.status ?? 1)
  }
  const artifact = build.stdout.trim().split('\n').map(line => JSON.parse(line))
    .find(row => row.$message_type === 'artifact' && row.package === 'mirek/dx/cmd/check_session')
  return readFileSync(artifact.path)
}

/**
 * Use to handle compiler diagnostics in a long-running tool.
 * Catch this error to report a failed compilation and continue processing requests.
 */
export class CompilerError extends Error {}

/**
 * Use to share one compiled module across compiler sessions.
 * Compile the Wasm bytes with JavaScript string builtins and imported string constants.
 */
export function compilerModule(binary) {
  return new WebAssembly.Module(binary,
    {builtins: ['js-string'], importedStringConstants: '_'})
}

/**
 * Use to run repeated compiler requests in one instance.
 * Bind the supplied file reader and manifest observer and return the instance exports.
 */
export function createCompilerSession(readFile, binary = compilerBinary(), observeFile = () => {}) {
  const module = binary instanceof WebAssembly.Module ? binary : compilerModule(binary)
  return new WebAssembly.Instance(module, {
    dx: {read_file: readFile, has_manifest(path) {
      const present = existsSync(path)
      observeFile(path, present)
      return present
    }, fail: message => { throw new CompilerError(message) }},
    'moonbitlang/async': {'runtime/get_platform': () => ({linux: 0, darwin: 1, win32: 2}[process.platform] ?? 0)},
  }).exports
}
