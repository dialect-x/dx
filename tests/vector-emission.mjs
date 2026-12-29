import assert from 'node:assert/strict'

const bytes = '255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254'
const literal = `(v128/literal [${bytes}])`
const constant = `(v128.const i8x16 ${bytes})`
const n = '(local.get 0)'
const shapes = [
  ['i8x16', 15, 'i32', [-1, 128, 256]], ['i16x8', 7, 'i32', [-1, 32768, 65536]],
  ['i32x4', 3, 'i32', [-1, 2147483647]], ['i64x2', 1, 'i64', [-1n, 1n << 48n]],
  ['f32x4', 3, 'f32', [-0, 0.1, Infinity]], ['f64x2', 1, 'f64', [-0, -1.5, NaN]],
]

function arithmetic(shape, vector) {
  const low = '(i32x4/replace-lane (i32x4/splat n) 1 -123456)'
  const high = '(i32x4/replace-lane (i32x4/splat 42) 3 n)'
  const operands = [`(v128/^ ${literal} (i32x4/splat n))`, `(v128/^ ${low} ${high})`, high]
  const a = `(i32x4.replace_lane 1 (i32x4.splat ${n}) (i32.const -123456))`
  const b = `(i32x4.replace_lane 3 (i32x4.splat (i32.const 42)) ${n})`
  const reference = [`(v128.xor ${constant} (i32x4.splat ${n}))`, `(v128.xor ${a} ${b})`, b]
  function operation(arity, op, instruction) {
    vector(shape + '-' + instruction.replaceAll('_', '-'),
      `(${shape}/${op} ${operands.slice(0, arity).join(' ')})`,
      `(${shape}.${instruction} ${reference.slice(0, arity).join(' ')})`,
      [[0], [0x40400000], [-1234567]])
  }
  const unary = (op, instruction = op) => operation(1, op, instruction)
  const binary = (op, instruction = op) => operation(2, op, instruction)
  const ternary = (op, instruction) => operation(3, op, instruction)
  unary('abs')
  unary('neg')
  binary('+', 'add')
  binary('-', 'sub')
  if (shape !== 'i8x16') binary('*', 'mul')
  if (shape.startsWith('f')) {
    for (const op of ['ceil', 'floor', 'nearest', 'sqrt']) unary(op)
    unary('truncate', 'trunc')
    if (shape === 'f32x4') {
      unary('from-f64x2-zero', 'demote_f64x2_zero')
      unary('from-i32x4', 'convert_i32x4_s')
      unary('from-i32x4-unsigned', 'convert_i32x4_u')
    } else {
      unary('from-low-f32x4', 'promote_low_f32x4')
      unary('from-low-i32x4', 'convert_low_i32x4_s')
      unary('from-low-i32x4-unsigned', 'convert_low_i32x4_u')
    }
    binary('/', 'div')
    for (const op of ['min', 'max']) {
      binary(op)
      binary('pseudo-' + op, 'p' + op)
      binary('relaxed-' + op, 'relaxed_' + op)
    }
    ternary('relaxed-mul-add', 'relaxed_madd')
    ternary('relaxed-neg-mul-add', 'relaxed_nmadd')
    return
  }
  ternary('relaxed-lane-select', 'relaxed_laneselect')
  const smaller = {i16x8: 'i8x16', i32x4: 'i16x8', i64x2: 'i32x4'}[shape]
  const larger = {i8x16: 'i16x8', i16x8: 'i32x4'}[shape]
  for (const [suffix, sign] of [['', 's'], ['-unsigned', 'u']]) {
    if (shape !== 'i64x2') {
      binary('min' + suffix, 'min_' + sign)
      binary('max' + suffix, 'max_' + sign)
    }
    if (smaller) {
      for (const half of ['low', 'high']) {
        unary('widen-' + half + suffix, `extend_${half}_${smaller}_${sign}`)
        binary('widen-mul-' + half + suffix, `extmul_${half}_${smaller}_${sign}`)
      }
      if (shape !== 'i64x2') unary('widen-add-pairwise' + suffix, `extadd_pairwise_${smaller}_${sign}`)
    }
    if (larger) {
      binary('add-saturating' + suffix, 'add_sat_' + sign)
      binary('sub-saturating' + suffix, 'sub_sat_' + sign)
      binary('narrow' + suffix, `narrow_${larger}_${sign}`)
    }
    if (shape === 'i32x4') {
      for (const [source, zero] of [['f32x4', ''], ['f64x2', '_zero']]) {
        const from = source + suffix + (zero ? '-zero' : '')
        unary('truncate-saturating-' + from, `trunc_sat_${source}_${sign}${zero}`)
        unary('relaxed-truncate-' + from, `relaxed_trunc_${source}_${sign}${zero}`)
      }
    }
  }
  if (larger) binary('average-unsigned', 'avgr_u')
  if (shape === 'i8x16') {
    unary('count-ones', 'popcnt')
    binary('relaxed-swizzle', 'relaxed_swizzle')
  }
  if (shape === 'i16x8') {
    binary('mul-q15-rounded-saturating', 'q15mulr_sat_s')
    binary('relaxed-mul-q15-rounded', 'relaxed_q15mulr_s')
    binary('relaxed-dot', 'relaxed_dot_i8x16_i7x16_s')
  }
  if (shape === 'i32x4') {
    binary('dot', 'dot_i16x8_s')
    ternary('relaxed-dot-add', 'relaxed_dot_i8x16_i7x16_add_s')
  }
}

function lanes(add, vector) {
  for (const [shape, lane, type, inputs] of shapes) {
    const integer = shape.startsWith('i')
    const mask = shape.replace('f', 'i')
    const pairs = type === 'i64' ? [[-1n, 1n], [2n, -3n], [0n, 0n]] :
      integer ? [[-1, 1], [2, -3], [0, 0]] : [[NaN, 1], [2, NaN], [-0, 0], [1, -2], [-1, 1]]
    const value = `(${shape}/replace-lane (${shape}/splat x) ${lane} y)`
    const reference = `(${shape}.replace_lane ${lane} (${shape}.splat (local.get 0)) (local.get 1))`
    const comparisons = [
      ['equal', '=', 'eq'], ['not-equal', '!=', 'ne'], ['less', '<', 'lt'],
      ['greater', '>', 'gt'], ['less-equal', '<=', 'le'], ['greater-equal', '>=', 'ge'],
    ]
    for (const [op, symbol, code] of comparisons) {
      const ordered = integer && code !== 'eq' && code !== 'ne'
      function compare(key, name, opcode) {
        add(shape + '-' + key, type, 'i32',
          `(${mask}/bitmask (${shape}/${name} ${value} (${shape}/splat y)))`,
          `(${mask}.bitmask (${shape}.${opcode} ${reference} (${shape}.splat (local.get 1))))`, pairs)
      }
      compare(op, op, ordered ? code + '_s' : code)
      compare(code, symbol, ordered ? code + '_s' : code)
      if (ordered && lane > 1) compare(op + '-unsigned', op + '-unsigned', code + '_u')
    }
    if (integer) {
      const reductions = type === 'i64' ? [[1n, 0n], [1n, -1n], [-1n, 1n]] : [[1, 0], [1, -1], [-1, 1]]
      add(shape + '-all', type, 'bool', `(${shape}/all-true ${value})`, `(${shape}.all_true ${reference})`, reductions)
      add(shape + '-mask', type, 'i32', `(${shape}/bitmask ${value})`, `(${shape}.bitmask ${reference})`, reductions)
      for (const [op, symbol, code] of [
        ['shift-left', '<<', 'shl'], ['shift-right', '>>', 'shr_s'], ['shift-right-unsigned', '>>>', 'shr_u'],
      ]) {
        for (const name of [op, symbol]) {
          vector(shape + '-' + op + (name === symbol ? '-symbol' : ''),
            `(${shape}/${name} ${literal} n)`, `(${shape}.${code} ${constant} ${n})`, [[1], [31], [65]])
        }
      }
    }
    const args = inputs.map((x, i) => [x, inputs[(i + 1) % inputs.length]])
    for (const i of [0, lane]) {
      add(shape + '-' + i, type, type, `(${shape}/extract-lane ${value} ${i})`,
        `(${shape}.extract_lane${lane > 4 ? '_s' : ''} ${i} ${reference})`, args)
    }
    if (lane > 4) add(shape + '-unsigned', type, type, `(${shape}/extract-lane-unsigned ${value} ${lane})`,
      `(${shape}.extract_lane_u ${lane} ${reference})`, args)
    arithmetic(shape, vector)
  }
}

function bits(add, vector) {
  const x = '(i8x16/splat n)'
  const y = `(i8x16.splat ${n})`
  for (const [op, ...names] of [
    ['not', 'not', '~'], ['and', 'and', '&'], ['andnot', 'and-not'], ['or', 'or', '|'],
    ['xor', 'xor', '^'], ['bitselect', 'bit-select'],
  ]) {
    const operands = op === 'not' ? x : op === 'bitselect' ? `${x} ${literal} (i8x16/splat 85)` : `${literal} ${x}`
    const reference = op === 'not' ? y : op === 'bitselect' ?
      `${y} ${constant} (i8x16.splat (i32.const 85))` : `${constant} ${y}`
    for (const [i, name] of names.entries()) {
      const dx = `(v128/${name} ${operands})`
      const wat = `(v128.${op} ${reference})`
      const inputs = [[0], [42], [255]]
      vector(`bits-${op}-${i}`, dx, wat, inputs)
      add(`bits-${op}-${i}-word`, null, 'i32', `(i32x4/extract-lane ${dx} 0)`,
        `(i32x4.extract_lane 0 ${wat})`, inputs)
    }
  }
  add('any', null, 'bool', `(v128/any-true ${x})`, `(v128.any_true ${y})`, [[0], [1], [128], [256]])
  const order = '0 31 2 16 4 5 6 7 8 9 10 11 12 13 14 15'
  const shuffle = `(i8x16/shuffle ${literal} ${x} [${order}])`
  const shuffled = `(i8x16.shuffle ${order} ${constant} ${y})`
  vector('permute', shuffle, shuffled, [[0], [255]])
  add('permute-word', null, 'i32', `(i32x4/extract-lane ${shuffle} 0)`,
    `(i32x4.extract_lane 0 ${shuffled})`, [[0], [255]])
  const swizzle = `(i8x16/swizzle ${literal} ${x})`
  const swizzled = `(i8x16.swizzle ${constant} ${y})`
  const indices = [[0], [15], [16], [-1]]
  vector('pick', swizzle, swizzled, indices)
  add('pick-byte', null, 'i32', `(i8x16/extract-lane-unsigned ${swizzle} 0)`,
    `(i8x16.extract_lane_u 0 ${swizzled})`, indices)
}

/** Checks vector results against explicit Wasm instructions in the same engine, including relaxed SIMD. */
export function checkVectorEmission(compile, assemble) {
  const functions = []
  const instructions = []
  const cases = new Map()
  function add(key, pair, result, body, wat, inputs) {
    assert.ok(!cases.has(key), key)
    const params = pair ? `(x ${pair}/T) (y ${pair}/T)` : '(n i32/T)'
    const types = pair ? pair + ' ' + pair : 'i32'
    functions.push(`(export/fn ${key} [${params}] ${result}/T ${body})`)
    instructions.push(`(func (export "${key}") (param ${types}) (result ${result === 'bool' ? 'i32' : result}) ${wat})`)
    cases.set(key, inputs)
  }
  function vector(key, body, wat, inputs) {
    for (const half of [0, 1]) {
      add(key + '-' + half, null, 'i64', `(i64x2/extract-lane ${body} ${half})`,
        `(i64x2.extract_lane ${half} ${wat})`, inputs)
    }
  }
  lanes(add, vector)
  bits(add, vector)
  const expected = assemble('(module\n' + instructions.join('\n') + ')')
  const {actual, reference} = compile(functions.join('\n'), [...cases.keys()])
  let checks = 0
  for (const [name, inputs] of cases) {
    for (const args of inputs) {
      const result = actual[name](...args)
      assert.equal(result, expected[name](...args), name + ' ' + args)
      if (reference) assert.equal(result, reference[name](...args), name + ' ' + args)
      checks++
    }
  }
  console.log(`Checked ${checks} SIMD results across ${cases.size} exports`)
}
