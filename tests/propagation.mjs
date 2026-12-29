import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {compileStandalone} from '../tools/standalone.mjs'

/** Checks return values and evaluation order on failure and success. */
export function checkPropagation(emit) {
  function compare(expected, source, result = 'i32/T') {
    const input = '(import std/result :as r) ' + source
    const cases = expected.length === 1 ? [[]] : [[0], [1]]
    const bytes = emit(input, cases, cases[0].length ? `(-> bool/T ${result})` : `(-> ${result})`, expected)
    const module = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.imports(module), [])
    assert.deepEqual(WebAssembly.Module.exports(module), [{name: 'f', kind: 'function'}])
    const {f} = new WebAssembly.Instance(module).exports
    assert.equal(f.length, cases[0].length)
    assert.deepEqual(cases.map(args => f(...args)), expected, input)
  }
  const source = `(fn source [(ok bool/T)] (r/T i32/T i32/T)
    (if ok (variant _ Ok 41) (raise 17))) `
  // The failure exits with pending operands and a different success layout.
  compare([17, 3], source + `(fn add [(a i32/T) (b i32/T)] i32/T (+ a b))
    (fn run [(ok bool/T)] (r/T text/T i32/T)
      (let n (add :b (+ 1 (try/result (source ok))) :a 2)
        (variant _ Ok (if (= n 44) "yes" "no"))))
    (export/fn f [(ok bool/T)] i32/T
      (match (run ok) ((Ok s) (text/code-unit-length s)) ((Err n) n)))`)
  compare([1, 0], source + `(fn run [(v (r/T i32/T i32/T))] (r/T i32/T i32/T)
      (variant _ Ok (try/result v)))
    (export/fn f [(ok bool/T)] bool/T (let v (source ok) (ref/same v (run v))))`, 'bool/T')
  compare([25, 41], source + `(fn adjust [(n i32/T)] i32/T (+ n 8))
    (fn run [(ok bool/T)] (r/T i32/T i32/T)
      (variant _ Ok (try/result (source ok) :map-error adjust)))
    (export/fn f [(ok bool/T)] i32/T
      (match (run ok) ((Ok x) x) ((Err e) e)))`)
  compare([1128, 141], source + `(export/struct Log [(mut n i32/T)])
    (fn run [(ok bool/T) (log Log)] (r/T i32/T i32/T)
      (variant _ Ok (try/result (do (set log n (+ (get log n) 1)) (source ok))
        :map-error (lambda [e] (do (set log n (+ (get log n) 10)) (+ e (get log n)))))))
    (export/fn f [(ok bool/T)] i32/T
      (let log (new Log 0)
        (let v (run ok log) (+ (* 100 (get log n)) (match v ((Ok x) x) ((Err e) e))))))`)
  compare([118, 41], source + `(fn run [(ok bool/T)] (r/T i32/T i32/T)
      (variant _ Ok (try/result (source ok)
        :map-error (lambda [e] (do (while true (if ok () (return (+ e 1)))) 0)))))
    (export/fn f [(ok bool/T)] i32/T
      (match (run ok) ((Ok x) x) ((Err e) (+ 100 e))))`)
  compare([26, 41], source + `(fn run [(ok bool/T) (translate (-> i32/T i32/T))] (r/T i32/T i32/T)
      (variant _ Ok (try/result (source ok) :map-error translate)))
    (export/fn f [(ok bool/T)] i32/T
      (match (run ok (lambda [x] (if ok (trap) (+ x 9)))) ((Ok x) x) ((Err e) e)))`)
  // A raise in a mapper exits the mapper and becomes the outer error payload.
  compare([17, 41], source + `(fn run [(ok bool/T)] (r/T i32/T (r/T bool/T i32/T))
      (variant _ Ok (try/result (source ok)
        :map-error (lambda [e] (match e
          (17 (if ok (variant _ Ok true) (raise e)))
          (_ (variant _ Ok false)))))))
    (export/fn f [(ok bool/T)] i32/T
      (match (run ok) ((Ok x) x) ((Err (Err e)) e) (_ 0)))`)
  const option = '(import std/option :as o) (export/type (Maybe T) (o/T T)) '
  const optional = option + `(fn input [(ok bool/T)] (Maybe i32/T)
    (if ok (variant _ Some 7) (variant _ None))) `
  compare([-1, 3], optional + `(fn run [(ok bool/T)] (Maybe text/T)
      (match ok (_ (let x (try/option (input ok)) (variant _ Some (if (= x 7) "yes" "no"))))))
    (export/fn f [(ok bool/T)] i32/T
      (match (run ok) ((Some s) (text/code-unit-length s)) ((None) -1)))`)
  compare([1, 0], optional + `(fn run [(v (Maybe i32/T))] (Maybe i32/T)
      (variant _ Some (+ 1 (try/option v))))
    (export/fn f [(ok bool/T)] bool/T (let v (input ok) (ref/same v (run v))))`, 'bool/T')
  compare([1103, 107], optional + `(export/struct Log [(mut n i32/T)])
    (fn run [(ok bool/T) (log Log)] (r/T i32/T i32/T)
      (let n (try/option (do (set log n (+ (get log n) 1)) (input ok))
        :error (do (set log n (+ (get log n) 10)) 3))
        (variant _ Ok n)))
    (export/fn f [(ok bool/T)] i32/T
      (let log (new Log 0)
        (let v (run ok log) (+ (* 100 (get log n)) (match v ((Ok x) x) ((Err e) e))))))`)
  compare([42, 7], optional + `(fn run [(ok bool/T)] (r/T i32/T i32/T)
      (variant _ Ok (try/option (input ok) :error (raise 42))))
    (export/fn f [(ok bool/T)] i32/T (match (run ok) ((Ok x) x) ((Err e) e)))`)
  compare([0, 11], option + `(fn run [(n (Maybe i32/T) :optional)] (Maybe i32/T)
      (variant _ Some (+ 1 (try/option n))))
    (export/fn f [(ok bool/T)] i32/T
      (match (if ok (run :n 10) (run)) ((Some n) n) ((None) 0)))`)
  compare([1], option + `(fn run [] (Maybe i32/T)
      (variant _ Some (try/option (variant _ None))))
    (export/fn f [] bool/T (match (run) ((None) true) (_ false)))`, 'bool/T')
}

if (import.meta.main) {
  const [, , adapter, command] = process.argv
  if (!adapter || !command) throw new Error('Usage: node tests/propagation.mjs ADAPTER.wasm COMMAND.wasm')
  const compiler = createCompiler(new WebAssembly.Module(readFileSync(adapter)), moduleSnapshot('std'))
  const root = mkdtempSync(join(tmpdir(), 'dx propagation '))
  try {
    let count = 0
    function emit(input, signature) {
      const entry = 'case-' + count++ + '.dx'
      const file = join(root, entry)
      writeFileSync(file, input, {flag: 'wx'})
      const invoke = kind => compileStandalone(command, file, kind, {names: ['f']})
      const lines = input.split('\n')
      const line = lines.findIndex(line => line.includes('(export/fn f '))
      const column = lines[line].indexOf('(export/fn f ') + '(export/fn '.length + 1
      const project = compiler.snapshot({[entry]: input})
      assert.equal(invoke('signature').toString().trimEnd(), signature, input)
      assert.deepEqual(project.typeAt(entry, line + 1, column), {ok: true, type: signature})
      const bytes = invoke('emit')
      const result = project.compile(entry, 'f', true)
      assert.ifError(result.error)
      assert.ok(bytes.equals(result.bytes), input)
      return bytes
    }
    checkPropagation((input, _, signature) => emit(input, signature))
    assert.equal(count, 13)

    const prefix = '(import std/result :as r)\n'
    const program = failure => prefix + `(export/import/fn next "host" "next" [] i32/T)
(fn run [(ok bool/T)] (r/T i32/T i32/T)
  (if ok (variant _ Ok 7) ${failure}))
(export/fn f [(ok bool/T)] i32/T
  (match (run ok) ((Ok n) n) ((Err e) e)))`
    const signature = '(-> bool/T i32/T)'
    const raised = emit(program('(raise (next))'), signature)
    const returned = emit(program('(return (variant _ Err (next)))'), signature)
    assert.ok(raised.equals(returned))
    let calls = 0
    const {f} = new WebAssembly.Instance(new WebAssembly.Module(raised), {host: {next: () => ++calls}}).exports
    assert.equal(f(1), 7)
    assert.equal(calls, 0)
    assert.equal(f(0), 1)
    assert.equal(calls, 1)

    const programs = count
    for (const [declaration, expected] of [
      [`(export/fn (reject T) [(value T)] (r/T T bool/T) (raise 1))
(export/fn f [] i32/T 42)`, "2:57: argument 1 of 'raise' expects bool/T, got i32/T"],
      [`(export/fn f [(v (r/T i32/T bool/T))] (r/T text/T i32/T)
  (r/or-else v (lambda [(e bool/T)] (r/T text/T i32/T) (raise 0))))`,
        "3:37: lambda result expects (r/T i32/T i32/T), got (r/T text/T i32/T)"],
      [`(export/fn f [] unit/T (let g (lambda [(x (r/T i32/T text/T)) (y (r/T i32/T bool/T))]
  (do (try/result x) (variant r/T Ok (try/result y)))) ()))`,
        "3:50: 'try/result' cannot propagate bool/T because this lambda returns errors of type text/T"],
      ['(export/fn f [] i32/T (raise 1))', "2:24: 'raise' requires a function or lambda returning r/T, got i32/T"],
      ['(export/fn f [] (r/T i32/T text/T) (raise false))', "2:43: argument 1 of 'raise' expects text/T, got bool/T"],
      ['(export/fn f [] (r/T i32/T text/T) (try/result 4))', "2:48: argument 1 of 'try/result' expects r/T, got i32/T"],
      ['(export/fn f [] (r/T i32/T text/T) (variant _ Ok (try/result (variant (r/T i32/T bool/T) Err false))))',
        "2:62: 'try/result' cannot propagate bool/T because this function returns errors of type text/T"],
    ]) {
      const entry = 'error-' + count++ + '.dx'
      const file = join(root, entry)
      const input = prefix + declaration
      writeFileSync(file, input, {flag: 'wx'})
      const message = entry + ':' + expected
      assert.throws(() => compileStandalone(command, file, 'emit', {names: ['f']}), {message})
      assert.equal(compiler.compile({[entry]: input}, entry, 'f', true).error, message)
    }
    console.log(`Matched ${programs} propagation programs and ${count - programs} diagnostics`)
  } finally {
    rmSync(root, {recursive: true, force: true})
  }
}
