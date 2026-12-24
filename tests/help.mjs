import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = resolve(process.argv[2] || '.')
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
if (process.argv[2] || existsSync(join(root, 'lib/dx.wasm'))) {
  execFileSync('bash', [fileURLToPath(new URL('offline-help.sh', import.meta.url)), root], {stdio: 'inherit'})
}
const modules = readdirSync(join(root, 'std')).filter(name => name.endsWith('.dx') && !name.endsWith('.test.dx'))
  .map(name => name.slice(0, -3)).sort()
assert.deepEqual(run(['help', 'std']).trim().split('\n').slice(2), modules.map(name => 'std/' + name))
if (process.argv[2]) {
  for (const file of ['help.mjs', 'builtin-help.mjs']) assert.ok(!existsSync(join(root, 'tools', file)))
  assert.equal(run(['help', '--search', 'missing-dx-help-term'], 2),
    'No standard library documentation matches missing-dx-help-term.\n')
} else {
  // Hold a host diagnostic in the pipe until the module returns to the event loop.
  const delayed = spawnSync(process.execPath, ['--input-type=module', '-e', `
  process.stderr.cork()
  await import(process.argv[1])
  process.stderr.uncork()
  `, pathToFileURL(join(root, 'tools/help.mjs')).href, '--search', 'missing-dx-help-term'], {encoding: 'utf8'})
  assert.equal(delayed.status, 2)
  assert.equal(delayed.stdout, '')
  assert.equal(delayed.stderr, 'No standard library documentation matches missing-dx-help-term.\n')
}

// Check the fallback before seed installation and keep the full catalog for package selectors.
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

// Keep the release selector and type queries independent of the offline verifier.
const local = mkdtempSync(join(tmpdir(), 'dx builtin helper-'))
let localCatalog, buffer, unsaved, locations
try {
  execFileSync('bash', [fileURLToPath(new URL('help-inputs.sh', import.meta.url))], {cwd: local})
  const path = join(local, 'array.dx')
  localCatalog = run(['help', '--sexp', '--file', path])
  buffer = readFileSync(join(local, 'buffer'))
  unsaved = run(['help', '--sexp', '--file', '-'], 0, buffer)
  locations = [...unsaved.matchAll(/\(location (\d+) (\d+) (\d+)\)/g)].map(m => m.slice(1).map(Number))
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

// The release test supplies the bundle root and its compiler.
// The checkout help checks also run before a seed is installed.
if (process.argv[2]) checkExamples()

function checkExamples() {
  const work = mkdtempSync(join(tmpdir(), 'dx-help-'))
  try {
    const options = {env: {...process.env, DX_COMPILER: '', DX_CACHE_DIR: work}}
    const select = (query, input = catalog) => execFileSync(join(root, 'dx'), ['select', '--forms', query, '-'],
      {...options, input, encoding: 'utf8'})
    assert.equal(select('(form fn)', localCatalog), '(fn (keep A) [(x A)] A :effects [])\n(fn count [] i32/T)\n')
    const matches = run(['help', '--sexp', '--file', '-', '--search', 'keep'], 0, buffer)
    assert.equal(select('(form location)', matches), '(location 2 26 50)\n')
    assert.equal(select('(child (form member) (form location))', unsaved),
      '(location 2 8 12)\n(location 2 26 50)\n')
    assert.equal(select('(child (form member) (form doc))', unsaved), '(doc "🦊")\n(doc "")\n')
    const query = args => execFileSync(join(root, 'dx'), args, {...options, input: buffer, encoding: 'utf8'})
    for (const [selector, field] of [['(form fn)', 1], ['(name (form fn))', 2]]) {
      const spans = query(['select', '--spans', selector, '-'])
      assert.deepEqual([...spans.matchAll(/\(span ".*?" (\d+) /g)].map(m => Number(m[1])), locations.map(x => x[field]))
    }
    const offsets = locations.map(x => String(x[2]))
    assert.deepEqual(JSON.parse(query(['type', '--with-definition', '-', '--offsets', ...offsets])), [
      {type: '(-> i32/T)', definition: '<stdin>:2:7'},
      {type: '(-> A A)', definition: '<stdin>:3:3'},
    ])
    const bounded = select('(enclosing (form member) (child (form member) (clause :effects [])))')
    const paths = select('(child (form member) (text))', bounded).trimEnd().split('\n').map(JSON.parse)
    assert.ok(paths.includes('std/argument/help') && paths.includes('std/argument/parse'))
    for (const [, signature] of bounded.matchAll(/^    (\(fn .*)$/gm)) assert.match(signature, / :effects \[\]\)$/)
    assert.equal(select('(child (form member "std/f64//") (form builtin))'),
      '(builtin (f64// left right)  (-> f64/T f64/T f64/T))\n')
    const operation = join(root, 'tools/operation')
    const remaining = new Set(readdirSync(operation))
    for (const name of modules) {
      const examples = []
      for (let i = 0; remaining.delete(name + '-' + i + '.dx'); i++) {
        examples.push(readFileSync(join(operation, name + '-' + i + '.dx'), 'utf8'))
      }
      if (!examples.length) continue
      // Each array module exports a concrete check of its generic functions and passive segments.
      const mutable = name === 'array'
      const files = mutable ? examples : [examples.join('\n')]
      for (const [i, source] of files.entries()) {
        assert.equal(source.includes('(import std/'), name === 'text')
        const path = join(work, name + '-' + i + '.dx')
        const wasm = path + '.wasm'
        writeFileSync(path, source, {flag: 'wx'})
        execFileSync(join(root, 'dx'), ['check', path], options)
        execFileSync(join(root, 'dx'), ['build', '--module', path, '-o', wasm], options)
        const module = new WebAssembly.Module(readFileSync(wasm))
        if (mutable || name === 'immutable-array') assert.equal(new WebAssembly.Instance(module).exports.check(), 1)
      }
    }
    assert.deepEqual([...remaining], [])
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
