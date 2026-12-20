import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

// Wasmtime reopens /dev/stdin, which cannot reopen a Node child process socket on Linux.
// The link checks the exact function type before --invoke can erase its width in decimal output.
function invoke(kind, bytes) {
  // A dX boolean callback carries an i64 parameter marker beside the i32 result.
  const types = kind === 'bool'
    ? '(rec (type $t (func (result i32))) (type (func (param i64))))'
    : '(type $t (func (result ' + kind + ')))'
  const work = mkdtempSync(join(tmpdir(), 'dx-compile-'))
  try {
    writeFileSync(join(work, 'expression.wasm'), bytes, {flag: 'wx'})
    writeFileSync(join(work, 'scalar.wat'),
      '(module ' + types + ' (import "expr" "value" (func $value (type $t))) (export "value" (func $value)))',
      {flag: 'wx'})
    return spawnSync('wasmtime', [
      'run', '-S', 'cli=n', '-C', 'cache=n,parallel-compilation=n', '-D', 'max-backtrace=2',
      '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y,threads=n,shared-memory=n',
      '-W', 'nan-canonicalization=y,relaxed-simd-deterministic=y,fuel=16000000,max-wasm-stack=262144',
      // The memory limit applies to the GC heap and linear memory separately.
      '-W', 'max-memory-size=8388608,max-memories=1,max-table-elements=16384,max-tables=1,max-instances=2,trap-on-grow-failure=y',
      '--preload', 'expr=expression.wasm', '--invoke', 'value', 'scalar.wat',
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
 * Returns {value} with signed decimal digits or a single boolean bit, or {error} on failure.
 * @param {'i32'|'i64'|'bool'} kind
 * @param {Uint8Array} bytes
 */
export function evaluateScalar(kind, bytes) {
  if (kind !== 'i32' && kind !== 'i64' && kind !== 'bool') return {error: 'unsupported compile-time result type'}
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
  const value = /^(0|-?[1-9][0-9]{0,18})\n$/.exec(run.stdout)?.[1]
  if (!value || (kind === 'bool' ? value !== '0' && value !== '1'
    : BigInt.asIntN(kind === 'i32' ? 32 : 64, BigInt(value)).toString() !== value)) {
    return {error: 'invalid compile-time result'}
  }
  return {value}
}
