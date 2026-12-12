import assert from 'node:assert/strict'

// A row names the Wasm mnemonic, dX spelling and subopcode for each applicable
// shape. The body tests exercise padded encodings. The runtime tests assemble
// the mnemonics independently and compare every output byte.
const shapes = ['i8x16', 'i16x8', 'i32x4', 'i64x2', 'f32x4', 'f64x2']
const families = {
  unary: [
    ['demote_f64x2_zero', 'from-f64x2-zero', {f32x4: 94}],
    ['promote_low_f32x4', 'from-low-f32x4', {f64x2: 95}],
    ['abs', 'abs', {i8x16: 96, i16x8: 128, i32x4: 160, i64x2: 192, f32x4: 224, f64x2: 236}],
    ['neg', 'neg', {i8x16: 97, i16x8: 129, i32x4: 161, i64x2: 193, f32x4: 225, f64x2: 237}],
    ['popcnt', 'count-ones', {i8x16: 98}],
    ['ceil', 'ceil', {f32x4: 103, f64x2: 116}],
    ['floor', 'floor', {f32x4: 104, f64x2: 117}],
    ['trunc', 'truncate', {f32x4: 105, f64x2: 122}],
    ['nearest', 'nearest', {f32x4: 106, f64x2: 148}],
    ['extadd_pairwise_i8x16_s', 'widen-add-pairwise', {i16x8: 124}],
    ['extadd_pairwise_i8x16_u', 'widen-add-pairwise-unsigned', {i16x8: 125}],
    ['extadd_pairwise_i16x8_s', 'widen-add-pairwise', {i32x4: 126}],
    ['extadd_pairwise_i16x8_u', 'widen-add-pairwise-unsigned', {i32x4: 127}],
    ['extend_low_i8x16_s', 'widen-low', {i16x8: 135}],
    ['extend_high_i8x16_s', 'widen-high', {i16x8: 136}],
    ['extend_low_i8x16_u', 'widen-low-unsigned', {i16x8: 137}],
    ['extend_high_i8x16_u', 'widen-high-unsigned', {i16x8: 138}],
    ['extend_low_i16x8_s', 'widen-low', {i32x4: 167}],
    ['extend_high_i16x8_s', 'widen-high', {i32x4: 168}],
    ['extend_low_i16x8_u', 'widen-low-unsigned', {i32x4: 169}],
    ['extend_high_i16x8_u', 'widen-high-unsigned', {i32x4: 170}],
    ['extend_low_i32x4_s', 'widen-low', {i64x2: 199}],
    ['extend_high_i32x4_s', 'widen-high', {i64x2: 200}],
    ['extend_low_i32x4_u', 'widen-low-unsigned', {i64x2: 201}],
    ['extend_high_i32x4_u', 'widen-high-unsigned', {i64x2: 202}],
    ['sqrt', 'sqrt', {f32x4: 227, f64x2: 239}],
    ['trunc_sat_f32x4_s', 'truncate-saturating-f32x4', {i32x4: 248}],
    ['trunc_sat_f32x4_u', 'truncate-saturating-f32x4-unsigned', {i32x4: 249}],
    ['convert_i32x4_s', 'from-i32x4', {f32x4: 250}],
    ['convert_i32x4_u', 'from-i32x4-unsigned', {f32x4: 251}],
    ['trunc_sat_f64x2_s_zero', 'truncate-saturating-f64x2-zero', {i32x4: 252}],
    ['trunc_sat_f64x2_u_zero', 'truncate-saturating-f64x2-unsigned-zero', {i32x4: 253}],
    ['convert_low_i32x4_s', 'from-low-i32x4', {f64x2: 254}],
    ['convert_low_i32x4_u', 'from-low-i32x4-unsigned', {f64x2: 255}],
    ['relaxed_trunc_f32x4_s', 'relaxed-truncate-f32x4', {i32x4: 257}],
    ['relaxed_trunc_f32x4_u', 'relaxed-truncate-f32x4-unsigned', {i32x4: 258}],
    ['relaxed_trunc_f64x2_s_zero', 'relaxed-truncate-f64x2-zero', {i32x4: 259}],
    ['relaxed_trunc_f64x2_u_zero', 'relaxed-truncate-f64x2-unsigned-zero', {i32x4: 260}],
  ],
  reduce: [
    ['all_true', 'all-true', {i8x16: 99, i16x8: 131, i32x4: 163, i64x2: 195}],
    ['bitmask', 'bitmask', {i8x16: 100, i16x8: 132, i32x4: 164, i64x2: 196}],
  ],
  binary: [
    ['narrow_i16x8_s', 'narrow', {i8x16: 101}],
    ['narrow_i16x8_u', 'narrow-unsigned', {i8x16: 102}],
    ['add', '+', {i8x16: 110, i16x8: 142, i32x4: 174, i64x2: 206, f32x4: 228, f64x2: 240}],
    ['add_sat_s', 'add-saturating', {i8x16: 111, i16x8: 143}],
    ['add_sat_u', 'add-saturating-unsigned', {i8x16: 112, i16x8: 144}],
    ['sub', '-', {i8x16: 113, i16x8: 145, i32x4: 177, i64x2: 209, f32x4: 229, f64x2: 241}],
    ['sub_sat_s', 'sub-saturating', {i8x16: 114, i16x8: 146}],
    ['sub_sat_u', 'sub-saturating-unsigned', {i8x16: 115, i16x8: 147}],
    ['min_s', 'min', {i8x16: 118, i16x8: 150, i32x4: 182}],
    ['min_u', 'min-unsigned', {i8x16: 119, i16x8: 151, i32x4: 183}],
    ['max_s', 'max', {i8x16: 120, i16x8: 152, i32x4: 184}],
    ['max_u', 'max-unsigned', {i8x16: 121, i16x8: 153, i32x4: 185}],
    ['avgr_u', 'average-unsigned', {i8x16: 123, i16x8: 155}],
    ['q15mulr_sat_s', 'mul-q15-rounded-saturating', {i16x8: 130}],
    ['narrow_i32x4_s', 'narrow', {i16x8: 133}],
    ['narrow_i32x4_u', 'narrow-unsigned', {i16x8: 134}],
    ['mul', '*', {i16x8: 149, i32x4: 181, i64x2: 213, f32x4: 230, f64x2: 242}],
    ['extmul_low_i8x16_s', 'widen-mul-low', {i16x8: 156}],
    ['extmul_high_i8x16_s', 'widen-mul-high', {i16x8: 157}],
    ['extmul_low_i8x16_u', 'widen-mul-low-unsigned', {i16x8: 158}],
    ['extmul_high_i8x16_u', 'widen-mul-high-unsigned', {i16x8: 159}],
    ['dot_i16x8_s', 'dot', {i32x4: 186}],
    ['extmul_low_i16x8_s', 'widen-mul-low', {i32x4: 188}],
    ['extmul_high_i16x8_s', 'widen-mul-high', {i32x4: 189}],
    ['extmul_low_i16x8_u', 'widen-mul-low-unsigned', {i32x4: 190}],
    ['extmul_high_i16x8_u', 'widen-mul-high-unsigned', {i32x4: 191}],
    ['extmul_low_i32x4_s', 'widen-mul-low', {i64x2: 220}],
    ['extmul_high_i32x4_s', 'widen-mul-high', {i64x2: 221}],
    ['extmul_low_i32x4_u', 'widen-mul-low-unsigned', {i64x2: 222}],
    ['extmul_high_i32x4_u', 'widen-mul-high-unsigned', {i64x2: 223}],
    ['div', '/', {f32x4: 231, f64x2: 243}],
    ['min', 'min', {f32x4: 232, f64x2: 244}],
    ['max', 'max', {f32x4: 233, f64x2: 245}],
    ['pmin', 'pseudo-min', {f32x4: 234, f64x2: 246}],
    ['pmax', 'pseudo-max', {f32x4: 235, f64x2: 247}],
    ['relaxed_min', 'relaxed-min', {f32x4: 269, f64x2: 271}],
    ['relaxed_max', 'relaxed-max', {f32x4: 270, f64x2: 272}],
    ['relaxed_q15mulr_s', 'relaxed-mul-q15-rounded', {i16x8: 273}],
    ['relaxed_dot_i8x16_i7x16_s', 'relaxed-dot', {i16x8: 274}],
  ],
  shift: [
    ['shl', '<<', {i8x16: 107, i16x8: 139, i32x4: 171, i64x2: 203}],
    ['shr_s', '>>', {i8x16: 108, i16x8: 140, i32x4: 172, i64x2: 204}],
    ['shr_u', '>>>', {i8x16: 109, i16x8: 141, i32x4: 173, i64x2: 205}],
  ],
  ternary: [
    ['relaxed_madd', 'relaxed-mul-add', {f32x4: 261, f64x2: 263}],
    ['relaxed_nmadd', 'relaxed-neg-mul-add', {f32x4: 262, f64x2: 264}],
    ['relaxed_laneselect', 'relaxed-lane-select', {i8x16: 265, i16x8: 266, i32x4: 267, i64x2: 268}],
    ['relaxed_dot_i8x16_i7x16_add_s', 'relaxed-dot-add', {i32x4: 275}],
  ],
}

function* operations() {
  for (const [family, rows] of Object.entries(families)) {
    for (const [op, spelling, codes] of rows) {
      for (const [shape, code] of Object.entries(codes)) {
        yield {shape, family, code, op, spelling}
      }
    }
  }
}

export function checkLaneEncodings(instructions) {
  const kinds = {unary: 10, reduce: 11, binary: 12, shift: 13, ternary: 14}
  for (const {shape, family, code} of operations()) {
    const padded = [(code & 127) | 128, (code >> 7) | 128, 0]
    instructions([0, 253, ...padded, 11], [[shapes.indexOf(shape), kinds[family]], [11, 0]])
  }
}

function operands(shape, op) {
  // Use exact finite operands where relaxed arithmetic permits different rounding.
  if (op.includes('f64x2') || shape === 'f64x2' && !op.includes('i32x4') && !op.includes('f32x4')) {
    return ['f64x2 2.25 9', 'f64x2 4 2', 'f64x2 1 3']
  }
  if (op.includes('f32x4') || shape === 'f32x4' && !op.includes('i32x4')) {
    return ['f32x4 2.25 9 0.5 4', 'f32x4 4 2 1 8', 'f32x4 1 3 2 1']
  }
  if (op.includes('relaxed_dot')) {
    return ['i32x4 0x03040506 7 -1 11', 'i32x4 0x01020304 5 2 9', 'i32x4 11 17 23 41']
  }
  return [
    'i32x4 0x807fff00 0x7fff8000 0x7fffffff 0x80000000',
    'i32x4 0x01010101 0x00010001 2 -1',
    'i32x4 -1 0 -1 0',
  ]
}

function addLaneOperations(cases) {
  for (const {shape, family, op, spelling} of operations()) {
    const name = shape + '_' + op
    const symbol = shape + '/' + spelling
    const [a, b, c] = operands(shape, op).map(data => 'v128.const ' + data)
    const args = {unary: a, reduce: a, shift: `${a} local.get 0`,
      binary: `${a} ${b}`, ternary: `${a} ${b} ${c}`}
    const result = family === 'reduce' ? ' i32x4.splat' : ''
    const body = `${args[family]} ${shape}.${op}${result}`
    cases.push([name, symbol, body, family === 'shift' ? [-1, 0, 1, 32, 65] : [0]])
    if (shape.startsWith('i') && /^(add|sub|mul)(_|$)/.test(op)) {
      // Both signed limits, unsigned wrap at zero and carry out of the high bit.
      const bits = Number(shape.slice(1, shape.indexOf('x')))
      const limit = 1n << BigInt(bits - 1)
      const lanes = 128 / bits
      for (const [i, pair] of [[limit - 1n, -limit], [-1n, 0n]].entries()) {
        const values = Array.from({length: lanes}, (_, n) => pair[n % 2]).join(' ')
        const step = Array(lanes).fill(op === 'mul' ? 3 : 1).join(' ')
        cases.push([name + '_limits_' + i, symbol,
          `v128.const ${shape} ${values} v128.const ${shape} ${step} ${shape}.${op}`])
      }
    }
    if (family === 'reduce') {
      cases.push([name + '_zero', symbol, `v128.const i32x4 0 0 0 0 ${shape}.${op} i32x4.splat`])
      cases.push([name + '_ones', symbol, `v128.const i32x4 -1 -1 -1 -1 ${shape}.${op} i32x4.splat`])
    }
  }
}

// Store each load into a separate window so JS never has to pass a v128.
// Keep the source and destination memories distinct to catch index changes.
function checkVectorMemory(assemble, recover, compile) {
  const loads = ['load', 'load8x8_s', 'load8x8_u', 'load16x4_s', 'load16x4_u',
    'load32x2_s', 'load32x2_u', 'load8_splat', 'load16_splat', 'load32_splat',
    'load64_splat', 'load32_zero', 'load64_zero']
  for (const address of ['i32', 'i64']) {
    const limits = address === 'i32' ? '1' : 'i64 1'
    const constant = address + '.const'
    const seed = 'v128.const i32x4 0xfedcba98 0x12345678 0x87654321 0x10203040'
    const body = loads.map((op, i) =>
      `i32.const ${16 * i} ${constant} 2 v128.${op} $src offset=3 align=1 v128.store $dest align=16`)
    for (const [i, bits] of [8, 16, 32, 64].entries()) {
      const lane = 128 / bits - 1
      body.push(`i32.const ${256 + i * 16} ${constant} 1 ${seed}
        v128.load${bits}_lane $src offset=4 align=1 ${lane} v128.store $dest`)
      body.push(`${constant} ${64 + i * 16} ${seed} v128.store${bits}_lane $src offset=3 align=1 ${lane}`)
    }
    const original = assemble(`(module
      (import "env" "dest" (memory $dest 1))
      (import "env" "src" (memory $src ${limits}))
      (func (export "copy") (result i32) ${body.join('\n')} i32.const 1))`)
    const source = recover(original, 'copy')
    assert.ok(source.includes('memory/load8-lane'), source)
    const rebuilt = compile(source)
    function run(binary) {
      const src = new WebAssembly.Memory(address === 'i32' ? {initial: 1} : {address, initial: 1n})
      const dest = new WebAssembly.Memory({initial: 1})
      const input = new Uint8Array(src.buffer)
      input.set([0x80, 0xff, 0x55, 0x81, 0x0b, 0, 1, 254, 8, 9, 10, 11, 12, 13, 14, 15], 5)
      input.fill(42, 64, 128)
      const {copy} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {src, dest}}).exports
      assert.equal(copy(), 1)
      return [input.slice(0, 128), new Uint8Array(dest.buffer, 0, 320)]
    }
    assert.deepEqual(run(rebuilt), run(original), address)
    for (const [op, value, error] of [
      ['load8_lane align=2 0', seed, 'unsupported memory'],
      ['load8x8_s align=16', '', 'unsupported memory'],
      ['load32_lane 1', 'i32.const 0', 'invalid'],
      ['store64_lane 0', '', 'missing operand'],
    ]) {
      const bad = assemble(`(module (memory ${limits}) (func (export "bad")
        ${constant} 0 ${value} v128.${op} ${op.startsWith('load') ? 'drop' : ''}))`)
      assert.equal(recover(bad, 'bad'), error, op)
    }
  }
  for (const offset of ['65533', '4294967296', '18446744073709551615']) {
    const binary = assemble(`(module (import "env" "heap" (memory i64 1))
      (func (export "save") i64.const 0 v128.const i32x4 1 2 3 4
        v128.store32_lane offset=${offset} align=1 2))`)
    for (const candidate of [binary, compile(recover(binary, 'save'))]) {
      const heap = new WebAssembly.Memory({address: 'i64', initial: 1n})
      const {save} = new WebAssembly.Instance(new WebAssembly.Module(candidate), {env: {heap}}).exports
      assert.throws(save, WebAssembly.RuntimeError)
      assert.ok(new Uint8Array(heap.buffer).every(byte => byte === 0))
    }
  }
}

export function checkSimdRecovery(compile, {assemble, recover, recoverAll}) {
  {
    checkVectorMemory(assemble, recover, compile)
    // Keep vector results inside Wasm and inspect all lanes through memory.
    const lanes = [255, 128, 0, 11, 1, 127, 253, 12, 5, 6, 7, 8, 9, 10, 11, 254]
    const literal = `v128.const i8x16 ${lanes.join(' ')}`
    const original = assemble(`(module
      (global $saved (mut v128) (v128.const i32x4 -1 -1 -1 -1))
      (func $id (param v128) (result v128) local.get 0)
      (func (export "choose") (param i32) (result v128) (local v128)
        ${literal} call $id local.get 1 local.get 0 select (result v128))
      (func (export "swap") (param i32) (result v128)
        global.get $saved ${literal} global.set $saved))`)
    const observer = new WebAssembly.Module(assemble(`(module
      (import "m" "f" (func $f (param i32) (result v128)))
      (memory (export "memory") 1)
      (func (export "run") (param i32)
        i32.const 0 local.get 0 call $f v128.store))`))
    function observe(binary, name) {
      return observeFunction(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports[name])
    }
    function observeFunction(f) {
      const {run, memory} = new WebAssembly.Instance(observer, {m: {f}}).exports
      const bytes = new Uint8Array(memory.buffer, 0, 16)
      return arg => {
        bytes.fill(42)
        run(arg)
        return [...bytes]
      }
    }
    for (const [name, initial] of [['choose', 0], ['swap', 255]]) {
      const source = recover(original, name)
      assert.ok(source.includes(`(v128/literal [${lanes.join(' ')}])`), source)
      for (const binary of [original, compile(source)]) {
        const read = observe(binary, name)
        assert.deepEqual(read(0), Array(16).fill(initial))
        assert.deepEqual(read(1), lanes)
      }
    }

    for (const [shape, scalar, bits, wrong] of [
      ['i8x16', 'i32', '0x123456fe', 'i64'],
      ['i16x8', 'i32', '0x1234ff01', 'i64'],
      ['i32x4', 'i32', '-2147483648', 'f32'],
      ['i64x2', 'i64', '0xfedcba9876543210', 'i32'],
      ['f32x4', 'f32', '-0', 'f64'],
      ['f32x4', 'f32', 'nan:0x412345', 'i32'],
      ['f64x2', 'f64', '-0', 'f32'],
      ['f64x2', 'f64', '-nan:0x8123456789abc', 'i64'],
    ]) {
      const splat = operand => assemble(`(module (func (export "splat") (param i32) (result v128)
        ${operand} ${shape}.splat))`)
      const binary = splat(`${scalar}.const ${bits}`)
      const source = recover(binary, 'splat')
      assert.ok(source.includes(`(${shape}/splat `), source)
      assert.deepEqual(observe(compile(source), 'splat')(0), observe(binary, 'splat')(0), shape)
      assert.equal(recover(splat(`${wrong}.const 0`), 'splat'), 'invalid')
      assert.equal(recover(splat(''), 'splat'), 'missing operand')
    }

    // Keep extracted floating-point bits in Wasm. For short lanes, widen to
    // i32 before splatting so sign extension affects the observed bytes.
    const laneSource = 'v128.const i32x4 0xffc543f1 0xfff81234 0x80000000 0xffc123ab'
    const laneCases = []
    for (const [shape, scalar, replacement, count] of [
      ['i8x16', 'i32', '0x10203fe', 16],
      ['i16x8', 'i32', '0xff01', 8],
      ['i32x4', 'i32', '0x87654321', 4],
      ['i64x2', 'i64', '0x8765432101234567', 2],
      ['f32x4', 'f32', '-nan:0x432123', 4],
      ['f64x2', 'f64', '-0', 2],
    ]) {
      const narrow = count > 4
      for (const lane of [0, count - 1]) {
        const prefix = shape + '_' + lane
        laneCases.push([prefix + '_replace', `${shape}/replace-lane`,
          `${laneSource} ${scalar}.const ${replacement} ${shape}.replace_lane ${lane}`])
        for (const suffix of narrow ? ['_s', '_u'] : ['']) {
          const dest = narrow ? 'i32x4' : shape
          laneCases.push([prefix + '_extract' + suffix,
            shape + '/extract-lane' + (suffix === '_u' ? '-unsigned' : ''),
            `${laneSource} ${shape}.extract_lane${suffix} ${lane} ${dest}.splat`])
        }
      }
    }
    const predicates = [['eq', '='], ['ne', '!='], ['lt', '<'], ['gt', '>'], ['le', '<='], ['ge', '>=']]
    const unsigned = ['less', 'greater', 'less-equal', 'greater-equal']
    for (const shape of ['i8x16', 'i16x8', 'i32x4', 'i64x2', 'f32x4', 'f64x2']) {
      const integer = shape.startsWith('i')
      const narrow = integer && shape !== 'i64x2'
      const inputs = integer
        ? ['i32x4 -1 0x80000000 1 0', 'i32x4 0 1 -1 0']
        : shape === 'f32x4'
          ? ['f32x4 -0 nan 1 -1', 'f32x4 0 1 -1 1']
          : ['f64x2 -0 nan', 'f64x2 0 1']
      const args = inputs.map(x => 'v128.const ' + x).join(' ')
      for (const [i, [predicate, symbol]] of predicates.entries()) {
        const suffix = integer && i >= 2 ? '_s' : ''
        laneCases.push([shape + '_' + predicate, shape + '/' + symbol, `${args} ${shape}.${predicate}${suffix}`])
        if (shape === 'f64x2' || shape === 'i64x2') {
          const ordered = `v128.const ${shape} -1 2 v128.const ${shape} 1 2`
          laneCases.push([shape + '_ordered_' + predicate, shape + '/' + symbol,
            `${ordered} ${shape}.${predicate}${suffix}`])
        }
        if (narrow && i >= 2) laneCases.push([shape + '_' + predicate + '_u',
          shape + '/' + unsigned[i - 2] + '-unsigned', `${args} ${shape}.${predicate}_u`])
      }
    }
    addLaneOperations(laneCases)
    const laneModule = assemble(`(module
      ${laneCases.map(([name, , body]) => `(func (export "${name}") (param i32) (result v128) ${body})`).join('\n')})`)
    const sourceText = recoverAll(laneModule)
    const originalLanes = new WebAssembly.Instance(new WebAssembly.Module(laneModule)).exports
    const rebuiltLanes = new WebAssembly.Instance(new WebAssembly.Module(compile(sourceText))).exports
    for (const [name, symbol, , inputs = [0]] of laneCases) {
      assert.ok(sourceText.includes(`(${symbol} `), symbol)
      const original = observeFunction(originalLanes[name])
      const rebuilt = observeFunction(rebuiltLanes[name])
      for (const input of inputs) assert.deepEqual(rebuilt(input), original(input), `${name}(${input})`)
    }

    const first = 'v128.const i8x16 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15'
    const second = 'v128.const i8x16 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31'
    const permutation = [31, 0, 1, 16, 17, 2, 15, 30, 11, 5, 22, 3, 4, 4, 5, 6]
    const indices = [15, 0, 3, 3, 1, 2, 12, 5, 11, 14, 7, 13, 10, 4, 6, 9]
    for (const [op, body, expected] of [
      ['shuffle', `${first} ${second} i8x16.shuffle ${permutation.join(' ')}`, permutation],
      ['swizzle', `${first} v128.const i8x16 ${permutation.join(' ')} i8x16.swizzle`,
        permutation.map(x => x < 16 ? x : 0)],
      ['relaxed-swizzle', `${first} v128.const i8x16 ${indices.join(' ')} i8x16.relaxed_swizzle`, indices],
    ]) {
      const binary = assemble(`(module (func (export "permute") (param i32) (result v128) ${body}))`)
      const source = recover(binary, 'permute')
      assert.ok(source.includes(`(i8x16/${op} `), source)
      for (const candidate of [binary, compile(source)]) {
        assert.deepEqual(observe(candidate, 'permute')(0), expected, op)
      }
    }

    const vector = 'v128.const i32x4 0x08040201 -1 0 17'
    const other = 'v128.const i32x4 -1 0 17 34'
    const mask = 'v128.const i32x4 0x55555555 -1 0 0xaaaaaaaa'
    const cases = [
      ['not', vector, 'v128/~'],
      ['and', `${vector} ${other}`, 'v128/&'],
      ['andnot', `${vector} ${other}`, 'v128/and-not'],
      ['or', `${vector} ${other}`, 'v128/|'],
      ['xor', `${vector} ${other}`, 'v128/^'],
      ['bitselect', `${vector} ${other} ${mask}`, 'v128/bit-select'],
    ]
    const bitwise = assemble(`(module
      ${cases.map(([op, args]) => `(func (export "${op}") (param i32) (result v128) ${args} v128.${op})`).join('\n')}
      (func (export "any") (param i32) (result i32)
        ${vector} v128.const i32x4 0 0 0 0 local.get 0 select v128.any_true))`)
    for (const [name, , symbol] of cases) {
      const source = recover(bitwise, name)
      assert.ok(source.includes(`(${symbol} `), source)
      assert.deepEqual(observe(compile(source), name)(0), observe(bitwise, name)(0), name)
    }
    for (const binary of [bitwise, compile(recover(bitwise, 'any'))]) {
      const {any} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      assert.deepEqual([any(0), any(1)], [0, 1])
    }
  }
  for (const [instructions, result, diagnostic] of [
    ['i32.const 0 i8x16.abs', 'v128', 'invalid'],
    ['v128.const i32x4 0 0 0 0 i16x8.add_sat_u', 'v128', 'missing operand'],
    ['v128.const i32x4 0 0 0 0 i32.const 0 i32x4.mul', 'v128', 'invalid'],
    ['v128.const i32x4 0 0 0 0 i64.const 0 i64x2.shl', 'v128', 'invalid'],
    ['i32.const 0 i32.const 0 i16x8.shr_u', 'v128', 'invalid'],
    ['i8x16.bitmask', 'i32', 'missing operand'],
    ['v128.const i32x4 0 0 0 0 i32x4.all_true', 'v128', 'invalid'],
    ['v128.const i32x4 0 0 0 0 v128.const i32x4 0 0 0 0 f32x4.relaxed_madd', 'v128', 'missing operand'],
    ['v128.const i32x4 0 0 0 0 i32.const 0 i32x4.lt_u', 'v128', 'invalid'],
    ['v128.const i32x4 0 0 0 0 f64x2.eq', 'v128', 'missing operand'],
    ['i32.const 0 i8x16.extract_lane_s 0', 'i32', 'invalid'],
    ['i64x2.extract_lane 1', 'i64', 'missing operand'],
    ['v128.const i32x4 0 0 0 0 f32x4.replace_lane 1', 'v128', 'missing operand'],
    ['v128.const i32x4 0 0 0 0 i32.const 0 f32x4.replace_lane 1', 'v128', 'invalid'],
    ['i32.const 0 i32.const 0 i16x8.replace_lane 1', 'v128', 'invalid'],
    ['i32.const 1 v128.any_true', 'i32', 'invalid'],
    ['v128.const i32x4 0 0 0 0 v128.and', 'v128', 'missing operand'],
    ['v128.const i32x4 0 0 0 0 v128.const i32x4 0 0 0 0 i32.const 1 v128.bitselect', 'v128', 'invalid'],
    ['v128.const i32x4 0 0 0 0 i32.const 1 i32.add', 'i32', 'invalid'],
    ['i32.const 0', 'v128', 'invalid'],
    ['v128.const i32x4 0 0 0 0', 'i32', 'invalid'],
  ]) {
    const bytes = assemble(`(module (func (export "bad") (result ${result}) ${instructions}))`)
    assert.equal(recover(bytes, 'bad'), diagnostic, instructions)
  }
}
