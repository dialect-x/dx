import assert from 'node:assert/strict'

export function checkModuleName(compile) {
  const label = '計算 "example" \\ 🙂'
  const quoted = JSON.stringify(label)
  const modules = new Map([['sample', '(module/name "dependency") (fn value [] i32/T 42)']])
  const source = '(import sample) (fn answer [] i32/T (sample/value))'
  const binary = compile(`(module/name ${quoted}) ${source}`, modules)
  const anonymous = compile(source, modules)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.answer(), 42)
  const reader = compile(`(import std/wasm)
    (fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
    (fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
    (fn status [(b byte-array/T)] i32/T
      (match (wasm/module-name b)
        ((Ok (Some n)) (if (text/= n ${quoted}) 1 -1))
        ((Ok (None)) 0)
        (_ (trap))))`)
  const {buffer, put, status} = new WebAssembly.Instance(new WebAssembly.Module(reader)).exports
  for (const [bytes, expected] of [[binary, 1], [anonymous, 0]]) {
    const input = buffer(bytes.length)
    bytes.forEach((byte, i) => put(input, i, byte))
    assert.equal(status(input), expected)
  }
}
