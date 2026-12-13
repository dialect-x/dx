import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {existsSync, mkdtempSync, rmSync, unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixtureCompiler} from '../tools/moonbit.mjs'

const rounds = Number(process.argv[2] ?? 21)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2 === 1, 'Use an odd positive sample count')
const work = mkdtempSync(join(tmpdir(), 'dx-binary-'))
try {
  const compile = fixtureCompiler(work)
  const wat = join(work, 'client.wat')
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
    const modules = new Map()
    const paths = {
      assembled: () => compile(source, modules, 'wasm-tools'),
      direct: () => compile(source, modules),
    }
    measure(generate.name, count, paths)
  }

  const compiler = createCompilerSession(path => assert.fail(path))
  const entry = join(work, 'main.dx')
  const command = '(fn main [] unit/T ())'
  const dead = Array.from({length: 129}, (_, i) => constant(i)).join('\n')
  for (const [count, source] of [[1, command], [130, dead + '\n' + command]]) {
    measure('command', count, {
      assembled() {
        const input = compiler.compile_command(entry, source)
        return execFileSync('wasm-tools', ['strip', '-d', '^name$', '-'], {input})
      },
      direct() {
        const result = compiler.compile_command_fixture(entry, source)
        assert.match(result, /^wasm:/)
        return Buffer.from(result.slice(5), 'base64')
      },
    })
  }

  function measure(workload, count, paths) {
    const expected = paths.assembled()
    if (existsSync(wat)) unlinkSync(wat)
    assert.deepEqual(paths.direct(), expected)
    assert.ok(!existsSync(wat), 'Unexpected fallback to WAT')
    const samples = {assembled: [], direct: []}
    const order = Object.keys(paths)
    for (let i = 0; i < rounds; i++) {
      for (const key of order.reverse()) {
        const start = performance.now()
        const bytes = paths[key]()
        samples[key].push(performance.now() - start)
        assert.deepEqual(bytes, expected)
      }
    }
    const median = times => times.sort((a, b) => a - b)[Math.floor(rounds / 2)]
    console.log({workload, count, rounds, bytes: expected.length,
      assembledMs: median(samples.assembled), directMs: median(samples.direct)})
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}
