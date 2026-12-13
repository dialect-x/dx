import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {compilerBinary, createCompilerSession} from '../tools/compiler-session.mjs'

const samples = Number(process.argv[2] ?? 15)
assert.ok(Number.isInteger(samples) && samples > 0 && samples % 2 === 1)
const entry = resolve('_build/callback-inputs.dx')
let source
const binaries = [compilerBinary()]
if (process.argv[3]) binaries.unshift(readFileSync(process.argv[3]))
const shapes = {
  calls: [1, 32, 128],
  local: [16, 64, 128],
  named: [16, 64, 128],
  generic: [16, 64, 128],
  chain: [32, 256, 1024],
  nested: [16, 64, 256],
  direct: [64, 256, 1024],
  results: [64, 256, 1024],
}

if (process.argv[4]) assert.ok(Object.hasOwn(shapes, process.argv[4]), 'unknown workload')

function program(shape, size, annotated, edit) {
  if (shape === 'results') {
    // Typed parameters need no input hints. Looking for a possible result
    // at every binding used to scan the remaining chain over and over.
    const result = annotated ? 'i32/T ' : ''
    const bindings = Array.from({length: size}, (_, i) =>
      `(step${i} (lambda [(n i32/T)] ${result}(+ n 1)))`)
    return `(fn answer [] i32/T
  (let/* [
    ${bindings.join('\n    ')}]
    (step0 ${edit})))
(fn main [] unit/T (do (answer) ()))`
  }
  const arg = annotated ? '(n i32/T)' : 'n'
  if (shape === 'generic') {
    const names = Array.from({length: size}, (_, i) => 'step' + i)
    const bindings = names.map((name, i) => {
      const input = i % 2 ? 'bool/T' : 'i32/T'
      const param = annotated ? '(n ' + input + ')' : 'n'
      const body = i % 2 ? '(if n 42 0)' : '(+ n 1)'
      return `(${name} (lambda [${param}] ${body}))`
    })
    const calls = names.map((name, i) => i % 2
      ? `(through :x true :f ${name})` : `(through ${name} 41)`)
    return `(fn answer [] i32/T
  (let/* [
    ${bindings.join('\n    ')}]
    (do ${edit} ${calls.join(' ')})))
(fn (through A B) [(f (-> A B)) (x A)] B (f x))
(fn main [] unit/T (do (answer) ()))`
  }
  if (shape === 'local' || shape === 'named') {
    const names = Array.from({length: size}, (_, i) => 'step' + i)
    const bindings = names.map(name => `(${name} (lambda [${arg}] i32/T (+ n 1)))`)
    const receiver = `(run (lambda [(f (-> i32/T i32/T))] (f 41)))`
    const declaration = `(fn run [(f (-> i32/T i32/T))] i32/T (f 41))`
    if (shape === 'local') bindings.push(receiver)
    return `(fn answer [] i32/T
  (let/* [
    ${bindings.join('\n    ')}]
    (do ${edit} ${names.map(name => '(run ' + name + ')').join(' ')})))
${shape === 'named' ? declaration : ''}
(fn main [] unit/T (do (answer) ()))`
  }
  let value = String(edit)
  if (shape === 'chain') {
    value = '(let/* [(v0 ' + value + ')' +
      Array.from({length: size - 1}, (_, i) => ` (v${i + 1} v${i})`).join('') +
      `] v${size - 1})`
  } else if (shape === 'nested' || shape === 'direct') {
    value = '(let x '.repeat(size) + value + ' x)'.repeat(size)
  }
  if (shape === 'direct') {
    return `(fn answer [(flag bool/T)] i32/T
  (let offset 0
    (let step (lambda [${arg}] i32/T (+ n 1))
      (+ offset (step (if flag ${value} 0))))))
(fn main [] unit/T (do (answer true) ()))`
  }
  const call = `(let step (lambda [${arg}] (+ n 1)) (through ${value} step))`
  return `(fn (through A B) [(value A) (step (-> A B))] B (step value))
(fn answer [] i32/T
  (do ${Array(shape === 'calls' ? size : 1).fill(call).join('\n    ')}))
(fn main [] unit/T (do (answer) ()))`
}

console.log('median ms per changed source,', samples, 'samples')
console.log('shape size', binaries.length === 2 ? 'base-inferred base-typed inferred typed' : 'inferred typed')
for (const [shape, sizes] of Object.entries(shapes)) {
  if (process.argv[4] && shape !== process.argv[4]) continue
  for (const size of sizes) {
    // Separate resident sessions so each edit changes only the input literal.
    const runs = binaries.flatMap(binary => [false, true].map(annotated => ({
      compiler: createCompilerSession(() => source, binary), annotated, times: [],
    })))
    const order = runs.slice()
    for (let i = 0; i < samples + 5; i++) {
      for (const {compiler, annotated, times} of order) {
        source = program(shape, size, annotated, 100 + i)
        const start = performance.now()
        const diagnostic = compiler.check(entry)
        const time = performance.now() - start
        assert.equal(diagnostic, '')
        if (i >= 5) times.push(time)
      }
      order.reverse()
    }
    // Verify the same edit outside the timed loop, including the query
    // position in each spelling and an error after a successful check.
    let wat
    const errors = new Map()
    for (const {compiler, annotated} of runs) {
      source = program(shape, size, annotated, 41)
      assert.equal(compiler.check(entry), '')
      const column = source.split('\n')[2].indexOf(annotated || shape === 'results' ? '(n i32/T)' : '[n]') + 2
      assert.equal(compiler.type_at(entry, 3, column), 'i32/T')
      if (shape === 'local' || shape === 'named' || shape === 'generic') {
        const lastType = shape === 'generic' ? 'bool/T' : 'i32/T'
        const last = size + 2
        const lastColumn = column + String(size - 1).length - 1
        assert.equal(compiler.type_at(entry, last, lastColumn), lastType)
        source = program(shape, size, annotated, 42)
        assert.equal(compiler.check(entry), '')
        assert.equal(compiler.type_at(entry, last, lastColumn), lastType)
      }
      const output = compiler.compile_command(entry, source)
      wat ??= output
      assert.ok(output === wat, 'command output changed')
      source = source.replace('(+ n 1)', '(+ n false)')
      const diagnostic = compiler.check(entry)
      assert.ok(diagnostic)
      assert.equal(diagnostic, compiler.check_fresh(entry))
      if (errors.has(annotated)) assert.equal(diagnostic, errors.get(annotated))
      errors.set(annotated, diagnostic)
    }
    console.log(shape, size, ...runs.map(({times}) =>
      times.sort((a, b) => a - b)[Math.floor(samples / 2)].toFixed(3)))
  }
}
