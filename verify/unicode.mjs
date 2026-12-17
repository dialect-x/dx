import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {compileStandalone} from '../tools/standalone.mjs'

const [compiler, file] = process.argv.slice(2)
assert(compiler && file, 'Usage: node verify/unicode.mjs COMPILER.wasm CaseFolding.txt')
execFileSync(process.execPath, ['tools/unicode.mjs', file])
const expected = new Map()
for (const [, key, sequence] of readFileSync(file, 'utf8').matchAll(/^([A-F0-9]+); [CF]; ([A-F0-9 ]+);/gm)) {
  expected.set(parseInt(key, 16), String.fromCodePoint(...sequence.split(' ').map(s => parseInt(s, 16))))
}
assert.equal(expected.size, 1585)

const dir = mkdtempSync(join(tmpdir(), 'dx-unicode-'))
try {
  process.env.DX_CACHE_DIR = join(dir, 'cache')
  const path = join(dir, 'probe.dx')
  const compile = (...names) => compileStandalone(resolve(compiler), path, 'emit', {names})
  const base = '(fn value [] i32/T 42)\n'
  writeFileSync(path, base, {flag: 'wx'})
  const original = compile('value')
  writeFileSync(path, '(import std/unicode)\n' + base)
  assert.deepEqual(compile('value'), original)
  console.log('Identical unused import build in bytes:', original.length)
  writeFileSync(path, [
    '(import std/array)',
    '(import std/unicode)',
    '(memory scratch 1)',
    '(export "memory" (memory scratch))',
    '(fn/private send [(s text/T) (i i32/T)] i32/T',
    '  (if (= i (text/code-unit-length s)) i',
    '    (do',
    '      (memory/store-i16 scratch (* i 2) (text/code-unit-at s i))',
    '      (send s (+ i 1)))))',
    '(fn fold [(n i32/T)] i32/T',
    '  (let data (array/init n (lambda [i] (memory/load-u16 scratch (* i 2))))',
    '    (send (unicode/fold-case (text/from-code-units data 0 n)) 0)))',
  ].join('\n'))
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile('fold'))).exports
  const memory = Buffer.from(api.memory.buffer)
  function fold(input) {
    memory.write(input, 'utf16le')
    return memory.toString('utf16le', 0, api.fold(input.length) * 2)
  }
  for (let start = 0; start < 0x110000; start += 2048) {
    if (start === 0xd800) continue
    let source = '', result = ''
    for (let i = start; i < start + 2048; i++) {
      const character = String.fromCodePoint(i)
      source += character
      result += expected.get(i) ?? character
    }
    assert.equal(fold(source), result, 'Mapping at block ' + start)
    assert.equal(fold(result), result, 'Idempotence at block ' + start)
  }
  console.log('Verified all Unicode scalars and idempotence')
} finally {
  rmSync(dir, {recursive: true, force: true})
}
