import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

const shapes = [
  ['i8x16', Int8Array], ['i16x8', Int16Array],
  ['i32x4', Int32Array], ['i64x2', BigInt64Array],
  ['f32x4', Float32Array], ['f64x2', Float64Array],
]

export function checkSimdArithmetic(compile) {
  const operations = [
    ['add', '+', (a, b) => a + b], ['sub', '-', (a, b) => a - b],
    ['mul', '*', (a, b) => a * b], ['div', '/', (a, b) => a / b],
  ]
  let source = '(memory m 1) (export "page" (memory m))'
  const cases = []
  for (const [shape, View] of shapes) {
    const floating = shape.startsWith('f')
    const supported = [...operations]
    if (!floating && View !== BigInt64Array) {
      const bits = View.BYTES_PER_ELEMENT * 8
      for (const op of ['min', 'max']) {
        for (const unsigned of [false, true]) {
          const name = op + (unsigned ? '-unsigned' : '')
          supported.push([name, name, (a, b) => {
            const left = unsigned ? BigInt.asUintN(bits, a) : a
            const right = unsigned ? BigInt.asUintN(bits, b) : b
            return (op === 'min' ? left < right : left > right) ? a : b
          }])
        }
      }
    }
    for (const [op, symbol, calculate] of supported) {
      if ((op === 'mul' && shape === 'i8x16') || (op === 'div' && !floating)) continue
      const name = shape + '-' + op
      source += `
(export/fn ${name} [] unit/T
  (memory/store-v128 m 32
    (${shape}/${symbol} (memory/load-v128 m 0) (memory/load-v128 m 16))))`
      cases.push({name, View, floating, calculate})
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const {name, View, floating, calculate} of cases) {
    const bits = View.BYTES_PER_ELEMENT * 8
    const high = 1n << BigInt(bits - 1)
    const samples = floating
      ? [[-0, 3], [1, -0], [1, 3], [2 ** (bits === 32 ? 24 : 53), 1], [Infinity, -Infinity]]
      : [[high - 1n, 1n], [-high, 1n], [-high, -1n], [high - 3n, high - 5n], [7n, -13n]]
    const lanes = 16 / View.BYTES_PER_ELEMENT
    const a = new View(api.page.buffer, 0, lanes)
    const b = new View(api.page.buffer, 16, lanes)
    const out = new View(api.page.buffer, 32, lanes)
    for (let start = 0; start < samples.length; start += lanes) {
      const expected = []
      for (let i = 0; i < lanes; i++) {
        const [x, y] = samples[(start + i) % samples.length]
        a[i] = View === BigInt64Array ? x : Number(x)
        b[i] = View === BigInt64Array ? y : Number(y)
        const value = calculate(x, y)
        if (floating) expected.push(View === Float32Array ? Math.fround(value) : value)
        else {
          const wrapped = BigInt.asIntN(bits, value)
          expected.push(View === BigInt64Array ? wrapped : Number(wrapped))
        }
      }
      api[name]()
      assert.deepEqual([...out], expected, name)
    }
  }
}

export function checkSimdComparisons(compile) {
  const predicates = [
    ['=', 'eq', (x, y) => x === y], ['!=', 'ne', (x, y) => x !== y],
    ['<', 'less', (x, y) => x < y], ['<=', 'less-equal', (x, y) => x <= y],
    ['>', 'greater', (x, y) => x > y], ['>=', 'greater-equal', (x, y) => x >= y],
  ]
  let source = '(memory m 1) (export "page" (memory m))'
  const cases = []
  for (const [shape, View] of shapes) {
    for (const [symbol, name, predicate] of predicates) {
      const unsignedOrder = ['i8x16', 'i16x8', 'i32x4'].includes(shape) && !['=', '!='].includes(symbol)
      for (const unsigned of unsignedOrder ? [false, true] : [false]) {
        const op = unsigned ? name + '-unsigned' : symbol
        const fn = shape + '-' + name + (unsigned ? '-unsigned' : '')
        source += `
(export/fn ${fn} [] unit/T
  (memory/store-v128 m 32
    (${shape}/${op} (memory/load-v128 m 0) (memory/load-v128 m 16))))`
        cases.push({fn, View, unsigned, predicate})
      }
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const output = new Uint8Array(api.page.buffer, 32, 16)
  for (const {fn, View, unsigned, predicate} of cases) {
    const width = View.BYTES_PER_ELEMENT
    const lanes = 16 / width
    const a = new View(api.page.buffer, 0, lanes)
    const b = new View(api.page.buffer, 16, lanes)
    const high = 1n << BigInt(width * 8 - 1)
    const samples = View === Float32Array || View === Float64Array
      ? [[-0, 0], [NaN, 1], [1, NaN], [NaN, NaN], [-Infinity, Infinity], [1, -1]]
      : [[-high, high - 1n], [high - 1n, -high], [-1n, -1n], [0n, 1n], [high - 2n, high - 1n]]
    for (let start = 0; start < samples.length; start += lanes) {
      const expected = new Uint8Array(16)
      for (let i = 0; i < lanes; i++) {
        const [x, y] = samples[(start + i) % samples.length]
        a[i] = View === BigInt64Array ? x : Number(x)
        b[i] = View === BigInt64Array ? y : Number(y)
        const yes = unsigned
          ? predicate(BigInt.asUintN(width * 8, x), BigInt.asUintN(width * 8, y))
          : predicate(x, y)
        expected.fill(yes ? 255 : 0, i * width, (i + 1) * width)
      }
      api[fn]()
      assert.deepEqual(output, expected, fn)
    }
  }
}

export function checkSimdShifts(compile) {
  const integers = shapes.filter(([shape]) => shape.startsWith('i'))
  const shifts = [
    ['left', '<<', (x, n) => x << n],
    ['right', '>>', (x, n) => x >> n],
    ['logical', '>>>', (x, n, bits) => BigInt.asUintN(bits, x) >> n],
  ]
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape] of integers) {
    source += `
(export/fn ${shape}-mask [] i32/T (${shape}/bitmask (memory/load-v128 m 0)))
(export/fn ${shape}-all [] bool/T (${shape}/all-true (memory/load-v128 m 0)))`
    for (const [name, symbol] of shifts) {
      source += `
(export/fn ${shape}-${name} [(n i32/T)] unit/T
  (memory/store-v128 m 16 (${shape}/${symbol} (memory/load-v128 m 0) n)))`
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [shape, View] of integers) {
    const bits = 8 * View.BYTES_PER_ELEMENT
    const lanes = 128 / bits
    const input = new View(api.page.buffer, 0, lanes)
    const output = new View(api.page.buffer, 16, lanes)
    const high = 1n << BigInt(bits - 1)
    for (const [i] of input.entries()) {
      const x = i % 2 === 0 ? -high + BigInt(i + 1) : high - BigInt(i)
      input[i] = View === BigInt64Array ? x : Number(x)
    }
    for (const count of [0, 1, bits - 1, bits, bits + 1, -1, -2147483648, 2147483647]) {
      const n = BigInt(count & (bits - 1))
      for (const [name, , shift] of shifts) {
        api[`${shape}-${name}`](count)
        const expected = Array.from(input, x => BigInt.asIntN(bits, shift(BigInt(x), n, bits)))
        assert.deepEqual(Array.from(output, BigInt), expected, `${shape}-${name} ${count}`)
      }
    }
    for (let i = 0; i < lanes; i++) {
      input.fill(View === BigInt64Array ? 1n : 1)
      input[i] = View === BigInt64Array ? -1n : -1
      assert.equal(api[`${shape}-mask`](), 1 << i)
      assert.equal(api[`${shape}-all`](), 1)
      input[i] = View === BigInt64Array ? 0n : 0
      assert.equal(api[`${shape}-mask`](), 0)
      assert.equal(api[`${shape}-all`](), 0)
    }
  }
}

export function checkSimdBits(compile) {
  const cases = [
    ['not', '~', a => ~a],
    ['and', '&', (a, b) => a & b],
    ['or', '|', (a, b) => a | b],
    ['xor', '^', (a, b) => a ^ b],
    ['and-not', 'and-not', (a, b) => a & ~b],
  ]
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [name, op] of cases) {
    const second = name === 'not' ? '' : ' (memory/load-v128 m 16)'
    source += `
(export/fn ${name}-bits [] unit/T
  (memory/store-v128 m 32
    (v128/${op} (memory/load-v128 m 0)${second})))`
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const a = new Uint8Array(api.page.buffer, 0, 16)
  const b = new Uint8Array(api.page.buffer, 16, 16)
  const result = new Uint8Array(api.page.buffer, 32, 16)
  for (const i of a.keys()) {
    a[i] = 17 * i
    b[i] = 0xa5 ^ (7 * i)
  }
  for (const [name, , calculate] of cases) {
    api[name + '-bits']()
    assert.deepEqual(result, a.map((byte, i) => calculate(byte, b[i])), name)
  }
}

export function checkBytePermutations(compile) {
  const lanes = [31, 0, 16, 15, 20, 20, 3, 5, 6, 27, 8, 23, 18, 4, 1, 30]
  const source = `
(memory m 1)
(export "page" (memory m))
(export/fn shuffle [] unit/T
  (memory/store-v128 m 32
    (i8x16/shuffle (memory/load-v128 m 0) (memory/load-v128 m 16)
      [${lanes.join(' ')}])))
(export/fn swizzle [] unit/T
  (memory/store-v128 m 32
    (i8x16/swizzle (memory/load-v128 m 0) (memory/load-v128 m 16))))
(export/fn relaxedSwizzle [] unit/T
  (memory/store-v128 m 32
    (i8x16/relaxed-swizzle (memory/load-v128 m 0) (memory/load-v128 m 16))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const input = new Uint8Array(api.page.buffer, 0, 32)
  const indices = input.subarray(16)
  const output = new Uint8Array(api.page.buffer, 32, 16)
  input.set(input.map((_, i) => 193 - i))
  api.shuffle()
  assert.deepEqual([...output], lanes.map(i => input[i]))
  for (let base = 0; base < 256; base += 16) {
    indices.set(indices.map((_, i) => base + 15 - i))
    api.swizzle()
    const strict = indices.map(i => i < 16 ? input[i] : 0)
    assert.deepEqual(output, strict)
    output.fill(255)
    api.relaxedSwizzle()
    for (const [lane, index] of indices.entries()) {
      if (index < 16 || index >= 128) assert.equal(output[lane], strict[lane])
      else assert.ok(output[lane] === 0 || output[lane] === input[index % 16])
    }
  }
}

export function checkRelaxedLaneSelect(compile) {
  const widths = [['i8x16', 1], ['i16x8', 2], ['i32x4', 4], ['i64x2', 8]]
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape] of widths) {
    source += `
(export/fn pick-${shape} [] unit/T
  (memory/store-v128 m 48
    (${shape}/relaxed-lane-select
      (memory/load-v128 m 0)
      (memory/load-v128 m 16)
      (memory/load-v128 m 32))))`
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const left = new Uint8Array(api.page.buffer, 0, 16)
  const right = new Uint8Array(api.page.buffer, 16, 16)
  const mask = new Uint8Array(api.page.buffer, 32, 16)
  const result = new Uint8Array(api.page.buffer, 48, 16)
  for (const i of left.keys()) {
    left[i] = i * 7
    right[i] = 255 - left[i]
  }
  for (const [shape, width] of widths) {
    for (const phase of [0, 1]) {
      for (const i of mask.keys()) {
        mask[i] = (Math.floor(i / width) + phase) % 2 ? 255 : 0
      }
      api['pick-' + shape]()
      assert.deepEqual(result, left.map((byte, i) => mask[i] ? byte : right[i]), shape)
    }
  }
}

export function checkSaturatingArithmetic(compile) {
  const cases = []
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape, Signed, Unsigned] of [
    ['i8x16', Int8Array, Uint8Array], ['i16x8', Int16Array, Uint16Array],
  ]) {
    const operations = [
      ['add-saturating', true, (a, b) => a + b],
      ['sub-saturating', true, (a, b) => a - b],
      ['add-saturating-unsigned', false, (a, b) => a + b],
      ['sub-saturating-unsigned', false, (a, b) => a - b],
      ['average-unsigned', false, (a, b) => Math.ceil((a + b) / 2)],
    ]
    if (shape === 'i16x8') {
      operations.push(['mul-q15-rounded-saturating', true,
        (a, b) => Math.floor((a * b + 16384) / 32768)])
    }
    for (const [member, signed, calculate] of operations) {
      const name = shape + '-' + member
      source += `
(export/fn ${name} [] unit/T
  (memory/store-v128 m 32
    (${shape}/${member} (memory/load-v128 m 0) (memory/load-v128 m 16))))`
      cases.push({name, View: signed ? Signed : Unsigned, signed, calculate})
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const {name, View, signed, calculate} of cases) {
    const width = View.BYTES_PER_ELEMENT
    const a = new View(api.page.buffer, 0, 16 / width)
    const b = new View(api.page.buffer, 16, a.length)
    const output = new View(api.page.buffer, 32, a.length)
    const limit = 2 ** (8 * width - Number(signed))
    const min = signed ? -limit : 0
    const max = limit - 1
    const values = [min, min + 1, 0, 1, signed ? -1 : 2, limit / 2, max - 1, max]
    for (let offset = 0; offset < values.length; offset++) {
      a.set(a.map((_, i) => values[i % values.length]))
      b.set(b.map((_, i) => values[(i + offset) % values.length]))
      api[name]()
      assert.deepEqual(output, a.map((x, i) => Math.max(min, Math.min(max, calculate(x, b[i])))), name)
    }
  }
}

export function checkNarrowVectorLoads(compile) {
  let source = '(memory out 1) (memory input 1) (export "out" (memory out)) (export "input" (memory input))'
  const cases = []
  function loadCase(name, bytesRead, expected) {
    source += `
(export/fn ${name} [(p i32/T)] unit/T
  (memory/store-v128 out 0 (memory/${name} input p)))`
    cases.push({name, bytesRead, expected})
  }
  for (const [kind, widths] of [['splat', [1, 2, 4, 8]], ['zero', [4, 8]]]) {
    for (const width of widths) {
      loadCase(`load${width * 8}-${kind}`, width, bytes => {
        const result = new Uint8Array(16)
        for (let i = 0; i < (kind === 'splat' ? 16 : width); i++) result[i] = bytes[i % width]
        return result
      })
    }
  }
  for (const width of [1, 2, 4]) {
    for (const sign of ['signed', 'unsigned']) {
      loadCase(`load${width * 8}x${8 / width}-${sign}`, 8, bytes => {
        const result = new Uint8Array(16)
        for (let i = 0; i < bytes.length; i += width) {
          result.set(bytes.subarray(i, i + width), 2 * i)
          if (sign === 'signed' && bytes[i + width - 1] >= 128) {
            result.fill(255, 2 * i + width, 2 * (i + width))
          }
        }
        return result
      })
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const input = new Uint8Array(api.input.buffer)
  const output = new Uint8Array(api.out.buffer, 0, 16)
  for (const {name, bytesRead, expected} of cases) {
    for (const address of [3, input.length - bytesRead]) {
      const sample = Uint8Array.of(255, 255, 0, 128, 128, 0, 255, 127).subarray(0, bytesRead)
      input.set(sample, address)
      const result = expected(sample)
      api[name](address)
      assert.deepEqual(output, result, name)
      assert.throws(() => api[name](input.length - bytesRead + 1), WebAssembly.RuntimeError)
      assert.deepEqual(output, result, name)
    }
  }
}

export function checkVectorMemoryLanes(compile) {
  let source = '(memory scratch 1) (memory source-bytes 1) (export "scratch" (memory scratch)) (export "data" (memory source-bytes))'
  const cases = []
  for (const width of [1, 2, 4, 8]) {
    for (let lane = 0; lane < 16 / width; lane++) {
      const suffix = `${width * 8}-${lane}`
      source += `
(export/fn read${suffix} [(p i32/T)] unit/T
  (memory/store-v128 scratch 16
    (memory/load${width * 8}-lane source-bytes p (memory/load-v128 scratch 0) ${lane})))
(export/fn write${suffix} [(p i32/T)] unit/T
  (memory/store${width * 8}-lane source-bytes p (memory/load-v128 scratch 0) ${lane}))`
      cases.push({width, lane, suffix})
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const seed = new Uint8Array(api.scratch.buffer, 0, 16)
  seed.set(seed.map((_, i) => 239 - 7 * i))
  const output = new Uint8Array(api.scratch.buffer, 16, 16)
  const data = new Uint8Array(api.data.buffer)
  for (const {width, lane, suffix} of cases) {
    for (const address of [3, data.length - width]) {
      data.fill(0x5a)
      for (let i = 0; i < width; i++) data[address + i] = i + 1
      const expected = seed.slice()
      expected.set(data.subarray(address, address + width), lane * width)
      api['read' + suffix](address)
      assert.deepEqual(output, expected, suffix)
      const stored = data.slice()
      stored.set(seed.subarray(lane * width, (lane + 1) * width), address)
      api['write' + suffix](address)
      assert.deepEqual(data, stored, suffix)
      assert.throws(() => api['write' + suffix](data.length - width + 1), WebAssembly.RuntimeError)
      assert.deepEqual(data, stored, suffix)
      assert.throws(() => api['read' + suffix](data.length - width + 1), WebAssembly.RuntimeError)
      assert.deepEqual(output, expected, suffix)
    }
  }
}

export function checkVectorWidening(compile) {
  const cases = []
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape, Input, Output] of [
    ['i16x8', Uint8Array, Uint16Array],
    ['i32x4', Uint16Array, Uint32Array],
    ['i64x2', Uint32Array, BigUint64Array],
  ]) {
    for (const high of [false, true]) {
      for (const unsigned of [false, true]) {
        for (const multiply of [false, true]) {
          const op = [multiply ? 'widen-mul' : 'widen', high ? 'high' : 'low']
          if (unsigned) op.push('unsigned')
          const name = shape + '-' + op.join('-')
          const rhs = multiply ? ' (memory/load-v128 m 16)' : ''
          source += `
(export/fn ${name} [] unit/T
  (memory/store-v128 m 32
    (${shape}/${op.join('-')} (memory/load-v128 m 0)${rhs})))`
          cases.push({Input, Output, high, unsigned, multiply, name})
        }
      }
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const {Input, Output, high, unsigned, multiply, name} of cases) {
    const bits = Input.BYTES_PER_ELEMENT * 8
    const a = new Input(api.page.buffer, 0, 128 / bits)
    const b = new Input(api.page.buffer, 16, a.length)
    const output = new Output(api.page.buffer, 32, a.length / 2)
    const max = 2 ** bits - 1
    const signBit = 2 ** (bits - 1)
    const samples = [max, signBit, 0, signBit - 1, max - 1, 1, 3]
    const widen = value => unsigned ? BigInt(value) : BigInt.asIntN(bits, BigInt(value))
    for (let offset = 0; offset < samples.length; offset++) {
      for (let i = 0; i < a.length; i++) {
        a[i] = samples[(i + offset) % samples.length]
        b[i] = samples[(i * 2 + offset) % samples.length]
      }
      api[name]()
      const expected = Array.from(output, (_, i) => {
        const lane = high ? i + output.length : i
        const value = widen(a[lane])
        return BigInt.asUintN(2 * bits, multiply ? value * widen(b[lane]) : value)
      })
      assert.deepEqual(Array.from(output, BigInt), expected, name)
    }
  }
}

export function checkVectorNarrowing(compile) {
  const cases = [
    ['i8x16', Int16Array, Int8Array, Uint8Array],
    ['i16x8', Int32Array, Int16Array, Uint16Array],
  ]
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape] of cases) {
    for (const suffix of ['', '-unsigned']) {
      source += `
(export/fn ${shape}${suffix} [] unit/T
  (memory/store-v128 m 32
    (${shape}/narrow${suffix} (memory/load-v128 m 0) (memory/load-v128 m 16))))`
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [shape, Input, Signed, Unsigned] of cases) {
    const input = new Input(api.page.buffer, 0, 32 / Input.BYTES_PER_ELEMENT)
    for (const unsigned of [false, true]) {
      const Output = unsigned ? Unsigned : Signed
      const bits = Output.BYTES_PER_ELEMENT * 8
      const min = unsigned ? 0 : -(2 ** (bits - 1))
      const max = unsigned ? 2 ** bits - 1 : 2 ** (bits - 1) - 1
      const values = [min - 1, min, min + 1, -1, 0, max - 1, max, max + 1, 42]
      const output = new Output(api.page.buffer, 32, input.length)
      for (let offset = 0; offset < values.length; offset++) {
        input.set(input.map((_, i) => values[(offset + i) % values.length]))
        api[shape + (unsigned ? '-unsigned' : '')]()
        assert.deepEqual(Array.from(output), Array.from(input, x => Math.min(max, Math.max(min, x))))
      }
    }
  }
}

export function checkVectorPairSums(compile) {
  const cases = [
    ['i16x8', 'widen-add-pairwise', Int8Array, Int16Array],
    ['i16x8', 'widen-add-pairwise-unsigned', Uint8Array, Uint16Array],
    ['i32x4', 'widen-add-pairwise', Int16Array, Int32Array],
    ['i32x4', 'widen-add-pairwise-unsigned', Uint16Array, Uint32Array],
    ['i32x4', 'dot', Int16Array, Int32Array],
  ]
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape, op] of cases) {
    const right = op === 'dot' ? ' (memory/load-v128 m 16)' : ''
    source += `
(export/fn ${shape}-${op} [] unit/T
  (memory/store-v128 m 32
    (${shape}/${op} (memory/load-v128 m 0)${right})))`
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [shape, op, Input, Output] of cases) {
    const n = 16 / Input.BYTES_PER_ELEMENT
    const left = new Input(api.page.buffer, 0, n)
    const right = new Input(api.page.buffer, 16, n)
    const result = new Output(api.page.buffer, 32, n / 2)
    const top = 2 ** (8 * Input.BYTES_PER_ELEMENT - 1)
    left.set(left.map((_, i) => [-top, -top, -1, -1, 3, 5, top - 1, 12][i % 8] + (i >> 3)))
    right.set(right.map((_, i) => [-top, -top, 7, -5, 9, -3, -1, 11][i % 8]))
    api[shape + '-' + op]()
    const term = i => op === 'dot' ? left[i] * right[i] : left[i]
    const expected = Output.from(result, (_, j) => term(2 * j) + term(2 * j + 1))
    assert.deepEqual(result, expected, shape + '/' + op)
  }
}

export function checkFloatUnary(compile) {
  const input = [-0, 0, -0.5, -1.5, 2.5, 3.5, 9, 2, -Infinity, Infinity, NaN, -2.25]
  const rounded = [-0, 0, -0, -2, 2, 4, 9, 2, -Infinity, Infinity, NaN, -2]
  const operations = {
    abs: Math.abs, neg: x => -x, sqrt: Math.sqrt,
    ceil: Math.ceil, floor: Math.floor, truncate: Math.trunc,
    nearest: (_, index) => rounded[index],
  }
  const floats = shapes.filter(([shape]) => shape.startsWith('f'))
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape] of floats) {
    for (const op of Object.keys(operations)) {
      source += `
(export/fn ${shape}-${op} [] unit/T
  (memory/store-v128 m 16 (${shape}/${op} (memory/load-v128 m 0))))`
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [shape, View] of floats) {
    const lanes = 16 / View.BYTES_PER_ELEMENT
    const src = new View(api.page.buffer, 0, lanes)
    const out = new View(api.page.buffer, 16, lanes)
    for (const [op, calculate] of Object.entries(operations)) {
      const expected = View.from(input, calculate)
      for (let i = 0; i < input.length; i += lanes) {
        src.set(input.slice(i, i + lanes))
        api[`${shape}-${op}`]()
        assert.deepEqual([...out], [...expected.subarray(i, i + lanes)], `${shape}/${op}`)
      }
    }
  }
}

export function checkFloatMinMax(compile) {
  const floats = shapes.filter(([shape]) => shape.startsWith('f'))
  const ops = ['min', 'max', 'pseudo-min', 'pseudo-max', 'relaxed-min', 'relaxed-max']
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape] of floats) {
    for (const op of ops) {
      source += `
(export/fn ${shape}-${op} [] unit/T
  (memory/store-v128 m 32
    (${shape}/${op} (memory/load-v128 m 0) (memory/load-v128 m 16))))`
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [shape, Float] of floats) {
    const narrow = Float === Float32Array
    const Word = narrow ? Uint32Array : BigUint64Array
    const samples = Float.from([-0, 0, -42, 7, -Infinity, Infinity, NaN, NaN])
    const bits = new Word(samples.buffer)
    bits[6] = narrow ? 0x7f800123 : 0x7ff0000000000123n
    bits[7] = narrow ? 0xffc00456 : 0xfff8000000000456n
    const lanes = 16 / Float.BYTES_PER_ELEMENT
    const words = new Word(api.page.buffer, 0, 3 * lanes)
    const values = new Float(api.page.buffer, 0, 3 * lanes)
    for (const op of ops) {
      for (let left = 0; left < samples.length; left++) {
        for (let start = 0; start < samples.length; start += lanes) {
          words.fill(bits[left], 0, lanes)
          words.set(bits.subarray(start, start + lanes), lanes)
          api[`${shape}-${op}`]()
          for (let lane = 0; lane < lanes; lane++) {
            const right = start + lane
            const a = samples[left], b = samples[right]
            const dest = 2 * lanes + lane
            if (op === 'min' || op === 'max') {
              assert.equal(values[dest], Math[op](a, b))
            } else if (op.startsWith('relaxed-')) {
              const actual = values[dest]
              if (Number.isNaN(a) || Number.isNaN(b)) {
                assert.ok(Number.isNaN(actual) || Object.is(actual, a) || Object.is(actual, b))
              } else if (a === 0 && b === 0 && !Object.is(a, b)) {
                assert.ok(actual === 0)
              } else {
                assert.equal(actual, op === 'relaxed-min' ? Math.min(a, b) : Math.max(a, b))
              }
            } else {
              const takeRight = op === 'pseudo-min' ? b < a : b > a
              assert.equal(words[dest], bits[takeRight ? right : left])
            }
          }
        }
      }
    }
  }
}

export function checkRelaxedMultiplyAdd(compile) {
  const floats = shapes.filter(([shape]) => shape.startsWith('f'))
  const ops = ['relaxed-mul-add', 'relaxed-neg-mul-add']
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [shape] of floats) {
    for (const op of ops) {
      source += `
(export/fn ${shape}-${op} [] unit/T
  (memory/store-v128 m 48
    (${shape}/${op}
      (memory/load-v128 m 0)
      (memory/load-v128 m 16)
      (memory/load-v128 m 32))))`
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [shape, Float] of floats) {
    const lanes = 16 / Float.BYTES_PER_ELEMENT
    const data = new Float(api.page.buffer, 0, 4 * lanes)
    const epsilon = Float === Float32Array ? 2 ** -15 : 2 ** -30
    const largest = Float === Float32Array ? (2 - 2 ** -23) * 2 ** 127 : Number.MAX_VALUE
    // (1 + e) * (1 - e) rounds to 1 before subtraction unless fused.
    const cases = [
      [2, 3, 5, [11]],
      [-4, 2, 1, [-7]],
      [1 + epsilon, 1 - epsilon, -1, [0, -(epsilon ** 2)]],
      [largest, 2, -largest, [largest, Infinity]],
    ]
    for (const op of ops) {
      for (let start = 0; start < cases.length; start += lanes) {
        for (let lane = 0; lane < lanes; lane++) {
          const [a, b, c] = cases[start + lane]
          data[lane] = op === 'relaxed-mul-add' ? a : -a
          data[lanes + lane] = b
          data[2 * lanes + lane] = c
        }
        api[`${shape}-${op}`]()
        for (let lane = 0; lane < lanes; lane++) {
          assert.ok(cases[start + lane][3].includes(data[3 * lanes + lane]), `${shape}/${op}`)
        }
      }
    }
  }
}

export function checkIntegerUnary(compile) {
  const integers = shapes.filter(([name]) => name.startsWith('i'))
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [name] of integers) {
    const ops = name === 'i8x16' ? ['abs', 'neg', 'count-ones'] : ['abs', 'neg']
    for (const op of ops) {
      source += `
(export/fn ${name}-${op} [] unit/T
  (memory/store-v128 m 16 (${name}/${op} (memory/load-v128 m 0))))`
    }
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const [name, View] of integers) {
    const lanes = 16 / View.BYTES_PER_ELEMENT
    const bits = View.BYTES_PER_ELEMENT * 8
    const limit = 1n << BigInt(bits - 1)
    const samples = [-limit, limit - 1n, -1n, 0n, 1n, -limit + 1n]
    const input = new View(api.page.buffer, 0, lanes)
    const output = new View(api.page.buffer, 16, lanes)
    for (let start = 0; start < samples.length; start += lanes) {
      for (let i = 0; i < lanes; i++) {
        const value = samples[(start + i) % samples.length]
        input[i] = View === BigInt64Array ? value : Number(value)
      }
      for (const op of ['abs', 'neg']) {
        api[`${name}-${op}`]()
        for (let i = 0; i < lanes; i++) {
          const x = BigInt(input[i])
          const expected = op === 'neg' || x < 0n ? -x : x
          assert.equal(BigInt(output[i]), BigInt.asIntN(bits, expected))
        }
      }
    }
  }
  const bytes = new Uint8Array(api.page.buffer, 0, 16)
  const counts = new Uint8Array(api.page.buffer, 16, 16)
  for (let start = 0; start < 256; start += 16) {
    for (let i = 0; i < 16; i++) bytes[i] = start + i
    api['i8x16-count-ones']()
    assert.deepEqual(counts, bytes.map(x => x.toString(2).replaceAll('0', '').length))
  }
}

export function checkVectorConversions(compile) {
  const identity = x => x
  const saturate = (x, min, max) => Number.isNaN(x) ? 0 : Math.min(max, Math.max(min, Math.trunc(x)))
  const cases = [
    ['f32x4/from-i32x4', Int32Array, Float32Array, identity],
    ['f32x4/from-i32x4-unsigned', Uint32Array, Float32Array, identity],
    ['f64x2/from-low-i32x4', Int32Array, Float64Array, identity],
    ['f64x2/from-low-i32x4-unsigned', Uint32Array, Float64Array, identity],
    ['f32x4/from-f64x2-zero', Float64Array, Float32Array, identity],
    ['f64x2/from-low-f32x4', Float32Array, Float64Array, identity],
  ]
  for (const [shape, Input] of [['f32x4', Float32Array], ['f64x2', Float64Array]]) {
    const end = shape === 'f64x2' ? '-zero' : ''
    cases.push(
      ['i32x4/truncate-saturating-' + shape + end, Input, Int32Array,
        x => saturate(x, -(2 ** 31), 2 ** 31 - 1)],
      ['i32x4/truncate-saturating-' + shape + '-unsigned' + end, Input, Uint32Array,
        x => saturate(x, 0, 2 ** 32 - 1)],
    )
  }
  let source = '(memory m 1) (export "page" (memory m))'
  for (const [index, [op]] of cases.entries()) {
    source += `
(export/fn convert${index} [] unit/T
  (memory/store-v128 m 16 (${op} (memory/load-v128 m 0))))`
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const samples = [-0, -0.75, NaN, Infinity, -Infinity, 1.75, -1.75, 2 ** 24 + 1,
    2 ** 24 + 3, 2 ** 31 - 0.25, -(2 ** 31) - 1, 2 ** 31, 2 ** 32 - 1,
    2 ** 32, 1 + 2 ** -24, 1 + 3 * 2 ** -24, 2 ** -149, -1e300]
  for (const [index, [op, Input, Output, convert]] of cases.entries()) {
    const input = new Input(api.page.buffer, 0, 16 / Input.BYTES_PER_ELEMENT)
    const out = new Output(api.page.buffer, 16, 16 / Output.BYTES_PER_ELEMENT)
    for (let start = 0; start < samples.length; start += Math.min(input.length, out.length)) {
      for (let i = 0; i < input.length; i++) input[i] = samples[(start + i) % samples.length]
      out.fill(42)
      api['convert' + index]()
      const expected = new Output(out.length)
      for (let i = 0; i < Math.min(out.length, input.length); i++) expected[i] = convert(input[i])
      assert.deepEqual([...out], [...expected], op)
    }
  }
}

export function checkRelaxedTruncation(compile) {
  let source = '(memory page 1) (export "page" (memory page))'
  let reference = '(module (memory (export "page") 1)'
  const cases = []
  for (const [shape, Input] of [['f32x4', Float32Array], ['f64x2', Float64Array]]) {
    for (const unsigned of [false, true]) {
      const zero = shape === 'f64x2'
      const name = 'convert' + cases.length
      const dx = 'i32x4/relaxed-truncate-' + shape + (unsigned ? '-unsigned' : '') + (zero ? '-zero' : '')
      const wasm = 'i32x4.relaxed_trunc_' + shape + (unsigned ? '_u' : '_s') + (zero ? '_zero' : '')
      source += `
(export/fn ${name} [] unit/T
  (memory/store-v128 page 16 (${dx} (memory/load-v128 page 0))))`
      reference += ` (func (export "${name}") (v128.store (i32.const 16)
        (${wasm} (v128.load (i32.const 0)))))`
      cases.push({name, Input, unsigned})
    }
  }
  const referenceBytes = execFileSync('wasm-tools', ['parse', '-'], {input: reference + ')'})
  const native = new WebAssembly.Instance(new WebAssembly.Module(referenceBytes)).exports
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const samples = [NaN, Infinity, -Infinity, -0, -0.875, -1.875, 42.75, 0,
    -(2 ** 31) - 1, -(2 ** 31) - 0.5, -(2 ** 31), 2 ** 31 - 0.5,
    2 ** 31, 2 ** 32 - 1, 2 ** 32 - 0.25, 2 ** 32]
  for (const {name, Input, unsigned} of cases) {
    const input = new Input(api.page.buffer, 0, 16 / Input.BYTES_PER_ELEMENT)
    const nativeInput = new Input(native.page.buffer, 0, input.length)
    const Output = unsigned ? Uint32Array : Int32Array
    const out = new Output(api.page.buffer, 16, 4)
    const expected = new Output(native.page.buffer, 16, 4)
    for (let i = 0; i < samples.length; i += input.length) {
      input.set(samples.slice(i, i + input.length))
      nativeInput.set(input)
      out.fill(42)
      native[name]()
      api[name]()
      assert.deepEqual(out, expected, name)
      for (const [lane, value] of input.entries()) {
        const integer = Math.trunc(value)
        if (integer >= (unsigned ? 0 : -(2 ** 31)) && integer < (unsigned ? 2 ** 32 : 2 ** 31)) {
          assert.equal(out[lane], integer || 0)
        }
      }
      for (let lane = input.length; lane < 4; lane++) assert.equal(out[lane], 0)
    }
  }
}

export function checkRelaxedProducts(compile) {
  const source = `
(memory m 1)
(export "page" (memory m))
(export/fn q15 [] unit/T
  (memory/store-v128 m 48
    (i16x8/relaxed-mul-q15-rounded (memory/load-v128 m 0) (memory/load-v128 m 16))))
(export/fn dot [] unit/T
  (memory/store-v128 m 48
    (i16x8/relaxed-dot (memory/load-v128 m 0) (memory/load-v128 m 16))))
(export/fn dotAdd [] unit/T
  (memory/store-v128 m 48
    (i32x4/relaxed-dot-add
      (memory/load-v128 m 0) (memory/load-v128 m 16) (memory/load-v128 m 32))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const buffer = api.page.buffer
  const left = new Int16Array(buffer, 0, 8)
  const right = new Int16Array(buffer, 16, 8)
  const result = new Int16Array(buffer, 48, 8)
  left.set([-32768, -32768, 32767, 0, 1, -1, 63, -63])
  right.set([-32768, 32767, 32767, 0, 16384, 16384, -511, 511])
  api.q15()
  assert.ok(result[0] === -32768 || result[0] === 32767)
  for (let i = 1; i < 8; i++) {
    assert.equal(result[i], Math.floor((left[i] * right[i] + 16384) / 32768))
  }
  const a = new Int8Array(buffer, 0, 16)
  const b = new Uint8Array(buffer, 16, 16)
  const acc = new Int32Array(buffer, 32, 4)
  const sums = new Int32Array(buffer, 48, 4)
  a.set([-128, -128, -128, -128, 127, 127, 127, 127, -6, 12, 78, -1, 0, 23, -81, 7])
  b.set([127, 127, 127, 127, 127, 127, 127, 127, 49, 27, 13, 17, 28, 11, 101, 8])
  acc.set([-2147483648, 2147483647, 98, -102])
  const pairs = Array.from({length: 8}, (_, i) => a[2 * i] * b[2 * i] + a[2 * i + 1] * b[2 * i + 1])
  api.dot()
  assert.deepEqual([...result], pairs)
  api.dotAdd()
  assert.deepEqual(sums, acc.map((v, i) => v + pairs[2 * i] + pairs[2 * i + 1]))
  b.fill(129, 0, 4)
  api.dot()
  assert.ok(result[0] === 32512 || result[0] === -32768)
  acc[0] = 7
  api.dotAdd()
  // Signed products, saturated unsigned pairs, or full-width unsigned products.
  assert.ok([65024 + 7, -65536 + 7, -66048 + 7].includes(sums[0]))
}
