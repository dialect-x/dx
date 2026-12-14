import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const [flag, compiler] = process.argv.slice(2)
if (flag !== '--compiler' || !compiler) throw new Error('Expected --compiler FILE.wasm')
const launcher = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx derived traits '))

function invoke(mode, file, status) {
  const result = spawnSync(launcher, [mode, '--compiler', compiler, file], {cwd, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  return result
}

try {
  const defaults = fileURLToPath(new URL('./fixtures/default.dx', import.meta.url))
  assert.match(invoke('test', defaults, 0).stdout, /6 passed, 0 failed/)
  let next = 0
  const selected = '(struct (Selected A) [(item A) (seen (set/T A))] :derive [d/T]) (fn bad [] (Selected Key) (d/value))'
  const traits = '(import std/set) (import std/equal) (import std/hash)'
  for (const [declaration, error] of [
    [traits + ' (struct Key [] :derive [equal/Eq d/T]) ' + selected,
      /'d\/value' requires Key to implement hash\/Hash\n  required by d\/T for \(Selected Key\)/],
    [traits + ' (struct Key [] :derive [equal/Eq hash/Hash]) ' + selected,
      /'d\/value' requires Key to implement d\/T\n  required by d\/T for \(Selected Key\)/],
    ['(import std/map) (struct Key []) (struct (Index K V) [(entries (map/T K V))] :derive [d/T]) ' +
      '(struct (Catalog V K) [(index (Index K V))] :derive [d/T]) (struct Bad [(data (Catalog i32/T Key))] :derive [d/T])',
      /field data requires Key to implement hash\/Hash\n  required by d\/T for \(Catalog i32\/T Key\)/],
    ['(enum Mode (Open) :derive [d/T])', /cannot derive 'd\/T' on an enum/],
    ['(struct Bad [(callback (-> i32/T i32/T))] :derive [d/T])', /field callback requires .* to implement d\/T/],
    ['(struct Link [(next Link)] :derive [d/T])', /recursive default construction/],
    ['(struct X [(y Y)] :derive [d/T]) (struct Y [(x X)] :derive [d/T])', /recursive default construction/],
    ['(struct (Box A) [(item A)] :derive [d/T]) (struct Loop [(box (Box Loop))] :derive [d/T])',
      /recursive default construction/],
  ]) {
    const file = join(cwd, 'invalid-' + next++ + '.dx')
    writeFileSync(file, '(import std/default :as d) ' + declaration, {flag: 'wx'})
    assert.match(invoke('check', file, 1).stderr, error)
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
