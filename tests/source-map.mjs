import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

if (process.argv[2] === '--compiler') process.env.DX_COMPILER = resolve(process.argv[3])
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-source-map-'))
try {
  mkdirSync(join(work, 'bin'))
  const file = join(work, 'src #.dx')
  const wasm = join(work, 'bin', 'out #.wasm')
  const map = wasm + '.map'
  const helper = join(work, 'support.dx')
  checkModule(file, helper, wasm, map)
  checkForwarding(file, wasm, map)
  checkBodies(file, helper, wasm, map)
  checkClosures(file, helper, wasm, map)
  checkTraps(file, helper, wasm, map)
  checkSpecializations(file, helper, wasm, map)
  // Resolve a dash-prefixed source relative to the physical output directory.
  writeFileSync(join(work, '-trap #.dx'), '(fn main [] unit/T (trap))', {flag: 'wx'})
  mkdirSync(join(work, 'bin/sub'))
  symlinkSync('bin/sub', join(work, 'linked'))
  execFileSync(dx, ['build', '--source-map', './-trap #.dx', '-o', 'linked/test.wasm'], {cwd: work})
  assert.deepEqual(JSON.parse(readFileSync(join(work, 'bin/sub/test.wasm.map'))).sources, ['../../-trap%20%23.dx'])
  const trap = spawnSync(dx, ['run', '--source-map', './-trap #.dx'], {cwd: work, encoding: 'utf8'})
  assert.notEqual(trap.status, 0)
  assert.match(trap.stderr, /dX source locations\n  0: -trap%20%23\.dx:1:20\n$/)
} finally {
  rmSync(work, {recursive: true, force: true})
}

function checkModule(file, helper, wasm, map) {
  const ordinary = wasm + '.plain'
  writeFileSync(helper, ['(fn/private add [(x i32/T)] i32/T', '  (+ x 2))',
    '(fn forward [(x i32/T)] i32/T', '  (if (= x 0) (trap) (add x)))'].join('\n'), {flag: 'wx'})
  writeFileSync(file, ['(import support)', '(import/fn change "host" "change" [i32/T] i32/T)',
    '(fn move [(x i32/T)] i32/T (support/forward (change x)))'].join('\n'), {flag: 'wx'})
  execFileSync(dx, ['build', '--module', file, '-o', ordinary])
  execFileSync(dx, ['build', '--module', file, '--source-map', '-o', wasm])
  const strip = path => execFileSync('wasm-tools', ['strip', '--all', path])
  assert.deepEqual(strip(wasm), strip(ordinary))
  const compiled = new WebAssembly.Module(readFileSync(wasm))
  assert.deepEqual(WebAssembly.Module.exports(compiled), [{name: 'move', kind: 'function'}])
  assert.equal(WebAssembly.Module.customSections(compiled, 'name').length, 1)
  assert.equal(WebAssembly.Module.customSections(compiled, 'sourceMappingURL').length, 1)
  const {move} = new WebAssembly.Instance(compiled, {host: {change: x => 2 * x}}).exports
  assert.equal(move(20), 42)
  assert.throws(() => move(0), WebAssembly.RuntimeError)
  const decoded = new SourceMap(JSON.parse(readFileSync(map)))
  const wat = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
  assert.match(wat, /\(func \$support\/add /)
  const [, hex] = /^\(;@([\da-f]+)\s+;\) +unreachable$/m.exec(wat)
  const pos = decoded.findEntry(0, Number.parseInt(hex, 16))
  assert.deepEqual([pos.originalSource, pos.originalLine, pos.originalColumn], ['../support.dx', 3, 14])
  // A mapped command for the same source must never supply a module's exports.
  writeFileSync(file, '(fn main [] unit/T ())\n(fn answer [] i32/T 42)\n')
  for (const flags of [[], ['--module'], []]) {
    execFileSync(dx, ['build', ...flags, '--source-map', file, '-o', wasm])
    const names = WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(wasm))).map(x => x.name)
    assert.equal(names.includes('_start'), !flags.length)
    assert.equal(names.includes('answer'), !!flags.length)
  }
}

function checkForwarding(file, wasm, map) {
  const ordinary = wasm + '.plain'
  const strip = path => execFileSync('wasm-tools', ['strip', '--all', path])
  for (const late of [false, true]) {
    const source = [
      '(fn/private twice [(x i32/T) (step (-> i32/T i32/T))] i32/T',
      '  (step (step x)))',
      '(fn/private relay [(x i32/T) (step (-> i32/T i32/T))] i32/T (twice x step))',
      '(fn/private late [(x i32/T)] i32/T (relay x (lambda [y] (- y 2))))',
      '(fn/private next [(x i32/T)] i32/T (late x))',
      '(fn run [(n i32/T)] i32/T',
      '  (+ (relay 1 (lambda [x] (+ x n))) ' + (late ? '(next n)' : '0') + '))',
    ]
    writeFileSync(file, source.join('\n'))
    execFileSync(dx, ['build', '--module', file, '-o', ordinary])
    execFileSync(dx, ['build', '--module', file, '--source-map', '-o', wasm])
    assert.deepEqual(strip(wasm), strip(ordinary))
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm))).exports
    for (const n of [10, 30]) assert.equal(run(n), 1 + 2 * n + (late ? n - 4 : 0))
    const decoded = new SourceMap(JSON.parse(readFileSync(map)))
    const wat = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
    const twice = wat.split('(func $twice ')[1].split(/\n\(;@[\da-f]+\s+;\)  \)/)[0]
    const calls = [...twice.matchAll(/^\(;@([\da-f]+)\s+;\) +((?:return_)?call(?:_ref)?) /gm)]
    assert.deepEqual(calls.map(row => row[2]), late ? ['call_ref', 'return_call_ref'] : ['call', 'return_call'])
    for (const [index, [, hex]] of calls.entries()) {
      const offset = Number.parseInt(hex, 16)
      const column = index ? 2 : 8
      for (const relative of [0, 1]) {
        const pos = decoded.findEntry(0, offset + relative)
        assert.deepEqual([pos.generatedColumn, pos.originalLine, pos.originalColumn], [offset, 1, column])
      }
      assert.equal(decoded.findEntry(0, offset + 2).generatedColumn, offset + 2)
    }
  }
}

function checkBodies(file, helper, wasm, map) {
  const declarations = ['(fn/private message [] text/T', '  "🙂")',
    '(fn (identity A) [(x A)] A', '  x)', '(fn greeting [] text/T', '  (identity (message)))']
  writeFileSync(helper, declarations.join('\n'))
  const line = '(fn label [] text/T "🙂") (fn main [] unit/T  '
  // The dead import and its local boolean adapter shift different index spaces.
  // Neither should occupy an ordinal in the emitted source map.
  const source = ['(import/fn dormant "unused" "flag" [] bool/T)', '(import std/cli)', '(import support :as u)', line,
    '  (let s (label) (cli/println (u/greeting))))', '(export "probe" main)',
    '(export "label" label)', '(export "greeting" u/greeting)']
  function verify(expectedLine, expectedColumn, helperShift = 0) {
    execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
    const bytes = readFileSync(wasm)
    const compiled = new WebAssembly.Module(bytes)
    assert.equal(WebAssembly.Module.customSections(compiled, 'name').length, 1)
    const [section] = WebAssembly.Module.customSections(compiled, 'sourceMappingURL')
    const url = 'out%20%23.wasm.map'
    assert.deepEqual([...new Uint8Array(section)], [url.length, ...Buffer.from(url)])
    const payload = JSON.parse(readFileSync(map))
    assert.equal(payload.file, 'out #.wasm')
    const paths = ['../support.dx', '../src%20%23.dx']
    assert.deepEqual(payload.sources, paths.reverse())
    assert.ok(!WebAssembly.Module.imports(compiled).some(item => item.module === 'unused'))
    const listing = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
    const lines = listing.split('\n')
    const decoded = new SourceMap(payload)
    function exported(label) {
      return new RegExp('\\(export "' + label + '" \\(func ([^ )]+)\\)\\)').exec(listing)[1]
    }
    const address = row => Number.parseInt(/\(;@([\da-f]+)/.exec(row)[1], 16)
    function verifyBody(index, path, line, column, firstColumn = column) {
      const header = index.startsWith('$') ? '(func ' + index + ' (;' : '(func (;' + index + ';)'
      const first = lines.findIndex(row => row.includes(header))
      assert.ok(first >= 0)
      const last = lines.findIndex((row, i) => i > first && /^\(;@[\da-f]+\s+;\)  \)$/.test(row))
      const instructions = lines.slice(first + 1, last).filter(row => !row.includes('(local '))
      const start = address(instructions[0])
      const end = address(lines[last]) + 1
      const position = decoded.findEntry(0, start)
      assert.equal(position.generatedColumn, start)
      assert.equal(position.originalSource, path)
      assert.equal(position.originalLine, line)
      assert.equal(position.originalColumn, firstColumn)
      const restored = decoded.findEntry(0, end - 1)
      assert.equal(restored.originalSource, path)
      assert.equal(restored.originalLine, line)
      assert.equal(restored.originalColumn, column)
      assert.equal(decoded.findEntry(0, end).generatedColumn, end)
      return instructions
    }
    const entryPath = '../src%20%23.dx', depPath = '../support.dx'
    // The unused label call contributes no instructions or source positions.
    const firstCall = '(u/greeting)'
    verifyBody(exported('probe'), entryPath, expectedLine, expectedColumn, expectedColumn + source[4].indexOf(firstCall) - 2)
    verifyBody(exported('label'), entryPath, 3, line.indexOf('"🙂"'))
    const greeting = verifyBody(exported('greeting'), depPath, 5 + helperShift, 2, declarations[5].indexOf('(message)'))
    const called = greeting.map(row => /\b(?:return_)?call (\S+)$/.exec(row)).filter(Boolean)
    assert.equal(called.length, 2)
    verifyBody(called[0][1], depPath, 1 + helperShift, 2)
    verifyBody(called[1][1], depPath, 3 + helperShift, 2)
    const segments = payload.mappings.split(',')
    const fields = [4,4,4,1,4,1,4,4,4,1,4,1,4,1]
    // Every unmapped marker encodes just the generated delta (one VLQ field).
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    assert.deepEqual(segments.map(segment =>
      [...segment].filter(c => alphabet.indexOf(c) < 32).length), fields)
    assert.equal(execFileSync('wasmtime', ['run', wasm], {encoding: 'utf8'}), '🙂\n')
    return bytes
  }
  writeFileSync(file, source.join('\r\n'))
  const first = verify(4, 2)
  // Ten supplementary characters, four ASCII characters and ".map" give a 128-byte percent-encoded URL.
  // Both nested lengths now need two bytes.
  const longName = '🙂'.repeat(10) + '.bin'
  const longPath = join(work, 'bin', longName)
  execFileSync(dx, ['build', '--source-map', file, '-o', longPath])
  const longModule = new WebAssembly.Module(readFileSync(longPath))
  const [section] = WebAssembly.Module.customSections(longModule, 'sourceMappingURL')
  const encoded = Buffer.from(encodeURIComponent(longName + '.map'))
  assert.equal(encoded.length, 128)
  assert.deepEqual([...new Uint8Array(section)], [0x80, 1, ...encoded])
  assert.deepEqual(verify(4, 2), first)
  writeFileSync(file, source.join('\r\n').replace(line + '\r\n  ', line))
  verify(3, line.length)
  writeFileSync(helper, "\n" + declarations.join("\n"))
  verify(3, line.length, 1)
  const before = [readFileSync(wasm), readFileSync(map)]
  for (const format of ['wat', 'native']) {
    assert.equal(spawnSync(dx, ['build', file, '--format', format, '-o', wasm, '--source-map']).status, 2)
  }
  writeFileSync(file, '(fn main [] bool/T false)')
  assert.equal(spawnSync(dx, ['build', file, '-o', wasm, '--source-map']).status, 1)
  assert.deepEqual([readFileSync(wasm), readFileSync(map)], before)
  writeFileSync(file, source.join('\n'))
  execFileSync(dx, ['build', file, '-o', wasm])
  const plain = new WebAssembly.Module(readFileSync(wasm))
  for (const section of ['sourceMappingURL', 'name']) {
    assert.equal(WebAssembly.Module.customSections(plain, section).length, 0)
  }
}

function checkClosures(file, helper, wasm, map) {
  // Follow each factory’s immutable code global to its capturing lambda or named-function adapter.
  const captureSource = ['(fn (capture A) [(value A)] (-> A A)', '  (lambda [unused]', '    value))',
    '(fn plus [(x i32/T)] i32/T (+ x 1))', '(fn adapter [] (-> i32/T i32/T) plus)']
  writeFileSync(helper, captureSource.join('\n'))
  const factorySource = ['(module/exports explicit)', '(import support :as u)', '(import std/cli)',
    '(fn plain [] (-> i32/T i32/T)', '  (lambda [(x i32/T)] i32/T', '    (* x 2)))',
    '(fn main [] unit/T', '  (let/* [(a (plain)) (b (u/capture 10)) (c (u/adapter)) (t (u/capture "OK"))]',
    '    (do (cli/println (a (c (b 0)))) (cli/println (t "unused")))))',
    '(export "plain" plain)', '(export "adapter" u/adapter)',
    '(fn check [(flag bool/T)] unit/T', '  (if/likely flag (trap) ()))',
    '(global callback funcref (ref/values check))', '(export "callback" (global callback))']
  const nested = factorySource.length
  factorySource.push('(fn make [] (-> i32/T (-> i32/T i32/T))',
    '  (lambda [x]', '    (lambda [y]', '      (+ x y))))', '(export "make" make)')
  writeFileSync(file, factorySource.join('\r\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  assert.equal(execFileSync('wasmtime', ['run', wasm], {encoding: 'utf8'}), '22\nOK\n')
  const payload = JSON.parse(readFileSync(map))
  const decoded = new SourceMap(payload)
  const wat = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
  const definitions = [...wat.matchAll(/^\(;@[\da-f]+\s+;\)  \(func (?:([$][^ ]+) )?\(;(\d+);\)[^\n]*\n([\s\S]*?)^\(;@([\da-f]+)\s+;\)  \)$/gm)]
  const firstInstruction = body => Number.parseInt(/^\(;@([\da-f]+)\s+;\)    (?!\(local )/m.exec(body)[1], 16)
  // The standalone native entry includes both normalization and the mapped function body.
  {
    const names = definitions.map(def => def[1])
    for (const name of ['$main', '$support/plus', '$support/plus/adapter', '$initialize', '$_start']) {
      assert.ok(names.includes(name), name)
    }
    for (const type of ['i32/T', 'text/T']) {
      const factory = '$support/capture<' + type + '>'
      assert.ok(names.includes(factory), factory)
      assert.ok(names.includes(factory + '/lambda@' + captureSource.join('\n').indexOf('(lambda')), factory)
    }
  }
  const adapter = definitions.find(def => def[1] === '$check/values')
  const adapterStart = firstInstruction(adapter[3])
  assert.notEqual(decoded.findEntry(0, adapterStart).generatedColumn, adapterStart)
  const callback = adapter
  assert.match(callback[3], /@metadata\.code\.branch_hint "\\01"\)\s+\(;@[\da-f]+\s+;\)\s+if\b/)
  const body = callback[3].split(/local\.set 0\n/)[1]
  assert.ok(body)
  const callbackStart = firstInstruction(body)
  const checked = decoded.findEntry(0, callbackStart)
  assert.deepEqual([checked.generatedColumn, checked.originalSource, checked.originalLine, checked.originalColumn],
    [callbackStart, '../src%20%23.dx', factorySource.indexOf('  (if/likely flag (trap) ()))'), 2])
  const slots = new Map()
  for (const [, slot, name] of wat.matchAll(/\(global \(;(\d+);\) \(ref \d+\) ref\.func (\$\S+)\)$/gm)) {
    slots.set(slot, name)
  }
  const closures = []
  for (const [, , , body] of definitions) {
    const pos = decoded.findEntry(0, firstInstruction(body))
    if (pos.generatedColumn !== firstInstruction(body)) continue
    const load = /global\.get (\d+)$/m.exec(body)
    const target = load && slots.get(load[1])
    if (!target) continue
    const [, , , code, last] = definitions.find(def => def[1] === target)
    const start = firstInstruction(code)
    const loc = decoded.findEntry(0, start)
    if (target === '$support/plus/adapter') {
      assert.notEqual(loc.generatedColumn, start)
      closures.push('adapter')
    } else {
      assert.equal(loc.generatedColumn, start)
      assert.equal(decoded.findEntry(0, Number.parseInt(last, 16) + 1).generatedColumn, Number.parseInt(last, 16) + 1)
      closures.push([loc.originalSource, loc.originalLine, loc.originalColumn].join(':'))
    }
  }
  assert.deepEqual(closures.sort(), [
    'adapter', '../src%20%23.dx:5:4', '../support.dx:2:4', '../support.dx:2:4',
    `../src%20%23.dx:${nested + 2}:4`, `../src%20%23.dx:${nested + 3}:6`,
  ].sort())
}

function checkSpecializations(file, helper, wasm, map) {
  const library = [
    '(fn/private (pick A) [(x A) (y A)] A x)',
    '(fn (run A) [(v A)] A',
    '  (pick :y (pick v v)',
    '    :x (pick (pick v v) (pick v v))))',
  ]
  writeFileSync(helper, library.join('\r\n'))
  const immediately = '(fn next [(n i32/T)] i32/T (let x (+ n 1) (u/run x)))'
  writeFileSync(file, [
    '(import support :as u)',
    '(fn number [] i32/T (u/run 42))',
    '(fn flag [] bool/T (u/run true))',
    '(export "number" number)',
    '(export "flag" flag)',
    immediately, '(export "next" next)',
    '(fn main [] unit/T ())',
  ].join('\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  const decoded = new SourceMap(JSON.parse(readFileSync(map)))
  const listing = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
  // The call starts exactly where a separate local.get would have started.
  const call = /local\.tee 1\n\(;@([\da-f]+)\s+;\) +return_call \$support\/run<i32\/T>/.exec(listing)
  assert.ok(call)
  const offset = Number.parseInt(call[1], 16)
  const next = decoded.findEntry(0, offset)
  assert.deepEqual([next.generatedColumn, next.originalLine, next.originalColumn], [offset, 5, immediately.indexOf('(u/run')])
  const sites = new Map([['i32/T', []], ['bool/T', []]])
  const calls = /^\(;@([\da-f]+)\s+;\) +(call|return_call) \$support\/pick<([^>]+)>$/gm
  for (const [, hex, opcode, type] of listing.matchAll(calls)) {
    const offset = Number.parseInt(hex, 16)
    const pos = decoded.findEntry(0, offset)
    assert.equal(pos.generatedColumn, offset)
    assert.equal(pos.originalSource, '../support.dx')
    sites.get(type).push([opcode, pos.originalLine, pos.originalColumn])
  }
  // Evaluate y before x and both inner calls before their parent in each specialization.
  for (const [type, actual] of sites) {
    assert.deepEqual(actual, [
      ['call', 2, 11], ['call', 3, 13], ['call', 3, 24], ['call', 3, 7], ['return_call', 2, 2],
    ], type)
  }
}

function checkTraps(file, helper, wasm, map) {
  const trapSource = ['(fn choose [(bad bool/T)] unit/T', '  (if bad', '    (  trap)', '    (trap)))',
    '(fn make [] (-> bool/T unit/T)', '  (lambda [bad]', '    (if bad (trap) ())))',
    '(fn shared [(bad bool/T)] unit/T',
    '  (let check (lambda [(x bool/T)] (if (and x bad) (trap) ()))',
    '    (do (check false) (check bad))))']
  writeFileSync(helper, trapSource.join('\r\n'))
  writeFileSync(file, ['(import support :as u)', '(fn probe [(bad bool/T)] unit/T',
    '  (do "unreachable (;dx.trap 0 0;)"',
    '    (u/shared false)',
    '    (let f (u/make) (if bad (u/choose true) (f false)))))',
    '(export "probe" probe)', '(fn main [] unit/T (probe false))'].join('\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  const trapMap = new SourceMap(JSON.parse(readFileSync(map)))
  const trapWat = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
  const mappedTraps = []
  for (const [, hex] of trapWat.matchAll(/^\(;@([\da-f]+)\s+;\) +unreachable$/gm)) {
    const offset = Number.parseInt(hex, 16)
    const pos = trapMap.findEntry(0, offset)
    if (pos.generatedColumn !== offset || pos.originalSource !== '../support.dx') continue
    const restored = trapMap.findEntry(0, offset + 1)
    assert.equal(restored.generatedColumn, offset + 1)
    assert.equal(restored.originalSource, pos.originalSource)
    mappedTraps.push([pos.originalLine, pos.originalColumn, restored.originalLine, restored.originalColumn])
  }
  const sharedLine = trapSource.findIndex(line => line.includes("(let check"))
  const sharedColumn = form => trapSource[sharedLine].indexOf(form)
  assert.deepEqual(mappedTraps.sort(), [[2, 4, 1, 2], [3, 4, 1, 2], [6, 12, 6, 4],
    [sharedLine, sharedColumn("(trap)"), sharedLine, sharedColumn("(if")]].sort())
  assert.equal(execFileSync('wasmtime', ['run', wasm], {encoding: 'utf8'}), '')
}
