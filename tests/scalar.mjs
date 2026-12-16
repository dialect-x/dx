import assert from 'node:assert/strict'

/** Calculates scalar results with the signed word representation used at the Wasm boundary. */
export function scalarResult(type, op, x, y) {
  if (type === 'f32') {
    x = Math.fround(x)
    y = Math.fround(y)
  }
  switch (op) {
    case '=': return Number(x === y)
    case '!=': return Number(x !== y)
    case '<': return Number(x < y)
    case '>': return Number(x > y)
    case '<=': return Number(x <= y)
    case '>=': return Number(x >= y)
  }
  if (type.startsWith('f')) {
    const round = type === 'f32' ? Math.fround : Number
    switch (op) {
      case '+': return round(x + y)
      case '-': return round(x - y)
      case '*': return round(x * y)
      case '/': return round(x / y)
      default: assert.fail(op)
    }
  }
  const width = type === 'i32' ? 32 : 64
  const word = n => type === 'i32' ? Number(BigInt.asIntN(32, n)) : BigInt.asIntN(64, n)
  const a = BigInt(x), b = BigInt(y)
  const shift = b & BigInt(width - 1)
  const left = BigInt.asUintN(width, a), right = BigInt.asUintN(width, b)
  const complement = BigInt(width) - shift
  switch (op) {
    case '+': return word(a + b)
    case '-': return word(a - b)
    case '*': return word(a * b)
    case '/': return word(a / b)
    case '%': return word(a % b)
    case '&': return word(a & b)
    case '|': return word(a | b)
    case '^': return word(a ^ b)
    case '<<': return word(a << shift)
    case '>>': return word(a >> shift)
    case '>>>': return word(left >> shift)
    case 'rotate-left': return word((left << shift) | (left >> complement))
    case 'rotate-right': return word((left >> shift) | (left << complement))
    case 'div-unsigned': return word(left / right)
    case 'rem-unsigned': return word(left % right)
    case 'less-unsigned': return Number(left < right)
    case 'greater-unsigned': return Number(left > right)
    case 'less-equal-unsigned': return Number(left <= right)
    case 'greater-equal-unsigned': return Number(left >= right)
    default: assert.fail(op)
  }
}

/** Computes unary i64 results using the full binary representation of each word. */
export function unary64(op, n) {
  const bits = BigInt.asUintN(64, n).toString(2).padStart(64, '0')
  switch (op) {
    case 'is-zero': return Number(n === 0n)
    case 'low-bits': return Number(BigInt.asIntN(32, n))
    case 'count-leading-zeros': return BigInt(bits.match(/^0*/)[0].length)
    case 'count-trailing-zeros': return BigInt(bits.match(/0*$/)[0].length)
    case 'count-ones': return BigInt(bits.replaceAll('0', '').length)
    case 'sign-extend-8': return BigInt.asIntN(8, n)
    case 'sign-extend-16': return BigInt.asIntN(16, n)
    case 'sign-extend-32': return BigInt.asIntN(32, n)
    default: assert.fail(op)
  }
}

// Converting through Number first can round a 64-bit integer onto a binary32 midpoint.
function integerFloat(n, precision) {
  if (precision === 53) return Number(n)
  const magnitude = n < 0n ? -n : n
  const shift = magnitude.toString(2).length - precision
  if (shift <= 0) return Number(n)
  const unit = 1n << BigInt(shift)
  const high = magnitude / unit
  const twice = (magnitude % unit) * 2n
  const up = twice > unit || (twice === unit && high % 2n === 1n)
  return Number((high + BigInt(up)) * unit) * (n < 0n ? -1 : 1)
}

/** Supplies conversion inputs, expected host results and trapping inputs for each instruction. */
export function conversionCases(add) {
  add('i32/is-zero', 'i32', 'bool', [0, 1, -1, -2147483648], x => Number(x === 0))
  const floats = [-0, 0, Infinity, -Infinity, NaN, Number.MIN_VALUE, Number.MAX_VALUE,
    2 ** -149, 1 + 2 ** -24, 1 + 2 ** -24 + Number.EPSILON]
  add('f32/from-f64', 'f64', 'f32', floats, Math.fround)
  add('f64/from-f32', 'f32', 'f64', floats, Math.fround)
  for (const width of [32, 64]) {
    const integer = 'i' + width
    const midpoint = (1n << 62n) + (1n << 38n)
    const values = width === 32 ? [0, 1, -1, -2147483648, 16777217] :
      [0n, 1n, -1n, -(1n << 63n), 9007199254740993n, midpoint - 1n, midpoint, midpoint + 1n, -midpoint - 1n]
    for (const float of ['f32', 'f64']) {
      const round = float === 'f32' ? Math.fround : Number
      const precision = float === 'f32' ? 24 : 53
      for (const suffix of ['', '-unsigned']) {
        add(`${float}/from-${integer}${suffix}`, integer, float, values,
          n => integerFloat(suffix ? BigInt.asUintN(width, BigInt(n)) : BigInt(n), precision))
        const limit = 2 ** (suffix ? width : width - 1)
        const lower = suffix ? 0 : -limit
        // The spacing below a power of two is half the spacing above it.
        const step = limit * 2 ** -precision
        const valid = [-0.75, 0, 42.9, suffix ? 2 ** 31 : -42.9, lower, lower + step, limit - step]
        const invalid = [NaN, Infinity, -Infinity, 2 ** 64, suffix ? -1 : -(2 ** 64),
          limit, limit + 2 * step, lower - Math.max(1, 2 * step)]
        // Truncation toward zero can bring a negative fraction back into range.
        if (suffix) valid.push(-1 + 2 ** -precision)
        else if (step < 0.25) valid.push(lower - 2 * step, lower - 0.5, lower - 1 + 2 * step)
        const truncate = x => {
          x = round(x)
          const n = Number.isNaN(x) ? 0n : x >= limit ? BigInt(limit) - 1n :
            x <= lower ? BigInt(lower) : BigInt(Math.trunc(x))
          const word = BigInt.asIntN(width, n)
          return width === 32 ? Number(word) : word
        }
        add(`${integer}/truncate-${float}${suffix}`, float, integer, valid, truncate, invalid)
        add(`${integer}/truncate-saturating-${float}${suffix}`, float, integer, [...valid, ...invalid], truncate)
      }
    }
  }
}
