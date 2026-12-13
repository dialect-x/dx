import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare} from './seed.mjs'
import {readFile} from '../tools/check-source.mjs'

const features = ['-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
const [flag, destination] = process.argv.slice(2)
if (process.argv.length !== 2 && (flag !== '--save-command' || !destination || process.argv.length !== 4)) {
  throw new Error('Usage: node tests/self-host.mjs [--save-command OUTPUT.wasm]')
}

function rebuildCommand(cwd) {
  const bootstrap = join(cwd, 'bootstrap.wasm')
  execFileSync('./dx', ['build', 'compiler/lookup.dx', '-o', bootstrap])
  const command = join(cwd, 'lookup.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', command, bootstrap])
  const first = readFileSync(command)
  const rebuilt = join(cwd, 'rebuilt.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', rebuilt, command])
  const second = readFileSync(rebuilt)
  assert.equal(second.compare(first), 0, 'the standalone compiler changed its own command bytes')
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(second))
  assert.deepEqual(exports.map(item => item.name).sort(), ['_start', 'memory'])
  for (const input of ['(fn main [] i32/T 1)', '(fn main [(x i32/T)] unit/T ())']) {
    const bad = spawnSync('wasmtime', [...features, rebuilt, 'build'], {input, encoding: 'utf8'})
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, '')
    assert.match(bad.stderr, /expected \(fn main/)
  }
  console.log(`dX rebuilt its standalone WASI command byte for byte (${second.length} bytes)`)
  return rebuilt
}

function checkSuites(command, cwd) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  function compare(args, status, dir = process.cwd()) {
    const options = {cwd: dir, encoding: 'utf8'}
    const reference = spawnSync(launcher, ['test', ...args], options)
    const actual = spawnSync(launcher, ['test', '--compiler', command, ...args], options)
    assert.equal(reference.status, status, reference.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, reference.stdout)
    assert.equal(actual.stderr, reference.stderr)
  }
  const files = ['tests/enum_values.test.dx', 'tests/random.test.dx', 'compiler/body.test.dx',
    'tests/discards.test.dx', 'tests/directory_walk.test.dx', 'compiler/binary.test.dx',
    'tests/array_patterns.test.dx', 'tests/byte-array.test.dx', 'tests/array_literals.test.dx',
    'tests/contextual_variants.test.dx', 'tests/alias_constructors.test.dx',
    'tests/partial_constructors.test.dx', 'tests/partial_calls.test.dx', 'tests/immediate_apply.test.dx',
    'tests/partial_locals.test.dx', 'tests/partial_arrays.test.dx', 'tests/lambda_results.test.dx',
    'tests/callback_results.test.dx', 'tests/propagation.test.dx', 'tests/lambda_inputs.test.dx',
    'tests/checked_patterns.test.dx', 'tests/closure_casts.test.dx',
    'tests/reference_cast.test.dx', 'tests/reference_arrays.test.dx',
    'tests/fixed_impl.test.dx', 'tests/repeated_impl.test.dx',
    'tests/projections.test.dx', 'tests/item_inference.test.dx',
    'tests/associated_types.test.dx', 'tests/cursor.test.dx',
    'tests/transfer.test.dx', 'compiler/signature.test.dx',
    'tests/nominal_impl.test.dx', 'tests/nullable_impl.test.dx',
    'tests/callback_impl.test.dx', 'tests/nested_impl.test.dx',
    'tests/trait_views.test.dx', 'tests/lookup.test.dx', 'tests/lazy_defaults.test.dx',
    'tests/generic_methods.test.dx', 'tests/item_equalities.test.dx',
    'tests/fields.test.dx', 'tests/base64.test.dx', 'compiler/coverage.test.dx',
    'tests/derived_display.test.dx', 'tests/json_encode.test.dx',
    'tests/fold.test.dx', 'tests/json_map.test.dx',
    'tests/nullable_patterns.test.dx', 'tests/nullable_value.test.dx',
    'tests/array_traversal.test.dx', 'tests/private_results.test.dx',
    'tests/array_defaults.test.dx', 'tests/optional_fields.test.dx',
    'tests/default_method.test.dx', 'tests/static_methods.test.dx', 'tests/bool_order.test.dx',
    'tests/duration.test.dx', 'tests/enum_hash.test.dx',
    'tests/vector.test.dx', 'tests/generic_apply.test.dx', 'tests/parameters.test.dx',
    'tests/enum_defaults.test.dx', 'tests/variant_functions.test.dx',
    'tests/partial_ascriptions.test.dx', 'tests/namespace.test.dx']
  compare(['--list', ...files], 0)
  compare(['--jobs', '2', '--seed', '-2', '--cases', '5', ...files], 0)
  writeFileSync(join(cwd, 'helper.dx'), '(fn ok [] bool/T true) (test "imported" false)', {flag: 'wx'})
  writeFileSync(join(cwd, 'suite.dx'), `(import helper)
(memory scratch 1)
(global (mut visits) i32/T 0)
(fn/private fresh [] bool/T
  (let n (memory/load-i32 scratch 0)
    (do
      (memory/store-i32 scratch 0 1)
      (global/set visits (+ (global/get visits) 1))
      (and (= n 0) (= (global/get visits) 1)))))
(test "isolated" (and (fresh) (helper/ok)))
(test "fresh cases" [seed] (fresh))
(test "false 🙂" false)
(test "replay" [n]
  (! (= n 2)))`.replaceAll('\n', '\r\n'), {flag: 'wx'})
  compare(['--cases', '4', 'suite.dx'], 1, cwd)
  compare(['--filter', 'fresh', 'suite.dx'], 0, cwd)
  compare(['--seed', '2', '--cases', '1', '--filter', 'replay', 'suite.dx'], 1, cwd)
  const compile = input => spawnSync('wasmtime', [...features, command, 'tests'], {input, timeout: 10000})
  // Retrying a nested body without new evidence doubles the work at each level.
  let nested = '(array/literal _)'
  for (let i = 0; i < 24; i++) {
    nested = `(if true (lambda [(x i32/T)] ${nested}) (lambda [y] (array/literal _)))`
  }
  const empty = compile('(fn unused [] bool/T true)')
  assert.equal(empty.status, 0, empty.stderr.toString())
  assert.deepEqual(WebAssembly.Module.exports(new WebAssembly.Module(empty.stdout)), [])
  for (const [source, diagnostic] of [
    ['(test "dup" true)\n(test "dup" false)', /2:2: duplicate test 'dup'/],
    ['(test "bad" 1)', /1:13: function result expects bool\/T/],
    ['(test "bad" [a b] true)', /expected .*seed/],
    [`(test "nested" (let make ${nested} true))`, /cannot infer array element type/],
    ['(test "   " true)', /expected .*boolean-expression/],
  ]) {
    const result = compile(source)
    assert.ifError(result.error)
    assert.equal(result.status, 1)
    assert.equal(result.stdout.length, 0)
    assert.match(result.stderr.toString(), diagnostic)
  }
}

const bootstrap = createCompilerSession(readFile)
const diagnostics = []
for (const invalid of [
  '(fn answer [] i32/T false)',
  '(fn answer [] i32/T (+ 1 nope))',
  '(fn answer [] i32/T 1]',
  '; 🙂\n(fn answer [] i32/T false)',
]) {
  assert.throws(() => bootstrap.compile(invalid, '{}'), diagnostic => {
    diagnostics.push([invalid, diagnostic.message])
    return true
  })
}

const tool = 'tools/json-sexp.dx'
const conversion = readFile(tool)
const cases = [
  [readFile('tests/scanner-corpus.json'), 0],
  // Split a four-byte scalar across the command's 4096-byte read boundary.
  ['"' + 'a'.repeat(4094) + '🙂"', 0],
  ['{"x":1.00,"x":[false,null,"🙂",9007199254740993]}', 0],
  ['["🙂",]', 1],
  ['{"x":'.repeat(66) + '0' + '}'.repeat(66), 1],
].map(([input, status]) => {
  const result = spawnSync('./dx', ['run', tool], {input, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return {input, status, output: status ? result.stderr : result.stdout}
})

const scanner = {'tools/search.dx': readFile('tools/search.dx'), 'tools/repository.dx': readFile('tools/repository.dx')}
const term = 'memory/'
const hits = execFileSync('./dx', ['search', term, 'tools/search.dx'], {encoding: 'utf8'})
const cwd = mkdtempSync(join(tmpdir(), 'dx seed '))
try {
  const command = rebuildCommand(cwd)
  checkSuites(command, cwd)
  const {seed, sources, standardLibrary} = prepare((file, names) =>
    execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', file, 'emit', ...names]))
  writeFileSync(join(cwd, 'seed.wasm'), seed, {flag: 'wx'})
  const input = {sources, standardLibrary, diagnostics, conversion, cases, scanner, term, hits}
  writeFileSync(join(cwd, 'input.json'), JSON.stringify(input), {flag: 'wx'})
  const check = fileURLToPath(new URL('./self-host-check.mjs', import.meta.url))
  execFileSync(process.execPath, [check], {cwd, env: {PATH: ''}, stdio: 'inherit'})
  function buildTool(path, name) {
    const bytes = execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', path, 'build'])
    writeFileSync(join(cwd, name), bytes, {flag: 'wx'})
  }
  buildTool('tools/find-files.dx', 'find.wasm')
  mkdirSync(join(cwd, 'tree', 'sub'), {recursive: true})
  for (const file of ['one.dx', 'sub/two.dx', 'other.txt', '.hidden.dx']) {
    writeFileSync(join(cwd, 'tree', file), '', {flag: 'wx'})
  }
  const listed = execFileSync('wasmtime', [...features, '--dir', '.', 'find.wasm', '--suffix', '.dx', 'tree'],
    {cwd, encoding: 'utf8'})
  assert.equal(listed, 'tree/one.dx\ntree/sub/two.dx\n')
  const report = 'tools/test-report.dx'
  buildTool(report, 'report.wasm')
  for (const args of [['list'], ['list', '-fnames', 'protocols'], ['show', 'csv'], ['show', 'missing']]) {
    const expected = spawnSync('./dx', ['run', report, ...args], {encoding: 'utf8'})
    const actual = spawnSync('wasmtime', [...features, 'report.wasm', ...args], {cwd, encoding: 'utf8'})
    assert.equal(expected.status, args.includes('missing') ? 2 : 0, expected.stderr)
    assert.equal(actual.status, expected.status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  const checked = new Set()
  function buildExample(name) {
    const path = `examples/${name}.dx`
    buildTool(path, name + '.wasm')
    assert.ok(WebAssembly.validate(readFileSync(join(cwd, name + '.wasm'))), path)
    checked.add(name)
    return path
  }
  for (const [name, calls] of [
    ['measure', [
      [['-u', 'bytes', '🙂'], 0], [['--unit=utf16', '🙂'], 0], [['--help'], 0],
      [['--dx-complete', '--unit='], 0], [['--unit=wrong', 'x'], 2],
    ]],
    ['greet', [[[], 0], [['-lLfr'], 0], [['--language=es'], 2]]],
    ['scale', [
      [['-v', '0.1', '-v', '2'], 0], [['--factor=-1.5', '--value=2'], 0], [['-v', 'bad'], 2],
    ]],
    ['in-range', [
      [['--min=0.5', '--max=2'], 0, '0.25\n0.5\n1.5\n2\n2.1\n'],
      [['--min=1'], 1, '2\ninvalid\n'], [['--min=2', '--max=1'], 2],
    ]],
    ['json-total', [
      [[], 0, '{"payments":[{"paid":true,"cents":17},{"paid":false,"cents":9}]}\n'],
      [[], 1, '{"payments":[]}\n{"payments":[{}]}\n'], [[], 1, '{\n'],
    ]],
  ]) {
    const path = buildExample(name)
    for (const [args, status, input = ''] of calls) {
      const expected = spawnSync('./dx', ['run', path, ...args], {input})
      const actual = spawnSync('wasmtime', [...features, name + '.wasm', ...args], {cwd, input})
      assert.equal(expected.status, status, expected.stderr.toString())
      assert.equal(actual.status, status, actual.stderr.toString())
      assert.deepEqual(actual.stdout, expected.stdout)
      assert.deepEqual(actual.stderr, expected.stderr)
    }
  }
  // Use identical deterministic hosts without granting access to a real clock or child process.
  const time = buildExample('time')
  execFileSync('./dx', ['build', time, '-o', join(cwd, 'reference.wasm')])
  writeFileSync(join(cwd, 'clock.wat'), `(module (global $tick (mut i64) (i64.const 0))
    (func (export "now") (result i64)
      (global.set $tick (i64.add (global.get $tick) (i64.const 2500000)))
      (global.get $tick)))`, {flag: 'wx'})
  writeFileSync(join(cwd, 'process.wat'),
    '(module (func (export "run") (param i32 i32) (result i32) (i32.const 0)))', {flag: 'wx'})
  for (const [limit, status] of [['1ms', 1], ['3ms', 0]]) {
    for (const file of ['reference.wasm', 'time.wasm']) {
      const result = spawnSync('wasmtime', ['run', ...features,
        '--preload', 'wasi:clocks/monotonic-clock@0.2.0=clock.wat', '--preload', 'dx_process_v1=process.wat',
        file, '--max', limit, '/example'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, status, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr, '2.5 ms\n' + (status ? 'time: exceeded 1 ms\n' : ''))
    }
  }
  if (destination) {
    for (const file of readdirSync('examples')) {
      if (file.endsWith('.dx') && !checked.has(file.slice(0, -3))) buildExample(file.slice(0, -3))
    }
    console.log(`Validated ${checked.size} example commands with the release compiler`)
  }
  const locate = 'tools/locate.dx'
  buildTool(locate, 'locate.wasm')
  for (const [input, status] of [
    ['{"version":3,"sources":["a🙂.dx"],"mappings":"AAAA"}', 0],
    ['{"version":3,"sources":[17],"mappings":"AAAA"}', 1],
    ['{"version":3,"sources":[]}', 1],
    ['{"version":2147483648}', 1],
    ['[]', 1],
    ['{', 1],
  ]) {
    const options = {input, encoding: 'utf8'}
    const expected = spawnSync('./dx', ['run', locate, '0', '0x2'], options)
    const actual = spawnSync('wasmtime', [...features, 'locate.wasm', '0', '0x2'], {...options, cwd})
    assert.equal(expected.status, status, expected.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  buildTool(tool, 'command.wasm')
  for (const {input, output, status} of cases) {
    const cli = spawnSync('wasmtime', [...features, 'command.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(cli.status, status, cli.stderr)
    assert.equal(cli.stdout, status ? '' : output)
    assert.equal(cli.stderr, status ? output : '')
    const result = spawnSync('wasmtime', ['-W', 'gc=y,function-references=y,tail-call=y',
      '--invoke', 'main', 'json.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(result.status, status, result.stderr)
    // Wasmtime prints the unit result on normal return and nothing on proc_exit.
    assert.equal(result.stdout, status ? '' : output + '0\n')
    if (status) assert.equal(result.stderr, output)
  }
  if (destination) writeFileSync(destination, readFileSync(command), {flag: 'wx'})
  console.log(`dX rebuilt its compile entry twice byte for byte (${seed.length} bytes) and passed session checks`)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
