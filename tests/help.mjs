import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const root = resolve(process.argv[2] || '.')
function run(args, status = 0, input = '', options = {}) {
  const env = {...process.env, DX_COMPILER: '/missing/compiler.wasm', ...options}
  // Offline help must ignore compiler cache configuration even for declaration queries.
  if (args[0] === 'help') env.DX_CACHE_DIR = 'relative'
  const result = spawnSync(join(root, 'dx'), args, {encoding: 'utf8', input, env})
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return status ? result.stderr : result.stdout
}
assert.match(run(['upgrade'], 2), /managed installation/)
// Require exact topic names even when the parent shell ignores case.
// Fail any accidental Node launch on the plain command pages.
const plain = (args, status = 0) => run(args, status, '', {
  BASHOPTS: 'nocasematch', NODE_OPTIONS: '--dx-help-needs-no-node',
})
const overview = plain(['help'])
for (const flag of ['-h', '--help']) {
  assert.equal(plain([flag]), overview)
  assert.equal(plain(['help', flag]), overview)
  assert.equal(plain(['upgrade', flag]), plain(['help', 'upgrade']))
}
const unknown = 'Unknown help topic.' +
  ' Try dx help.\n'
for (const args of [[''], ['-H'], ['--HELP'], ['Run'], ['missing'], ['run', 'extra'], ['--help', 'extra']]) {
  assert.equal(plain(['help', ...args], 2), unknown)
}
const usage = plain([], 2)
assert.match(usage, /^Usage: dx eval .*dx inspect\|run .*dx \{check\|build\|run\} /)
assert.equal(usage, plain(['check'], 2))
for (const [, command] of overview.matchAll(/^  (\w+) +/gm)) {
  const detail = plain(['help', command])
  assert.ok(detail.includes('dx ' + command + ' '), command)
  if (['type', 'definition', 'references', 'rename', 'effects', 'calls', 'bindings'].includes(command)) {
    const forms = run([command, '--help']).split('\n').filter(line => line.startsWith('Usage: '))
    assert.equal(forms.length, command === 'type' ? 3 : 1)
    assert.deepEqual(forms.map(line => line.slice('Usage: '.length)), detail.split('\n').filter(line => line.startsWith('dx ')))
  }
}
assert.match(run(['help', 'run']), /dx run .*--target/)
assert.match(run(['help', 'select']), /\(exact FORM\)/)
assert.match(run(['help', 'type']), /--with-definition .*--offsets .*--select/)
assert.match(run(['type', '--help']), /--with-definition .*--offsets .*--select/)
assert.match(run(['help', 'run']), /dx run .*--allow-run/)
assert.match(run(['help', 'check']), /--stdio FILE.*check-source.*JSON string/)
assert.match(run(['help', 'test']), /Use - to read one test suite from stdin.*--stdin-file FILE\.dx/s)
assert.ok(run(['help', 'test']).includes(run(['test', '--help']).slice('Usage: '.length)))
const evaluation = run(['help', 'eval'])
assert.match(evaluation, /i31\/from-i32/)
assert.match(evaluation, /--timeout MS before --stdio/)
assert.match(evaluation, /--type .*without running/)
assert.match(evaluation, /--import std\/path/)
assert.match(evaluation, /Pair fields.*variant payloads.*16-slot budget/)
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

const array = run(['help', 'std/array'])
assert.match(array, /\(fn \(map A B\)/)
assert.doesNotMatch(array.split('Built-in operations')[0], /copy-range|fn\/private|\(array\/get /)
const fixed = run(['help', 'std/immutable-array'])
assert.match(fixed, /\(immutable-array\/get items index\)  \(-> \(immutable-array\/T A\) i32\/T A\)/)
assert.doesNotMatch(fixed, /\(immutable-array\/(set|fill|copy|init-)/)
assert.match(run(['help', 'std/immutable-array/get']), /immutable-array\/maybe-get/)
assert.match(run(['help', '--search', 'from-elements']), /std\/immutable-array\/from-elements/)
assert.match(run(['help', 'std/argument/parse']), /\(result\/T \(Action T\) Error\) :effects \[\]\)\n\n/)
assert.match(run(['help', 'std/argument/parse-with']), /:effects \[\(call decode\)\]\)/)
assert.match(run(['help', 'std/command/parse']), /\(result\/T \(argument\/Action A\) argument\/Error\)/)
assert.match(run(['help', 'std/argument']), /\(fn help .* text\/T :effects \[\]\)\n/)
const detail = run(['help', 'std/array/maybe-get'])
assert.match(detail, /@param index/)
assert.equal(detail, run(['help', 'std', 'array', 'maybe-get']))
assert.equal(detail, run(['help', 'std/array', 'maybe-get']))
assert.match(run(['help', '--search', 'MAYBE-GET']), /std\/array\/maybe-get/)
assert.match(run(['help', 'std/result/T']), /\(Ok Item\)/)
assert.match(run(['help', 'std/argument/Spec']), /^\(struct\/opaque Spec\)\n/)
for (const topic of ['constructor', 'std/../dx', 'std/array/copy-range']) run(['help', topic], 2)
assert.match(array, /Built-in operations .*no import required/)
assert.match(run(['help', 'std/array/get']), /array\/maybe-get/)
assert.match(run(['help', 'std/i64/*']), /\(i64\/\* left right\)  \(-> i64\/T i64\/T i64\/T\)/)
assert.match(run(['help', 'std/f64//']), /Divides left by right/)
assert.match(run(['help', '--search', 'bitwise XOR']), /std\/i32\/\^/)

const formatCall = '(text/format "score " 1)  text/T'
const formatting = run(['help', 'std/text/format'])
assert.ok(formatting.includes(formatCall))
assert.match(formatting, /text\/Display/)
const textModule = run(['help', 'std/text'])
assert.ok(textModule.includes(formatCall))
for (const page of [textModule, formatting, run(['help', '--search', 'text/format'])]) {
  assert.match(page, /zero or more arguments.*\(import std\/text\)/)
  assert.doesNotMatch(page, /no import required/)
}
const unsigned = run(['help', '--search', 'unsigned'])
for (const width of ['i32', 'i64']) {
  const page = run(['help', 'std/' + width])
  for (const op of ['less-unsigned', 'less-equal-unsigned', 'greater-unsigned', 'greater-equal-unsigned']) {
    assert.ok(page.includes(`(${width}/${op} left right)  (-> ${width}/T ${width}/T bool/T)`))
    assert.ok(unsigned.includes('std/' + width + '/' + op + '  '))
  }
}
assert.match(run(['help', 'std/i32/less-equal-unsigned']), /no import required[\s\S]*less than or equal/)

// Catalog generation must work before installation of a compiler.
const catalog = run(['help', '--sexp', 'std'])
assert.deepEqual([...catalog.matchAll(/^\(module "std\/(.+)"$/gm)].map(match => match[1]),
  modules)
assert.doesNotMatch(catalog, /^  \(member "std\/array\/copy-range"|^    \(fn\/private /m)
assert.match(catalog, /^  \(member "std\/argument\/Spec"\n    \(struct\/opaque Spec\)$/m)
assert.match(catalog, /^\(module "std\/serial"\n  \(doc "Dispatches .*\\n/m)
const symbol = run(['help', '--sexp', 'std/array/maybe-get'])
assert.equal(symbol, run(['help', '--sexp', 'std', 'array', 'maybe-get']))
const [signature, doc] = detail.trimEnd().split(/\n\n(.*)/s)
assert.equal(symbol, `(module "std/array"
  (member "std/array/maybe-get"
    ${signature}
    (doc ${JSON.stringify(doc)})))
`)
assert.match(run(['help', '--sexp', 'std/f64//']), /\(builtin \(f64\/\/ left right\)  \(-> f64\/T f64\/T f64\/T\)\)/)
for (const [path, signature] of [
  ['text/format', formatCall],
  ['i32/less-equal-unsigned', '(i32/less-equal-unsigned left right)  (-> i32/T i32/T bool/T)'],
]) {
  const builtin = run(['help', '--sexp', 'std/' + path])
  assert.ok(builtin.includes('(builtin ' + signature + ')'))
  assert.ok(catalog.includes('  (member "std/' + path + '"\n    (builtin ' + signature + ')'))
  if (path === 'text/format') assert.match(builtin, /zero or more arguments.*\(import std\/text\)/)
  assert.equal(run(['help', '--sexp', '--search', path]), builtin)
}
const search = run(['help', '--sexp', '--search', 'MAYBE-GET'])
assert.deepEqual([...search.matchAll(/^  \(member "(.+)"$/gm)].map(match => match[1]),
  run(['help', '--search', 'MAYBE-GET']).trimEnd().split('\n').map(line => line.split('  ')[0]))
for (const args of [[], ['run'], ['std/array/copy-range'], ['std/../dx'], ['--search', 'absent-symbol-for-test']]) {
  run(['help', '--sexp', ...args], 2)
}

// A local file can share a standard module name without inheriting its built-ins.
// Directory names may include words that are hidden in the rendered declarations.
const local = mkdtempSync(join(tmpdir(), 'dx builtin helper-'))
let localCatalog
try {
  const path = join(local, 'array.dx')
  writeFileSync(path, `; @module
; Local **tools**.

(import unavailable)
; Hides the representation.
(struct/opaque Box [(secret i32/T)])
; Keeps \`x\` unchanged.
; @returns a value like (fn pretend [] i32/T)
(fn (keep A) [(x A)] A :effects [] (helper x))
(fn/private helper [(x i32/T)] i32/T x)
(fn count [] i32/T 42) ; Counts items.
(test "private test" true)
`, {flag: 'wx'})
  const summary = run(['help', '--file', path])
  assert.ok(summary.startsWith(path + '\n\nLocal **tools**.\n'))
  assert.ok(summary.includes('(fn count [] i32/T)\n  Counts items.'))
  assert.doesNotMatch(summary.slice(path.length), /@returns|secret|helper|Built-in|unavailable|private test/)
  const signature = '(fn (keep A) [(x A)] A :effects [])'
  const markdown = 'Keeps `x` unchanged.\n@returns a value like (fn pretend [] i32/T)'
  assert.equal(run(['help', '--file', path, 'keep']), signature + '\n\n' + markdown + '\n')
  const input = readFileSync(path)
  const start = input.toString().indexOf('(fn (keep')
  const member = `  (member ${JSON.stringify(path + '/keep')}
    ${signature}
    (location 9 ${start} ${start + 5})
    (doc ${JSON.stringify(markdown)}))`
  const header = `(module ${JSON.stringify(path)}
  (doc "Local **tools**.")`
  assert.equal(run(['help', '--sexp', '--file', path, 'keep']), header + '\n' + member + ')\n')
  localCatalog = run(['help', '--sexp', '--file', path])
  assert.ok(localCatalog.includes(member))
  const stdinCatalog = run(['help', '--sexp', '--file', '-'], 0, input)
  assert.equal(stdinCatalog, localCatalog.replaceAll(JSON.stringify(path).slice(1, -1), '<stdin>'))
  assert.equal(run(['help', '--file', '-', 'keep'], 0, input), signature + '\n\n' + markdown + '\n')
  assert.match(run(['help', '--file', '-'], 2, Buffer.from([0xff])), /<stdin>: invalid UTF-8/)
  assert.match(localCatalog, /\(struct\/opaque Box\)/)
  assert.doesNotMatch(stdinCatalog, /secret|helper|builtin|unavailable|private test/)
  assert.match(run(['help', '--file', path, 'helper'], 2), /Unknown symbol helper/)
  assert.match(run(['help', '--file', path + '.missing'], 2), /Failed to read file/)
  assert.match(run(['help', '--file', local], 2), /directory/i)
  const invalid = join(local, 'invalid.dx')
  writeFileSync(invalid, Buffer.from([0xff]), {flag: 'wx'})
  assert.match(run(['help', '--sexp', '--file', invalid], 2), /invalid UTF-8/)
  for (const args of [[], [path, 'keep', 'extra']]) {
    assert.match(run(['help', '--file', ...args], 2), /Usage: dx help/)
  }
} finally {
  rmSync(local, {recursive: true, force: true})
}

// The second name starts on another line inside its generic parameter list.
const buffer = '; 🦊\r\n  (fn a [] i32/T 1) (fn ( ; name follows\r\n  keep A) [(x A)] A x)'
const unsaved = run(['help', '--sexp', '--file', '-'], 0, buffer)
const locations = [...unsaved.matchAll(/\(location (\d+) (\d+) (\d+)\)/g)].map(m => m.slice(1).map(Number))
assert.deepEqual(locations, [[2, 8, 12], [2, 26, 50]])

// Both readers skip the shebang and stop at the first unbalanced form.
const partial = [
  '#!/usr/bin/env dx (fn hidden [] unit/T ())',
  '\u0085;   Keeps spacing.  ',
  '(fn keep [] text/T ";)")',
  '(struct Empty [])\u3000; Tail.',
  '(fn broken [] unit/T ()]',
  '(fn unreachable [] unit/T ())',
].join('\r\n')
assert.equal(run(['help', '--file', '-'], 0, partial),
  '<stdin>\n\n(fn keep [] text/T)\n    Keeps spacing.  \n(struct Empty [])\n  Tail.\n')

// The release test supplies the bundle root and its compiler.
// The checkout help checks also run before a seed is installed.
if (process.argv[2]) checkExamples(await import(pathToFileURL(join(root, 'tools/builtin-help.mjs'))))

function checkExamples({builtins}) {
  const work = mkdtempSync(join(tmpdir(), 'dx-help-'))
  try {
    const options = {env: {...process.env, DX_COMPILER: '', DX_CACHE_DIR: work}}
    const select = (query, input = catalog) => execFileSync(join(root, 'dx'), ['select', '--forms', query, '-'],
      {...options, input, encoding: 'utf8'})
    assert.equal(select('(form fn)', localCatalog), '(fn (keep A) [(x A)] A :effects [])\n(fn count [] i32/T)\n')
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
    for (const name of modules) {
      const examples = builtins(name)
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
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
