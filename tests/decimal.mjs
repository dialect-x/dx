import assert from 'node:assert/strict'

// Positive binary32 values in integer units of 2^-149. Use the next
// power of two beyond the finite range to locate the overflow midpoint.
function units32(bits) {
  const field = bits >>> 23
  return field === 0 ? BigInt(bits) : BigInt(0x800000 + (bits & 0x7fffff)) << BigInt(field - 1)
}

// Locate a decimal among the exact rounding boundaries. Going through
// Number and Math.fround here would double-round near a midpoint.
function expected32(source) {
  const [, sign, whole, fraction = '', exponent = '0'] =
    /^([+-]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?$/.exec(source)
  const coefficient = BigInt(whole + fraction)
  const power = Number(exponent) - fraction.length
  const signBit = sign === '-' ? 0x80000000n : 0n
  if (coefficient === 0n || power < -source.length - 50) return signBit
  if (power > 40) return -1n
  const scaled = (coefficient << 150n) * 10n ** BigInt(Math.max(0, power))
  const denominator = 10n ** BigInt(Math.max(0, -power))
  let lo = 0
  let hi = 0x7f800000
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const boundary = (units32(mid) + units32(mid + 1)) * denominator
    if (scaled > boundary || (scaled === boundary && (mid & 1))) lo = mid + 1
    else hi = mid
  }
  return lo === 0x7f800000 ? -1n : signBit | BigInt(lo)
}

// Express the value and both rounding boundaries in units of 10^-150.
// Try adjacent decimal multiples from one through nine significant digits.
// Only after selecting the exact coefficient do we use JS for layout.
function shortest32(raw) {
  const bits = raw & 0x7fffffff
  const sign = raw >>> 31 ? '-' : ''
  if (bits > 0x7f800000) return 'NaN'
  if (bits === 0x7f800000) return sign + 'Infinity'
  if (!bits) return sign + '0'
  const unit = 5n ** 150n
  const n = units32(bits)
  const value = 2n * n * unit
  const low = (n + units32(bits - 1)) * unit
  const high = (n + units32(bits + 1)) * unit
  const even = !(bits & 1)
  let step = 10n ** BigInt(String(value).length - 1)
  for (let size = 1; size <= 9; size++, step /= 10n) {
    const down = value - value % step
    const up = down + step
    const candidates = [down, up].filter(x => even ? low <= x && x <= high : low < x && x < high)
    if (!candidates.length) continue
    const pickUpper = candidates.length === 2 && (value - down > up - value ||
      (value - down === up - value && (down / step) % 2n === 1n))
    return sign + String(Number(candidates[pickUpper ? 1 : 0] + 'e-150'))
  }
  assert.fail('No binary32 spelling for ' + bits.toString(16))
}

// Pass code units across the Wasm boundary so long inputs never become
// compiler literals. Compare every bit, including the sign of zero.
export function checkDecimal(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/text)
(import std/f32)
(import std/f64)
(fn parse32 [(units (array/T i32/T))] i64/T
  (match (f32/of-text (text/from-code-units units 0 (array/length units)))
    ((Some n) (i64/from-i32-unsigned (i32/reinterpret-f32 n)))
    ((None) (i64/from-i32 -1))))
(fn render32 [(raw i32/T)] text/T (text/of-f32 (f32/from-bits raw)))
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
    assert.equal(api.parse32(units), expected32(source), source)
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

  // Straddle every binary32 exponent transition and test both parities.
  for (let field = 0; field <= 254; field++) {
    for (const offset of [-1, 0, 1, 0x7fffff]) {
      const bits = (field << 23) + offset
      if (bits < 0) continue
      const center = (units32(bits) + units32(bits + 1)) * 5n ** 150n
      for (const delta of [-1n, 0n, 1n]) {
        check((field % 2 ? '-' : '') + (center + delta) + 'e-150')
      }
    }
  }
  // Exact tie at 1 + 2^-24, with a nonzero digit beyond the retained prefix.
  check('1.000000059604644775390625' + '0'.repeat(1000) + '1')
  for (let power = -11; power <= 11; power++) {
    for (const digits of ['9999999', '10000001']) check(digits + 'e' + power)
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

  function spelling(text) {
    return String.fromCharCode(...Array.from({length: api.length(text)}, (_, i) => api.code(text, i)))
  }
  function checkFormat32(bits) {
    assert.equal(spelling(api.render32(bits)), shortest32(bits), (bits >>> 0).toString(16))
  }
  for (let field = 0; field <= 255; field++) {
    for (const delta of [-1, 0, 1]) checkFormat32((field << 23) + delta)
  }
  for (let power = -45; power <= 38; power++) {
    view.setFloat32(0, Number('1e' + power))
    const bits = view.getUint32(0)
    for (const delta of [-1, 0, 1]) checkFormat32(bits + delta)
  }
  checkFormat32(0x80000000)
  checkFormat32(0xff800000)
  for (let i = 0; i < 2000; i++) checkFormat32(next())

  function checkFormat(bits) {
    view.setBigUint64(0, bits)
    const value = view.getFloat64(0)
    const raw = view.getBigInt64(0)
    const text = api.render(raw)
    assert.equal(spelling(text), Object.is(value, -0) ? '-0' : String(value), bits.toString(16))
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
