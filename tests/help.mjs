import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

if (process.argv.length > 2) throw new Error('Use bash tests/offline-help.sh --package BUNDLE for release checks')
const root = resolve('.')
function run(args, status = 0, input = '') {
  const env = {...process.env, DX_COMPILER: '/missing/compiler.wasm'}
  // Offline help must ignore compiler cache configuration even for declaration queries.
  if (args[0] === 'help') env.DX_CACHE_DIR = 'relative'
  const result = spawnSync(join(root, 'dx'), args, {encoding: 'utf8', input, env})
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return status ? result.stderr : result.stdout
}
// Bash prints the selected directory when a relative launcher path matches CDPATH.
const relative = spawnSync('bash', [join(basename(root), 'dx'), 'help', 'test'], {
  cwd: dirname(root), env: {...process.env, CDPATH: '.'}, encoding: 'utf8',
})
assert.equal(relative.status, 0, relative.stderr)
assert.equal(relative.stderr, '')
assert.equal(relative.stdout, run(['help', 'test']))
// The declaration checks below also run before the first seed is installed.
if (existsSync(join(root, 'lib/dx.wasm'))) {
  execFileSync('bash', [fileURLToPath(new URL('offline-help.sh', import.meta.url)), root], {stdio: 'inherit'})
}
const modules = readdirSync(join(root, 'std')).filter(name => name.endsWith('.dx') && !name.endsWith('.test.dx'))
  .map(name => name.slice(0, -3)).sort()
assert.deepEqual(run(['help', 'std']).trim().split('\n').slice(2), modules.map(name => 'std/' + name))
// Hold a host diagnostic in the pipe until the module returns to the event loop.
const delayed = spawnSync(process.execPath, ['--input-type=module', '-e', `
process.stderr.cork()
await import(process.argv[1])
process.stderr.uncork()
`, pathToFileURL(join(root, 'tools/help.mjs')).href, '--search', 'missing-dx-help-term'], {encoding: 'utf8'})
assert.equal(delayed.status, 2)
assert.equal(delayed.stdout, '')
assert.equal(delayed.stderr, 'No standard library documentation matches missing-dx-help-term.\n')

// Check the fallback before seed installation.
const catalog = run(['help', '--sexp', 'std'])
assert.deepEqual([...catalog.matchAll(/^\(module "std\/(.+)"$/gm)].map(match => match[1]), modules)
if (!existsSync(join(root, 'lib/dx.wasm'))) {
  const detail = run(['help', 'std/array/maybe-get'])
  assert.match(detail, /@param index/)
  assert.equal(detail, run(['help', 'std', 'array', 'maybe-get']))
  assert.match(run(['help', '--search', 'MAYBE-GET']), /std\/array\/maybe-get/)
  assert.ok(run(['help', 'std/text/format']).includes('(text/format "score " 1)  text/T'))
  run(['help', 'std/array/copy-range'], 2)
  assert.doesNotMatch(catalog, /^  \(member "std\/array\/copy-range"|^    \(fn\/private /m)
  const symbol = run(['help', '--sexp', 'std/array/maybe-get'])
  assert.equal(run(['help', '--sexp', '--search', 'std/array/maybe-get']), symbol)
  assert.ok(symbol.includes('(doc ' + JSON.stringify(detail.trimEnd().split(/\n\n(.*)/s)[1]) + ')'))
}

const local = mkdtempSync(join(tmpdir(), 'dx builtin helper-'))
try {
  execFileSync('bash', [fileURLToPath(new URL('help-inputs.sh', import.meta.url))], {cwd: local})
  const path = join(local, 'array.dx')
  const localCatalog = run(['help', '--sexp', '--file', path])
  const buffer = readFileSync(join(local, 'buffer'))
  const unsaved = run(['help', '--sexp', '--file', '-'], 0, buffer)
  const locations = [...unsaved.matchAll(/\(location (\d+) (\d+) (\d+)\)/g)].map(m => m.slice(1).map(Number))
  assert.deepEqual(locations, [[2, 8, 12], [2, 26, 50]])
  if (!existsSync(join(root, 'lib/dx.wasm'))) {
    const source = readFileSync(path)
    const stdin = run(['help', '--sexp', '--file', '-'], 0, source)
    assert.equal(stdin, localCatalog.replaceAll(JSON.stringify(path).slice(1, -1), '<stdin>'))
    assert.doesNotMatch(stdin, /secret|helper|builtin|unavailable|private test/)
    assert.match(run(['help', '--file', '-'], 2, Buffer.from([0xff])), /<stdin>: invalid UTF-8/)
    assert.equal(run(['help', '--file', '-'], 0, readFileSync(join(local, 'partial'))),
      '<stdin>\n\n(fn keep [] text/T)\n    Keeps spacing.  \n(struct Empty [])\n  Tail.\n')
  }
} finally {
  rmSync(local, {recursive: true, force: true})
}
