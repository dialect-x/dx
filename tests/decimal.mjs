import assert from 'node:assert/strict'

// Pass code units across the Wasm boundary so long inputs never become
// compiler literals. Compare all 64 bits, including the sign of zero.
export function checkDecimal(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/f64)
(import std/text)
(fn render [(raw i64/T)] text/T (text/of-f64 (f64/reinterpret-i64 raw)))
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn code [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn parse [(s text/T)] i64/T
  (match (f64/of-text s)
    ((Some n) (i64/reinterpret-f64 n))
    ((None) (i64/literal "9221120237041090560"))))
(fn buffer [(n i32/T)] (array/T i32/T) (array/new-default i32/T n))
(fn put [(units (array/T i32/T)) (i i32/T) (c i32/T)] unit/T (array/set units i c))
(fn bits [(units (array/T i32/T))] i64/T
  (parse (text/from-code-units units 0 (array/length units))))
`))).exports
  const view = new DataView(new ArrayBuffer(8))
  function check(source) {
    const units = api.buffer(source.length)
    for (let i = 0; i < source.length; i++) api.put(units, i, source.charCodeAt(i))
    const n = Number(source)
    assert.ok(!Number.isNaN(n), source)
    view.setFloat64(0, n)
    // A NaN bit pattern marks None, so returning infinity fails the check.
    assert.equal(api.bits(units), Number.isFinite(n) ? view.getBigInt64(0) : 0x7ff8000000000000n, source)
  }
  for (const s of ['0', '-0', '+.5', '10.', '1.e+03', '-0.00E-2', '0012.3400',
    '9007199254740993', '9007199254740995', '1e308', '1.7976931348623157e308',
    '1.7976931348623159e308', '-1e309', '5e-324', '-2e-324', '2.2250738585072014e-308',
    '1e' + '9'.repeat(5000), '-0e' + '9'.repeat(5000), '-1e-' + '9'.repeat(5000),
    '1' + '0'.repeat(10000) + 'e-10000', '0.' + '0'.repeat(10000) + '1e10001']) check(s)

  // Exact midpoints around zero, the subnormal boundary, one and overflow.
  for (const [odd, power] of [[1n, -1075], [3n, -1075], [(1n << 53n) - 1n, -1075],
    [(1n << 53n) + 1n, -1075], [(1n << 53n) + 1n, -53], [(1n << 53n) + 3n, -53],
    [(1n << 54n) - 1n, 970]]) {
    const numerator = power < 0 ? odd * 5n ** BigInt(-power) : odd << BigInt(power)
    const center = numerator * 10n ** 1000n
    for (const delta of [-1n, 0n, 1n]) {
      for (const sign of ['', '-']) check(sign + (center + delta) + 'e' + (Math.min(0, power) - 1000))
    }
  }

  for (let power = -23; power <= 23; power++) {
    for (const digits of ['1', '999999999999999', '1000000000000001']) {
      check(digits + 'e' + power)
    }
  }

  let seed = 17
  const next = () => seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  for (let i = 0; i < 600; i++) {
    const size = i % 10 === 0 ? 1000 : next() % 30 + 1
    const digits = Array.from({length: size}, () => next() % 10).join('')
    check((i % 2 ? '-' : '') + digits + 'e' + (next() % 650 - 330 - size))
  }

  function checkFormat(bits) {
    view.setBigUint64(0, bits)
    const value = view.getFloat64(0)
    const raw = view.getBigInt64(0)
    const text = api.render(raw)
    const spelling = String.fromCharCode(...Array.from({length: api.length(text)}, (_, i) => api.code(text, i)))
    assert.equal(spelling, Object.is(value, -0) ? '-0' : String(value), bits.toString(16))
    if (Number.isFinite(value)) assert.equal(api.parse(text), raw, spelling)
  }

  // The lower rounding margin changes at normal powers of two. Exercise
  // both neighbors of each transition, including zero and infinity.
  for (let field = 0n; field <= 2047n; field++) {
    const bits = field << 52n
    for (const delta of [-1n, 0n, 1n]) checkFormat(bits + delta)
  }
  for (let power = -323; power <= 308; power++) {
    view.setFloat64(0, Number('1e' + power))
    const bits = view.getBigUint64(0)
    for (const delta of [-1n, 0n, 1n]) checkFormat(bits + delta)
  }
  // Terminating fractions exercise the small-coefficient path, including
  // the first precision where multiplying by five exceeds its budget.
  for (let places = 0; places <= 24; places++) {
    for (const numerator of [1, 3, 25, 9999, 199999999999999, 200000000000001]) {
      view.setFloat64(0, -numerator / 2 ** places)
      checkFormat(view.getBigUint64(0))
    }
  }
  checkFormat(1n << 63n)
  checkFormat(0xfff0000000000000n)
  for (let i = 0; i < 2000; i++) checkFormat((BigInt(next()) << 32n) | BigInt(next()))
}
