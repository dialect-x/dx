import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {foreignText} from './utf8.mjs'
/** Exercises the compiled CSV fixture with foreign text and an independent reader. */
export function checkCsv(compile, work) {
  const source = readFileSync('tests/csv-fixture.dx', 'utf8')
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source + `
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn unit [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))`))).exports
  const makeText = foreignText(work)
  assert.equal(api.malformed(makeText('x\ud800'), makeText('\udc00'), makeText('"a\udc00"')), 1)
  assert.equal(api['round-trip'](), 1)
  const s = api.encoded()
  const input = Array.from({length: api.length(s)}, (_, i) => String.fromCharCode(api.unit(s, i))).join('')
  execFileSync('python3', ['tests/csv-reference.py'], {input})
}
