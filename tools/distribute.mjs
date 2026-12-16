import {constants, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const [compiler, destination] = process.argv.slice(2)
if (!compiler || !destination || process.argv.length !== 4) {
  console.error('Usage: node tools/distribute.mjs COMPILER.wasm NEW_DIRECTORY')
  process.exit(compiler === '--help' ? 0 : 2)
}

const root = fileURLToPath(new URL('../', import.meta.url))
const bytes = readFileSync(compiler)
const exports = WebAssembly.Module.exports(new WebAssembly.Module(bytes))
if (!exports.some(item => item.kind === 'function' && item.name === '_start')) {
  throw new Error('Expected a standalone WASI compiler command')
}

// Keep the parser for structural editing and leave compiler development sources behind.
const tools = [
  'build-session.mjs', 'cache-dir.mjs', 'check-session.mjs', 'check-source.mjs', 'compiler-session.mjs', 'component.mjs',
  'coordinate.mjs', 'documentation.mjs', 'eval.mjs', 'eval-runtime.mjs', 'fetch.mjs', 'fix.mjs', 'help.mjs', 'indent-dx.mjs', 'local-compiler.mjs', 'markdown.mjs',
  'moonbit.mjs', 'reader.mjs', 'search.mjs', 'select.mjs', 'source-map.mjs', 'standalone-cache.mjs',
  'standalone-session.mjs', 'standalone.mjs', 'test-compiler.mjs', 'test-worker.mjs', 'test.mjs',
  'trace-stderr.mjs', 'trap-markers.mjs', 'type.mjs', 'wasm-to-dx.mjs',
  'locate.dx', 'repository.dx', 'search.dx', 'source-map.dx', 'wasm-to-dx.dx',
  'capability-host.c', 'clock-host.h', 'command-engine.h', 'native-command.c', 'process-host.h', 'tcp-host.h',
  'dx-completion.bash', 'dx-completion.fish', 'dx-completion.zsh',
]
const standard = readdirSync(join(root, 'std'), {withFileTypes: true})
  .filter(entry => entry.isFile() && entry.name.endsWith('.dx') && !entry.name.endsWith('.test.dx'))
  .map(entry => join('std', entry.name))

mkdirSync(destination)
try {
  for (const dir of ['std', 'tools', 'compiler', 'lib']) mkdirSync(join(destination, dir))
  for (const file of ['dx', 'install.sh', 'LICENSE', 'AUTHORS.md', 'compiler/span.dx', ...standard, ...tools.map(name => join('tools', name))]) {
    copyFileSync(join(root, file), join(destination, file), constants.COPYFILE_EXCL)
  }
  writeFileSync(join(destination, 'lib/dx.wasm'), bytes, {flag: 'wx'})
} catch (error) {
  rmSync(destination, {recursive: true, force: true})
  throw error
}
