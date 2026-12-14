// Check typed linking, casts and mutation across independently compiled dX modules.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from './fixture.mjs'

const work = mkdtempSync(join(tmpdir(), 'dx-scalar-arrays-'))
try {
  const {build, variants, directions} = fixture(work)
  const samples = [
    ['i32/T', '42'], ['bool/T', 'true'], ['unit/T', '()'],
    ['i64/T', '(i64/literal "42")'], ['f32/T', '(f32/literal "1")'],
    ['f64/T', '(f64/literal 1.5)'], ['v128/T', '(i32x4/splat 42)'],
  ]
  const matrix = directions(build => {
    const modules = samples.map(([type, value]) => build(`
      (fn make [] (array/T ${type}) (array/literal ${type} ${value}))
      (fn check [(v eq/T)] bool/T (ref/test (array/T ${type}) v))
      (fn cast [(v eq/T)] (array/T ${type}) (ref/cast (array/T ${type}) v))`))
    const producers = modules.map(bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
    // Use Wasm functions for argument checks too.
    // A JS import would accept any reference.
    const adapters = samples.map(([type]) => new WebAssembly.Instance(new WebAssembly.Module(
      build(`(fn echo [(xs (Nullable (array/T ${type})))] (Nullable (array/T ${type})) xs)`))).exports)
    const consumers = samples.map(([type, value]) => new WebAssembly.Module(build(`
      (import/fn make "p" "make" [] (array/T ${type}))
      (import/fn echo "p" "echo" [(Nullable (array/T ${type}))] (Nullable (array/T ${type})))
      (fn optional [(v (Nullable eq/T))] bool/T (ref/test (Nullable (array/T ${type})) v))
      (fn absent [] bool/T (ref/is-null (echo (ref/null (array/T ${type})))))
      (fn run [] (array/T ${type})
        (let xs (ref/require-non-null (echo (ref/nullable (make))))
          (do (array/set xs 0 ${value}) xs)))`)))
    return {modules, producers, adapters, consumers}
  })
  for (const [{producers, adapters}, {consumers, producers: observers}] of matrix) {
    for (const [i, consumer] of consumers.entries()) {
      const {check, cast} = observers[i]
      for (const [j, p] of producers.entries()) {
        const item = p.make()
        assert.equal(check(item), Number(i === j))
        const instantiate = (factory, adapter) => new WebAssembly.Instance(consumer, {
          p: {make: factory.make, echo: adapter.echo},
        })
        if (i === j) {
          assert.equal(cast(item), item)
          const {run, optional, absent} = instantiate(p, adapters[i]).exports
          assert.equal(check(run()), 1)
          assert.equal(optional(null), 1)
          assert.equal(optional(item), 1)
          assert.equal(absent(), 1)
        } else {
          assert.throws(() => cast(item), WebAssembly.RuntimeError)
          assert.throws(() => instantiate(p, adapters[i]), WebAssembly.LinkError)
          assert.throws(() => instantiate(producers[i], adapters[j]), WebAssembly.LinkError)
        }
      }
    }
  }
  const [[{modules, producers}]] = matrix
  const classifier = build(`
    (import app/geometry :as geo)
    (enum Envelope (Item (Nullable eq/T)))
    (fn classify [(v (Nullable eq/T))] i32/T
      (match v
        ((:is geo/Point p) (+ (get p x) (get p y)))
        ((:is (array/T i32/T) xs) (array/length xs))
        (null -1)
        (_ 0)))
    (fn point [] geo/Point (new geo/Point 30 12))
    (fn change [(v eq/T)] i32/T
      (match (variant Envelope Item (ref/nullable v))
        ((Item (:is (array/T bool/T) xs)) :when (array/get xs 0)
          (do (array/set xs 0 false) 1))
        ((Item (:is (array/T i32/T) xs))
          (do (array/set xs 0 (+ 1 (array/get xs 0))) (array/get xs 0)))
        ((Item (:is (array/T bool/T) _)) 2)
        ((Item (array _)) 3)
        (_ 4)))`, new Map([['app/geometry', '(struct Point [(x i32/T) (y i32/T)])']]))
  const {classify, point, change} = new WebAssembly.Instance(new WebAssembly.Module(classifier)).exports
  assert.equal(classify(point()), 42)
  assert.equal(classify(producers[0].make()), 1)
  assert.equal(classify(producers[1].make()), 0)
  assert.equal(classify(null), -1)
  const ints = producers[0].make()
  assert.equal(change(ints), 43)
  assert.equal(change(ints), 44)
  const flags = producers[1].make()
  assert.equal(change(flags), 1)
  assert.equal(change(flags), 2)
  assert.equal(change(producers[2].make()), 3)
  assert.equal(change(point()), 4)
  // Binaryen must preserve the three externally observable i32-storage groups.
  for (let i = 0; i < 3; i++) {
    for (const bytes of variants(modules[i]).slice(1)) {
      const {make} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      for (let j = 0; j < 3; j++) assert.equal(producers[j].check(make()), Number(i === j))
    }
  }
  const typeSize = bytes => Number(/^\s*types\s*\|[^|]+\|\s*(\d+) bytes/m.exec(
    execFileSync('wasm-tools', ['objdump', '-'], {input: bytes, encoding: 'utf8'}))[1])
  for (const [i, type] of ['i32/T', 'bool/T', 'unit/T'].entries()) {
    console.log(`${type} array fixture: type section ${typeSize(modules[i])} bytes, binary ${modules[i].length} bytes`)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}
