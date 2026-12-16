import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

/** Checks nested branch predictions against the actual conditional opcodes. */
export function checkBranchHints(compile, standalone = false) {
  const plain = '(fn choose [(b bool/T)] i32/T (if (if b false true) 1 2))'
  const hinted = '(fn choose [(b bool/T)] i32/T (if/likely (if/unlikely b false true) 1 2))'
  const base = new WebAssembly.Module(compile(plain))
  const bytes = compile(hinted)
  const mod = new WebAssembly.Module(bytes)
  const section = 'metadata.code.branch_hint'
  assert.equal(WebAssembly.Module.customSections(base, section).length, 0)
  const exits = new WebAssembly.Module(compile(`
(fn early [] i32/T (if/likely (return 7) 1 2))
(fn late [] i32/T (if/unlikely (return 8) 3 4))`))
  assert.equal(WebAssembly.Module.customSections(exits, section).length, 0)
  const {early, late} = new WebAssembly.Instance(exits).exports
  assert.equal(early(), 7)
  assert.equal(late(), 8)
  const annotations = WebAssembly.Module.customSections(mod, section)
  assert.equal(annotations.length, 1)
  // The standalone compiler normalizes its exported bool parameter before the first condition.
  const first = standalone ? 9 : 3
  assert.deepEqual([...new Uint8Array(annotations[0])], [1, 0, 2, first, 1, 0, first + 8, 1, 1])
  const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
  assert.deepEqual([...wat.matchAll(/@metadata\.code\.branch_hint "(.*?)"\)\s+if\b/g)].map(m => m[1]), ['\\00', '\\01'])
  for (const module of [base, mod]) {
    const {choose} = new WebAssembly.Instance(module).exports
    assert.equal(choose(0), 1)
    assert.equal(choose(1), 2)
  }
}
