// Keep the enum parameters dynamic and vary only the number of cases.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const [adapter] = process.argv.slice(2)
if (!adapter) throw new Error('Usage: node bench/enum-size.mjs ADAPTER.wasm')
const compiler = createCompiler(new WebAssembly.Module(readFileSync(adapter)), moduleSnapshot('std'))
const entry = 'enum-size.dx'
const operations = [
  ['values', 'enum/Values', '', '(array/T Mode)', '((enum/values Mode))'],
  ['same', '', '(a Mode) (b Mode)', 'bool/T', '(equal/same a b)'],
  ['code', 'hash/Hash', '(value Mode)', 'i32/T', '(hash/of value)'],
  ['compare', 'order/Ord', '(a Mode) (b Mode)', 'order/T', '(order/compare a b)'],
]
const results = []
for (const [name, trait, params, result, call] of operations) {
  const extra = trait ? `(import std/${trait.split('/')[0]})\n` : ''
  const values = name === 'values'
  const counts = values ? [1, 2, 7, 8, 9, 10, 32, 128, 10001] : [1, 2, 8, 32, 128]
  for (const count of counts) {
    const cases = Array.from({length: count}, (_, i) => `(Case${i})`).join(' ')
    const imports = values ? extra : '(import std/equal)\n' + extra
    const traits = values ? trait : 'equal/Eq ' + trait
    const source = `${imports}(enum Mode ${cases} :derive [${traits}])
(fn ${name} [${params}] ${result} ${call})
(export "${name}" ${name})
(fn main [] unit/T ())`
    const {bytes: input, error} = compiler.buildCommand({[entry]: source}, entry)
    assert.ok(input, error)
    const wasm = execFileSync('wasm-tools', ['strip', '-d', '^name$', '-'], {input})
    const module = new WebAssembly.Module(wasm)
    assert.deepEqual(WebAssembly.Module.exports(module).map(e => e.name).sort(), ['_start', name])
    const sections = execFileSync('wasm-tools', ['objdump', '-'], {input: wasm, encoding: 'utf8'})
    const codeBytes = Number(/^ +code +\|[^\n]+?\| +(\d+) bytes/m.exec(sections)[1])
    const typeBytes = Number(/^ +types +\|[^\n]+?\| +(\d+) bytes/m.exec(sections)[1])
    results.push({name, count, bytes: wasm.length, typeBytes, codeBytes})
  }
}
console.table(results)
