import assert from 'node:assert/strict'
import {adapter} from './compiler.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const compiler = createCompiler(adapter())
const entry = 'main.dx'
const rounds = Number(process.argv[2] ?? 21)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2 === 1, 'Use an odd positive sample count')
const constant = i => '(fn f' + i + ' [] i32/T ' + (-1 - i) + ')'
const mixed = i => i % 2 ? '(fn f' + i + ' [(x i32/T)] i32/T x)' : constant(i)
const arithmetic = i => '(fn f' + i + ' [(x i32/T)] i32/T (i32/- (i32/* x 2) (i32/+ x ' + i + ')))'
const calls = i => {
  if (!i) return constant(i)
  const call = '(f' + (i - 1) + ')'
  return '(fn f' + i + ' [] i32/T ' + (i % 2 ? call : '(i32/+ 1 ' + call + ')') + ')'
}
const countdown = i => '(fn f' + i + ' [(x i32/T)] i32/T (if (= x 0) ' + i + ' (f' + i + ' (- x 1))))'
const bindings = i => '(fn f' + i + ' [(n i32/T)] i32/T (let/* [(x (+ n ' + i + ')) (y (- x 3))] (* x y)))'
const unit = i => '(fn f' + i + ' [(n i32/T)] unit/T (let _ (i32// ' + i + ' n) ()))'
const workloads = [
  [1, constant], [130, constant], [130, mixed], [130, arithmetic], [130, calls],
  [130, countdown], [130, bindings], [130, unit],
]
for (const [count, generate] of workloads) {
  const source = Array.from({length: count}, (_, i) => generate(i)).join('\n')
  measure(generate.name, count, () => compiler.compile({[entry]: source}, entry))
}

const command = '(fn main [] unit/T ())'
const dead = Array.from({length: 129}, (_, i) => constant(i)).join('\n')
for (const [count, source] of [[1, command], [130, dead + '\n' + command]]) {
  const bytes = measure('command', count, () => compiler.buildCommand({[entry]: source}, entry))
  assert.deepEqual(bytes, compiler.buildCommand({[entry]: command}, entry).bytes)
}

function measure(workload, count, compile) {
  const {bytes: expected, error} = compile()
  assert.ok(expected, error)
  assert.ok(WebAssembly.validate(expected))
  const samples = []
  for (let i = 0; i < rounds; i++) {
    const start = performance.now()
    const {bytes} = compile()
    samples.push(performance.now() - start)
    assert.deepEqual(bytes, expected)
  }
  const medianMs = samples.sort((a, b) => a - b)[Math.floor(rounds / 2)]
  console.log({workload, count, rounds, bytes: expected.length, medianMs})
  return expected
}
