import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const standalone = process.argv[2] === '--compiler'
if (standalone) process.env.DX_COMPILER = resolve(process.argv[3])
else delete process.env.DX_COMPILER
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-source-map-'))
try {
  mkdirSync(join(work, 'bin'))
  const file = join(work, 'src #.dx')
  const wasm = join(work, 'bin', 'out #.wasm')
  const map = wasm + '.map'
  const helper = join(work, 'support.dx')
  if (!standalone) checkBootstrap(file, helper, wasm, map)
  checkTraps(file, helper, wasm, map)
} finally {
  rmSync(work, {recursive: true, force: true})
}

function checkBootstrap(file, helper, wasm, map) {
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
    assert.deepEqual(payload.sources, ['../support.dx', '../src%20%23.dx'])
    const listing = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
    const lines = listing.split('\n')
    const decoded = new SourceMap(payload)
    function exported(label) {
      return Number(new RegExp('\\(export "' + label + '" \\(func (\\d+)\\)\\)').exec(listing)[1])
    }
    const address = row => Number.parseInt(/\(;@([\da-f]+)/.exec(row)[1], 16)
    function verifyBody(index, path, line, column, firstColumn = column) {
      const first = lines.findIndex(row => row.includes('(func (;' + index + ';)'))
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
    verifyBody(exported('probe'), entryPath, expectedLine, expectedColumn, expectedColumn + source[4].indexOf('(u/greeting)') - 2)
    verifyBody(exported('label'), entryPath, 3, line.indexOf('"🙂"'))
    const greeting = verifyBody(exported('greeting'), depPath, 5 + helperShift, 2, declarations[5].indexOf('(message)'))
    const called = greeting.map(row => /\b(?:return_)?call (\d+)$/.exec(row)).filter(Boolean)
    assert.equal(called.length, 2)
    verifyBody(Number(called[0][1]), depPath, 1 + helperShift, 2)
    verifyBody(Number(called[1][1]), depPath, 3 + helperShift, 2)
    const segments = payload.mappings.split(',')
    assert.equal(segments.length, 12)
    // Every unmapped marker encodes just the generated delta (one VLQ field).
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    assert.deepEqual(segments.map(segment =>
      [...segment].filter(c => alphabet.indexOf(c) < 32).length), [4,1,4,4,1,4,1,4,4,1,4,1])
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
  assert.equal(WebAssembly.Module.customSections(new WebAssembly.Module(readFileSync(wasm)), 'sourceMappingURL').length, 0)

  // Follow each factory’s ref.func to the real binary body, including both specializations of the same capturing lambda and a named-function adapter.
  const captureSource = ['(fn (capture A) [(value A)] (-> A A)', '  (lambda [unused]', '    value))',
    '(fn plus [(x i32/T)] i32/T (+ x 1))', '(fn adapter [] (-> i32/T i32/T) plus)']
  writeFileSync(helper, captureSource.join('\n'))
  const factorySource = ['(module/exports explicit)', '(import support :as u)', '(import std/cli)',
    '(fn plain [] (-> i32/T i32/T)', '  (lambda [(x i32/T)] i32/T', '    (* x 2)))',
    '(fn main [] unit/T', '  (let/* [(a (plain)) (b (u/capture 10)) (c (u/adapter)) (t (u/capture "OK"))]',
    '    (do (cli/println (a (c (b 0)))) (cli/println (t "unused")))))',
    '(export "plain" plain)', '(export "adapter" u/adapter)',
    '(fn check [(flag bool/T)] unit/T', '  (if flag (trap) ()))',
    '(global callback funcref (ref/values check))', '(export "callback" (global callback))']
  writeFileSync(file, factorySource.join('\r\n'))
  execFileSync(dx, ['build', file, '--source-map', '-o', wasm])
  assert.equal(execFileSync('wasmtime', ['run', wasm], {encoding: 'utf8'}), '22\nOK\n')
  const payload = JSON.parse(readFileSync(map))
  const decoded = new SourceMap(payload)
  const wat = execFileSync('wasm-tools', ['print', '--print-offsets', wasm], {encoding: 'utf8'})
  const definitions = [...wat.matchAll(/^\(;@[\da-f]+\s+;\)  \(func (?:([$][^ ]+) )?\(;(\d+);\)[^\n]*\n([\s\S]*?)^\(;@([\da-f]+)\s+;\)  \)$/gm)]
  const firstInstruction = body => Number.parseInt(/^\(;@([\da-f]+)\s+;\)    (?!\(local )/m.exec(body)[1], 16)
  // The generated boolean adapter precedes the actual zero-result body.
  // Both consume an ordinal before the lambda definitions.
  const adapter = definitions.find(def => /^\$hostValues\d+$/.test(def[1]))
  const adapterStart = firstInstruction(adapter[3])
  assert.notEqual(decoded.findEntry(0, adapterStart).generatedColumn, adapterStart)
  const callback = definitions.find(def => def[1] === adapter[1].replace('hostValues', 'values'))
  const callbackStart = firstInstruction(callback[3])
  const checked = decoded.findEntry(0, callbackStart)
  assert.deepEqual([checked.generatedColumn, checked.originalSource, checked.originalLine, checked.originalColumn],
    [callbackStart, '../src%20%23.dx', factorySource.indexOf('  (if flag (trap) ()))'), 2])
  const closures = []
  for (const [, , index, body] of definitions) {
    const pos = decoded.findEntry(0, firstInstruction(body))
    if (pos.generatedColumn !== firstInstruction(body)) continue
    const target = /ref\.func (\$lambda\d+)/.exec(body)
    if (!target) continue
    const [, , , code, last] = definitions.find(def => def[1] === target[1])
    const start = firstInstruction(code)
    const loc = decoded.findEntry(0, start)
    if (wat.includes('(export "adapter" (func ' + index + '))')) {
      assert.notEqual(loc.generatedColumn, start)
      closures.push('adapter')
    } else {
      assert.equal(loc.generatedColumn, start)
      assert.equal(decoded.findEntry(0, Number.parseInt(last, 16) + 1).generatedColumn, Number.parseInt(last, 16) + 1)
      closures.push([loc.originalSource, loc.originalLine, loc.originalColumn].join(':'))
    }
  }
  assert.deepEqual(closures.sort(), ['adapter', '../src%20%23.dx:5:4', '../support.dx:2:4', '../support.dx:2:4'].sort())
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
