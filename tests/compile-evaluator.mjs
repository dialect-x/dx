import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {answerScalar} from '../tools/standalone.mjs'
import {evaluateScalar} from '../tools/compile-evaluator.mjs'

function binary(fields) {
  return execFileSync('wasm-tools', ['parse'], {input: '(module ' + fields + ')'})
}

const value = (body, type = 'i32') => '(func (export "value") (result ' + type + ') ' + body + ')'
const marked = (n, marker = 'i64') => '(rec (type $t (func (result i32))) (type (func (param ' + marker + '))))' +
  '(func (export "value") (type $t) i32.const ' + n + ')'
const start = body => '(func $start ' + body + ') (start $start)'
const next = binary('(global $x (mut i32) (i32.const 40))' + start('i32.const 41 global.set $x') +
  value('global.get $x i32.const 1 i32.add global.set $x global.get $x'))

// Keep the JavaScript host's framing checks independent of compiler replay.
{
  const request = {id: '1'.repeat(64), snapshot: '2'.repeat(64), path: 'client.dx', line: 1, column: 22, kind: 'i32'}
  const line = 'DXSCALAR1 ' + JSON.stringify({request, wasm: next.toString('base64'), source: null})
  const answers = []
  const {answer} = answerScalar(line, answers)
  assert.equal(answer.value, '42')
  assert.deepEqual(answers, [answer])
  assert.throws(() => answerScalar('note: ' + line, []))
  assert.throws(() => answerScalar(line + '\n' + line, []))
  assert.throws(() => answerScalar(line, [answer]))
  assert.throws(() => answerScalar(line.replace('"kind":"i32"', '"kind":"other"'), []))
  assert.throws(() => answerScalar(line.replace('"wasm":"', '"wasm":"!'), []))
}

function fresh() {
  assert.deepEqual(evaluateScalar('i32', next), {value: '42'})
}

function reject(input, error, kind = 'i32') {
  const bytes = typeof input === 'string' ? binary(input) : input
  assert.deepEqual(evaluateScalar(kind, bytes), {error})
  fresh()
}

fresh()
fresh()
for (const [kind, values] of [
  ['bool', ['0', '1']],
  ['i32', ['-2147483648', '0', '2147483647']],
  ['i64', ['-9223372036854775808', '-9007199254740993', '0', '9007199254740993', '9223372036854775807']],
]) {
  for (const n of values) {
    const bytes = binary(kind === 'bool' ? marked(n) : value(kind + '.const ' + n, kind))
    assert.deepEqual(evaluateScalar(kind, new Uint8Array(bytes)), {value: n})
  }
}
const array = '(type $a (array (mut i64)))'
assert.deepEqual(evaluateScalar('i32', binary(array + value('i32.const 1024 array.new_default $a array.len'))), {value: '1024'})
const nan = value('f32.const 0 f32.const 0 f32.div i32.reinterpret_f32')
assert.deepEqual(evaluateScalar('i32', binary(nan)), {value: '2143289344'})

const invalid = 'expected an import-free compile-time module with a matching value export'
const constant = value('i32.const 1')
reject(constant, 'unsupported compile-time result type', 'f32')
reject(new Uint8Array(1048577), 'expected at most 1 MiB of compile-time Wasm')
reject(Buffer.from('(module ' + constant + ')'), 'expected compile-time Wasm')
reject(marked(-1), 'invalid compile-time result', 'bool')
reject(marked(2), 'invalid compile-time result', 'bool')
reject(marked(1), invalid)
reject(marked(0, 'f32'), invalid, 'bool')
reject(constant, invalid, 'bool')
reject(value('i64.const 1', 'i64'), invalid)
reject(constant, invalid, 'i64')
reject(value('f32.const 1', 'f32'), invalid)
reject(value('i32.const 1 i32.const 2', 'i32 i32'), invalid)
reject('(func (export "value") (param i32) (result i32) local.get 0)', invalid)
reject('(global (export "value") i32 (i32.const 1))', invalid)
reject('', invalid)

// Every import must fail before the module start function can execute.
for (const entry of [
  '"wasi_snapshot_preview1" "fd_close" (func (param i32) (result i32))',
  '"wasi_snapshot_preview1" "proc_exit" (func (param i32))',
  '"wasi_unstable" "random_get" (func (param i32 i32) (result i32))',
  '"env" "wasm trap: all fuel consumed by WebAssembly" (func)',
  '"env" "file" (memory 1)',
  '"env" "table" (table 1 funcref)',
  '"env" "state" (global i32)',
  '"env" "exception" (tag)',
]) reject('(import ' + entry + ')' + start('unreachable') + constant, invalid)

const trapped = 'compile-time expression trapped'
const spin = '(loop br 0) unreachable'
for (const [body, error] of [['unreachable', trapped], [spin, 'compile-time fuel exhausted']]) {
  reject(value(body), error)
  reject(start(body) + constant, error)
}
reject(value('call 0'), trapped)
reject('(tag $e)' + value('throw $e'), trapped)
const limit = 'compile-time memory limit exceeded'
reject(array + value('i32.const 1048576 array.new_default $a array.len'), limit)
reject(array + '(global (ref $a) (array.new_default $a (i32.const 1048576)))' + constant, limit)
reject('(memory 129)' + constant, limit)
reject('(memory 1)' + value('i32.const 128 memory.grow'), limit)
reject('(memory 1) (memory 1)' + constant, limit)
reject('(table 1 funcref)' + value('ref.null func i32.const 16384 table.grow'), limit)
reject('(import "env" "' + 'x'.repeat(8192) + '" (func))' + constant, 'compile-time output limit exceeded')

// The bridge must invoke value once and preserve unsigned code units in a fresh instance.
const textType = '(type $text (array (mut i16)))'
const text = body => value(body, '(ref $text)')
const filled = count => text('i32.const 65535 i32.const ' + count + ' array.new $text')
const once = binary(textType + '(global $seen (mut i32) (i32.const 0))' +
  text('global.get $seen if unreachable end i32.const 1 global.set $seen i32.const 65535 i32.const 128 array.new $text'))
for (let i = 0; i < 2; i++) {
  assert.deepEqual(evaluateScalar('text', once), {value: JSON.stringify(Array(128).fill(65535))})
}
assert.deepEqual(evaluateScalar('text', binary(textType + filled(0))), {value: '[]'})
reject(textType + filled(129), 'expected at most 128 compile-time UTF-16 code units', 'text')
reject(textType + text('unreachable'), trapped, 'text')
reject(textType + text(spin), 'compile-time fuel exhausted', 'text')
reject(textType + filled(5000000), limit, 'text')
reject(textType + value('ref.null $text', '(ref null $text)'), invalid, 'text')
reject('(type $text (array i16))' + filled(1), invalid, 'text')
reject('(type $text (array (mut i8)))' + filled(1), invalid, 'text')
reject(textType + '(import "env" "host" (func))' + filled(1), invalid, 'text')
reject(constant, invalid, 'text')
reject(textType + filled(1), invalid)
