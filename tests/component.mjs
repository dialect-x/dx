import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'dx component '))
const wit = 'wit/motion/0.1.0'
const world = 'dx:motion/simulation@0.1.0'
const core = join(dir, 'motion.wasm')
const component = join(dir, 'simulation.wasm')
const embed = (path, name = world) => ['component', 'embed', '--world', name, wit, path]
const encode = ['component', 'new', '-']

function reject(args, pattern, input) {
  const result = spawnSync('wasm-tools', args, {input})
  if (result.error) throw result.error
  assert.equal(result.status, 1)
  assert.equal(result.stdout.length, 0)
  assert.match(result.stderr.toString(), pattern)
}

// Step one unit at a time to check the closed form independently on small inputs.
function walk(start, velocity, ticks, limit) {
  let direction = Math.sign(velocity)
  let position = start
  for (let i = 0; i < Math.abs(velocity) * ticks; i++) {
    if (position === 0) direction = 1
    if (position === limit) direction = -1
    position += direction
  }
  return position
}

try {
  execFileSync('./dx', ['build', '--module', 'app/motion/motion.dx', '-o', core])
  const module = new WebAssembly.Module(readFileSync(core))
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const {position} = new WebAssembly.Instance(module).exports
  for (let limit = 1; limit <= 8; limit++) {
    for (let start = 0; start <= limit; start++) {
      for (let velocity = -12; velocity <= 12; velocity++) {
        for (let ticks = 0; ticks <= 10; ticks++) {
          assert.equal(position(start, velocity, ticks, limit), walk(start, velocity, ticks, limit))
        }
      }
    }
  }

  const input = execFileSync('wasm-tools', embed(core))
  execFileSync('wasm-tools', [...encode, '-o', component], {input})
  execFileSync('wasm-tools', ['validate', component])
  const min = -2147483648
  const max = 2147483647
  for (const [expected, ...args] of [
    [8, 3, -5, 3, 10],
    [10, 4, 3, 2, 10],
    [0, 0, -7, 6, 7],
    [4, 4, min, 0, 7],
    [max, max, min, max, max],
    [max, 0, max, max, max],
    [-1, -1, 1, 2, 5],
    [-1, 6, 1, 2, 5],
    [-1, 1, 1, -1, 5],
    [-1, 0, 0, 0, 0],
  ]) {
    const call = 'position(' + args.join(', ') + ')'
    assert.equal(position(...args), expected, call)
    const output = execFileSync('wasmtime', ['run', '--invoke', call, component], {encoding: 'utf8'})
    assert.equal(output.trim(), String(expected), call)
  }

  reject(embed(core, 'dx:motion/simulation@0.2.0'), /dx:motion@0\.2\.0/)
  reject(embed(core, 'dx:motion/unknown@0.1.0'), /unknown.*dx:motion@0\.1\.0/)
  const bad = join(dir, 'bad.dx')
  const wrong = join(dir, 'wrong.wasm')
  writeFileSync(bad, '(fn position [(x i32/T)] i32/T x)', {flag: 'wx'})
  execFileSync('./dx', ['build', '--module', bad, '-o', wrong])
  reject(encode, /type mismatch.*position/, execFileSync('wasm-tools', embed(wrong)))
} finally {
  rmSync(dir, {recursive: true, force: true})
}
