import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

export function checkElementSegments(compile) {
  const source = `(import std/wasm)
    (import std/list)
    (import/fn emit "test" "emit" [i32/T i32/T] unit/T)
    (fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
    (fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
    (fn/private ops [(items (list/T wasm/Instruction))] unit/T
      (list/fold items () (lambda [acc op] (match op
        ((RefFunc i) (emit 210 i)) ((RefNull _) (emit 208 0)) ((GlobalGet i) (emit 35 i))
        ((I32Const n) (emit 65 n)) ((I32Add) (emit 106 0)) ((End) (emit 11 0)) (_ (trap))))))
    (fn/private segment [(s wasm/ElementSegment)] unit/T
      (do
        (match (get s mode)
          ((Active table offset) (do (emit 0 table) (ops offset)))
          ((Passive) (emit 1 0)) ((Declarative) (emit 3 0)))
        (let ty (get s type) (emit (if (get ty nullable) 10 9)
          (match (get ty heap) ((Func) -1) ((TypeIndex i) i) (_ -2))))
        (match (get s items)
          ((Functions xs) (list/fold xs () (lambda [acc i] (emit 8 i))))
          ((Expressions xs) (list/fold xs () (lambda [acc item] (ops item)))))))
    (fn read [(b byte-array/T)] unit/T
      (match (wasm/element-segments b)
        ((Ok segments) (list/fold segments () (lambda [acc s] (segment s))))
        ((Err e) (match e
          ((InvalidFlags i) (emit -1 i)) ((InvalidKind i) (emit -2 i))
          ((UnsupportedReference i) (emit -3 i)) ((TrailingBytes i) (emit -4 i))
          ((Read (UnexpectedEnd i)) (emit -5 i))
          ((Instructions (Read (UnexpectedEnd i))) (emit -6 i))
          ((Instructions (UnsupportedOpcode i)) (emit -7 i))
          (_ (emit -8 0))))))`
  const events = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)),
    {test: {emit: (...pair) => events.push(pair)}}).exports
  function read(bytes) {
    const b = api.buffer(bytes.length)
    bytes.forEach((v, i) => api.put(b, i, v))
    api.read(b)
    return events.splice(0)
  }
  const header = [0, 97, 115, 109, 1, 0, 0, 0]
  const section = payload => [...header, 9, payload.length, ...payload]
  const indices = [2, 11, 130, 1]
  const expressions = [2, 210, 11, 11, 208, 112, 11]
  const offset = [65, 11, 65, 1, 106, 11]
  const decodedOffset = [[65, 11], [65, 1], [106, 0], [11, 0]]
  const segments = [], expected = []
  for (let flag = 0; flag < 8; flag++) {
    segments.push(flag)
    switch (flag & 3) {
      case 0: segments.push(...offset); expected.push([0, 0], ...decodedOffset); break
      case 2: segments.push(129, 1, ...offset); expected.push([0, 129], ...decodedOffset); break
      default: expected.push([flag & 3, 0])
    }
    if ((flag & 3) !== 0) segments.push(...(flag < 4 ? [0] : [99, 0]))
    segments.push(...(flag < 4 ? indices : expressions))
    expected.push([flag < 4 ? 9 : 10, flag < 5 ? -1 : 0])
    expected.push(...(flag < 4 ? [[8, 11], [8, 130]] : [[210, 11], [11, 0], [208, 0], [11, 0]]))
  }
  assert.deepEqual(read(section([8, ...segments])), expected)
  assert.deepEqual(read(header), [])
  assert.deepEqual(read(section([0])), [])
  for (const [payload, error] of [
    [[1, 8], [-1, 11]], [[1, 3, 1], [-2, 12]], [[1, 5, 127], [-3, 12]],
    [[0, 0], [-4, 11]], [[1, 3, 0, 1, 128], [-5, 15]],
    [[1, 4, 65, 11], [-6, 14]], [[1, 7, 112, 1, 255, 11], [-7, 14]],
  ]) assert.deepEqual(read(section(payload)), [error])
  const module = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $t (func)) (func $f (type $t)) (table 1 funcref)
    (elem (i32.const 0) func $f) (elem declare funcref (ref.null func) (ref.func $f)))`})
  assert.ok(WebAssembly.validate(module))
  assert.deepEqual(read(module), [[0, 0], [65, 0], [11, 0], [9, -1], [8, 0],
    [3, 0], [10, -1], [208, 0], [11, 0], [210, 0], [11, 0]])
}
