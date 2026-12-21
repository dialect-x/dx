import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const textLimit = 128

// The trusted wrapper reads the guest array once and exposes only bounded unsigned units.
// Padding gives Wasmtime a fixed result signature even for an empty value.
function evaluatorModule(kind) {
  if (kind === 'text') {
    const reads = Array.from({length: textLimit}, (_, i) => '(call $unit (local.get $s) (i32.const ' + i + '))')
    return `(module
      (type $text (array (mut i16)))
      (import "expr" "value" (func $value (result (ref $text))))
      (func $unit (param $s (ref $text)) (param $i i32) (result i32)
        (if (result i32) (i32.lt_u (local.get $i) (array.len (local.get $s)))
          (then (array.get_u $text (local.get $s) (local.get $i)))
          (else (i32.const 0))))
      (func (export "value") (result i32${' i32'.repeat(textLimit)}) (local $s (ref $text))
        (array.len (local.tee $s (call $value)))
        ${reads.join('\n')}))`
  }
  // A dX boolean callback carries an i64 parameter marker beside the i32 result.
  const types = kind === 'bool'
    ? '(rec (type $t (func (result i32))) (type (func (param i64))))'
    : '(type $t (func (result ' + kind + ')))'
  return '(module ' + types + ' (import "expr" "value" (func $value (type $t))) (export "value" (func $value)))'
}

// Wasmtime reopens /dev/stdin, which cannot reopen a Node child process socket on Linux.
// The link checks the function type before --invoke can erase its width in decimal output.
function invoke(kind, bytes) {
  const work = mkdtempSync(join(tmpdir(), 'dx-compile-'))
  try {
    writeFileSync(join(work, 'expression.wasm'), bytes, {flag: 'wx'})
    writeFileSync(join(work, 'evaluate.wat'), evaluatorModule(kind), {flag: 'wx'})
    return spawnSync('wasmtime', [
      'run', '-S', 'cli=n', '-C', 'cache=n,parallel-compilation=n', '-D', 'max-backtrace=2',
      '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y,threads=n,shared-memory=n',
      '-W', 'nan-canonicalization=y,relaxed-simd-deterministic=y,fuel=16000000,max-wasm-stack=262144',
      // The memory limit applies to the GC heap and linear memory separately.
      '-W', 'max-memory-size=8388608,max-memories=1,max-table-elements=16384,max-tables=1,max-instances=2,trap-on-grow-failure=y',
      '--preload', 'expr=expression.wasm', '--invoke', 'value', 'evaluate.wat',
    ], {
      cwd: work, env: {PATH: process.env.PATH}, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8',
      timeout: 3000, killSignal: 'SIGKILL', maxBuffer: 4096,
    })
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

/**
 * Evaluates one import-free compile-time expression in a fresh Wasmtime process.
 * Returns {value} with a decimal integer, a boolean bit or a bracketed list of UTF-16 code units.
 * Returns {error} on failure.
 * @param {'i32'|'i64'|'bool'|'text'} kind
 * @param {Uint8Array} bytes
 */
export function evaluateScalar(kind, bytes) {
  if (kind !== 'i32' && kind !== 'i64' && kind !== 'bool' && kind !== 'text') return {error: 'unsupported compile-time result type'}
  if (!(bytes instanceof Uint8Array) || bytes.length > 1048576) return {error: 'expected at most 1 MiB of compile-time Wasm'}
  const module = Buffer.from(bytes)
  if (!module.subarray(0, 8).equals(Buffer.from('\0asm\x01\0\0\0'))) return {error: 'expected compile-time Wasm'}
  let run
  try {
    run = invoke(kind, module)
  } catch {
    return {error: 'cannot prepare compile-time evaluator'}
  }
  if (run.error?.code === 'ETIMEDOUT') return {error: 'compile-time evaluation timed out'}
  if (run.error?.code === 'ENOBUFS') return {error: 'compile-time output limit exceeded'}
  if (run.error) return {error: 'cannot start compile-time evaluator'}
  if (run.status !== 0) {
    // Guest names can appear in other parts of the diagnostic.
    const cause = run.stderr.trimEnd().split('\n').at(-1).replace(/^\s*(?:\d+: )?/, '')
    if (cause === 'wasm trap: all fuel consumed by WebAssembly') return {error: 'compile-time fuel exhausted'}
    if (/^(GC heap out of memory:|forcing trap when growing|resource limit exceeded:)/.test(cause)) {
      return {error: 'compile-time memory limit exceeded'}
    }
    if (cause.startsWith('wasm trap:') || cause === 'thrown Wasm exception') {
      return {error: 'compile-time expression trapped'}
    }
    return {error: 'expected an import-free compile-time module with a matching value export'}
  }
  if (kind === 'text') {
    const fields = run.stdout.split('\n')
    if (fields.length !== textLimit + 2 || fields.pop() !== '' ||
        !fields.every(field => /^(?:0|[1-9][0-9]*)$/.test(field))) return {error: 'invalid compile-time result'}
    const count = Number(fields.shift())
    if (count > textLimit) return {error: 'expected at most ' + textLimit + ' compile-time UTF-16 code units'}
    if (fields.some((unit, i) => Number(unit) > 65535 || (i >= count && unit !== '0'))) {
      return {error: 'invalid compile-time result'}
    }
    return {value: '[' + fields.slice(0, count).join(',') + ']'}
  }
  const value = /^(0|-?[1-9][0-9]{0,18})\n$/.exec(run.stdout)?.[1]
  if (!value || (kind === 'bool' ? value !== '0' && value !== '1'
    : BigInt.asIntN(kind === 'i32' ? 32 : 64, BigInt(value)).toString() !== value)) {
    return {error: 'invalid compile-time result'}
  }
  return {value}
}
