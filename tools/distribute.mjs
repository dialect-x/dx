import {builtins} from './builtin-help.mjs'
import {buildSiblings} from './build-siblings.mjs'
import {compileStandalone} from './standalone.mjs'
import {constants, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {basename, join} from 'node:path'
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
  'artifact.mjs', 'build-session.mjs', 'cache-dir.mjs', 'check-session.mjs', 'check-source.mjs', 'compile-evaluator.mjs', 'component.mjs',
  'documentation.mjs', 'eval.mjs', 'eval-runtime.mjs', 'fetch.mjs', 'fix.mjs', 'help.mjs', 'indent-dx.mjs', 'local-compiler.mjs',
  'reader.mjs', 'search.mjs', 'select.mjs', 'source-map.mjs', 'standalone-cache.mjs',
  'standalone-session.mjs', 'standalone.mjs', 'test-compiler.mjs', 'test-discovery.mjs', 'test-runtime.mjs', 'test.mjs',
  'transfer.mjs', 'type.mjs', 'wasm-to-dx.mjs',
  'host-import.dx', 'locate.dx', 'provider.dx', 'provider-report.dx', 'wit.dx', 'recover.dx', 'recovery.dx', 'repository.dx', 'repository-path.dx',
  'revision.dx', 'search.dx', 'select.dx', 'selector-cache.dx', 'source-batch.dx', 'source-map.dx', 'wasm-to-dx.dx',
  'scalar-i32.wat', 'scalar-i64.wat', 'scalar-bool.wat', 'scalar-text.wat', 'scalar-host.h', 'scalar-options.txt', 'eval-helpers.txt',
  'test-files.dx', 'test-host.c', 'test-host.sh', 'compiler-worker.h', 'compile-host.sh',
  'build-host.c', 'build-host.sh', 'capability-host.c', 'clock-host.h', 'command-engine.h', 'native-command.c', 'process-host.h', 'tcp-host.h',
  'command-help.sh', 'stream.sh', 'dx-completion.bash', 'dx-completion.fish', 'dx-completion.zsh',
]
const standard = readdirSync(join(root, 'std'), {withFileTypes: true})
  .filter(entry => entry.isFile() && entry.name.endsWith('.dx') && !entry.name.endsWith('.test.dx'))
  .map(entry => join('std', entry.name))

mkdirSync(destination)
try {
  for (const dir of ['std', 'tools', 'tools/operation', 'compiler', 'lib']) mkdirSync(join(destination, dir))
  for (const file of ['dx', 'install.sh', 'LICENSE', 'unicode-license.txt', 'AUTHORS.md', 'compiler/span.dx', 'compiler/test-output.dx', 'compiler/test-record.dx', ...standard, ...tools.map(name => join('tools', name))]) {
    copyFileSync(join(root, file), join(destination, file), constants.COPYFILE_EXCL)
  }
  copyFileSync(join(root, 'tools/installed-builtin-help.mjs'), join(destination, 'tools/builtin-help.mjs'), constants.COPYFILE_EXCL)
  writeFileSync(join(destination, 'lib/dx.wasm'), bytes, {flag: 'wx'})
  for (const name of ['target-entry', 'dependency-report']) {
    const command = compileStandalone(compiler, join(root, 'compiler', name + '.dx'), 'build')
    writeFileSync(join(destination, 'lib', name + '.wasm'), command, {flag: 'wx'})
  }
  const catalog = compileStandalone(compiler, join(root, 'pkg/catalog.dx'), 'module')
  writeFileSync(join(destination, 'lib/catalog.wasm'), catalog, {flag: 'wx'})
  const discovery = compileStandalone(compiler, join(root, 'tools/test-discovery.dx'), 'module')
  writeFileSync(join(destination, 'lib/test-discovery.wasm'), discovery, {flag: 'wx'})
  const help = compileStandalone(compiler, join(root, 'pkg/help.dx'), 'build')
  writeFileSync(join(destination, 'lib/help.wasm'), help, {flag: 'wx'})
  // Expand shared operation examples once for the dX command and the fallback reader.
  for (const module of standard) {
    const name = basename(module, '.dx')
    for (const [index, source] of builtins(name).entries()) {
      writeFileSync(join(destination, 'tools/operation', name + '-' + index + '.dx'), source, {flag: 'wx'})
    }
  }
  const list = readFileSync(join(destination, 'tools/eval-helpers.txt'), 'utf8')
  if (!/^(?:[a-z][a-z0-9-]*\n)+$/.test(list)) throw new Error('Invalid evaluation helper list')
  const helpers = list.trimEnd().split('\n').map(name => 'eval-' + name)
  buildSiblings(compiler, join(root, 'tools'), 'build',
    ['preview', 'select', 'search', 'trace', 'mapped', ...helpers], join(destination, 'lib'))
} catch (error) {
  rmSync(destination, {recursive: true, force: true})
  throw error
}
