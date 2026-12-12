import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

// The seven encodings repeat for loads, stores and every update family.
const fields = [[32, 32], [64, 64], [32, 8], [32, 16], [64, 8], [64, 16], [64, 32]]
const operations = ['load', 'store', 'add', 'sub', 'and', 'or', 'xor', 'xchg', 'cmpxchg']

export function checkAtomicEncodings(instructions) {
  for (const code of [0, 1, 2, ...Array.from({length: 63}, (_, i) => i + 16)]) {
    const field = code < 3 ? Number(code === 2) : (code - 16) % 7
    const kind = code < 3 ? (code === 0 ? 9 : 10) : Math.floor((code - 16) / 7)
    const align = Math.log2(fields[field][1] / 8)
    const body = [0, 254, code | 128, 0, 64 + align, 129, 1, 131, 128, 128, 128, 16]
    for (let n = 2; n <= body.length; n++) instructions(body.slice(0, n), [], [2, n + 1])
    instructions([...body, 11], [[kind, field], [254, 129], [align, 3], [254, 1], [11, 0]])
  }
  instructions([0, 254, 3, 0, 11], [[254, 3], [11, 0]])
  instructions([0, 254, 131, 0, 0, 11], [[254, 3], [11, 0]])
  instructions([0, 254, 3], [], [2, 4])
  for (const flags of [1, 128, 255]) instructions([0, 254, 3, flags, 11], [], [16, 4])
  for (const code of [4, 15, 79, 127]) instructions([0, 254, code, 11], [], [5, 2])
  instructions([0, 254, 16, 128, 1, 0, 11], [], [11, 4])
  instructions([0, 254, 128, 128, 128, 128, 16], [], [3, 7])
}

function mnemonic(op, bits, width) {
  const packed = bits !== width
  const size = packed ? String(width) : ''
  const suffix = packed && op !== 'store' ? '_u' : ''
  const operation = op === 'load' || op === 'store' ? op + size : 'rmw' + size + '.' + op
  return `i${bits}.atomic.${operation}${suffix}`
}

function atomicInstructions(binary) {
  const wat = execFileSync('wasm-tools', ['print'], {input: binary, encoding: 'utf8'})
  return wat.match(/\b(?:(?:i32|i64|memory)\.)?atomic\.[\w.]+/g).sort()
}

export function checkAtomicRecovery(compile, {assemble, recoverAll, recover}) {
  for (const address of ['i32', 'i64']) {
    const functions = []
    for (const [bits, width] of fields) {
      for (const op of operations) {
        const name = `${op}_${bits}_${width}`
        const operands = op === 'load' ? [] : op === 'cmpxchg' ? [1, 2] : [1]
        const params = operands.map(() => 'i' + bits).join(' ')
        const result = op === 'store' ? '' : `(result i${bits})`
        functions.push(`(func (export "${name}") (param ${address} ${params}) ${result}
          local.get 0 ${operands.map(i => 'local.get ' + i).join(' ')}
          ${mnemonic(op, bits, width)} $heap offset=8)`)
      }
    }
    const limits = address === 'i32' ? '1 1 shared' : 'i64 1 1 shared'
    const binary = assemble(`(module
      (import "env" "other" (memory 1))
      (import "env" "heap" (memory $heap ${limits}))
      ${functions.join('\n')}
      (func (export "before") (result i32)
        ${address}.const 0 i32.atomic.load $heap offset=8
        atomic.fence
        ${address}.const 0 i32.const 42 i32.atomic.store $heap offset=8)
      (func (export "notify") (result i32)
        ${address}.const 0 i32.const 1 memory.atomic.notify $heap offset=8)
      (func (export "wait32") (param i32) (result i32)
        ${address}.const 0 local.get 0 i64.const 0 memory.atomic.wait32 $heap offset=8)
      (func (export "wait64") (param i64) (result i32)
        ${address}.const 0 local.get 0 i64.const 0 memory.atomic.wait64 $heap offset=8))`)
    const source = recoverAll(binary)
    assert.match(source, /\(atomic\/fence\)/)
    const rebuilt = compile(source)
    // A single-thread execution alone would also accept non-atomic accesses.
    assert.deepEqual(atomicInstructions(rebuilt), atomicInstructions(binary))
    const ptr = n => address === 'i64' ? BigInt(n) : n
    function host(bytes) {
      const heap = new WebAssembly.Memory({initial: ptr(1), maximum: ptr(1), shared: true, address})
      const other = new WebAssembly.Memory({initial: 1})
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {other, heap}}).exports
      return {api, data: new Uint8Array(heap.buffer), other: new Uint8Array(other.buffer)}
    }
    const providers = [host(binary), host(rebuilt)]
    for (const {api, data, other} of providers) {
      data[8] = 37
      assert.equal(api.before(), 37)
      assert.equal(data[8], 42)
      assert.equal(api.notify(), 0)
      // A zero timeout keeps both the mismatch and timeout checks nonblocking.
      assert.equal(api.wait32(0), 1)
      assert.equal(api.wait32(42), 2)
      assert.equal(api.wait64(0n), 1)
      assert.equal(api.wait64(42n), 2)
      assert.ok(other.every(x => x === 0))
    }
    for (const [bits, width] of fields) {
      const scalar = n => bits === 64 ? BigInt(n) : n
      const old = bits === 64 ? BigInt.asIntN(64, (1n << BigInt(width)) - 1n) : (2 ** width - 1) | 0
      for (const op of operations) {
        const name = `${op}_${bits}_${width}`
        const args = op === 'load' ? [[]] : op === 'cmpxchg' ? [[old, scalar(7)], [scalar(3), scalar(9)]] : [[scalar(0x13579b)]]
        for (const values of args) for (const initial of [255, 0x35]) {
          const outputs = providers.map(({api, data}) => {
            data.fill(0x55, 0, 24)
            data.fill(initial, 8, 8 + width / 8)
            const result = api[name](ptr(0), ...values)
            if (op !== 'store' && initial === 255) assert.equal(result, old, name)
            return [result, data.slice(0, 24)]
          })
          assert.deepEqual(outputs[1], outputs[0], name)
        }
        for (const {api, data} of providers) {
          for (const bad of width === 8 ? [65528] : [1, 65528]) {
            const snapshot = data.slice(0, 24)
            assert.throws(() => api[name](ptr(bad), ...args[0]), WebAssembly.RuntimeError, name)
            assert.deepEqual(data.slice(0, 24), snapshot)
          }
        }
      }
    }
  }
  for (const offset of ['4294967296', '18446744073709551615']) {
    const original = assemble(`(module (memory (export "heap") i64 1 1 shared)
      (func (export "update") (result i32)
        i64.const 1 i32.const 7 i32.atomic.rmw8.add_u offset=${offset}))`)
    for (const binary of [original, compile(recoverAll(original))]) {
      const {heap, update} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      assert.throws(update, WebAssembly.RuntimeError)
      assert.ok(new Uint8Array(heap.buffer).every(byte => byte === 0))
    }
  }
  for (const [body, problem] of [
    ['i32.const 0 i32.atomic.load align=2', 'unsupported memory'],
    ['i32.const 0 i32.atomic.load8_u align=2', 'unsupported memory'],
    ['i64.const 0 i32.atomic.load', 'invalid'],
    ['i32.const 0 i32.atomic.rmw.add', 'missing operand'],
    ['i32.const 0 i32.const 1 i64.const 0 i32.atomic.rmw.cmpxchg', 'invalid'],
    ['i32.const 0 i32.const 0 i32.const 0 memory.atomic.wait32', 'invalid'],
  ]) {
    const binary = assemble(`(module (memory 1 1 shared) (func (export "bad") (result i32) ${body}))`)
    assert.equal(recover(binary, 'bad'), problem, body)
  }
}
