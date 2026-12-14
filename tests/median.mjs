import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'dx-median-'))
const wasm = join(dir, 'median.wasm')

function check(width, input, output, error = '') {
  const result = spawnSync('wasmtime', [wasm, String(width)], {input, encoding: 'utf8', timeout: 15000})
  assert.equal(result.status, error ? 1 : 0, result.stderr)
  assert.equal(result.stderr, error)
  assert.equal(result.stdout, output)
}

try {
  execFileSync('./dx', ['build', 'examples/median.dx', '-o', wasm])
  const values = Array.from({length: 768}, (_, i) => BigInt((i * i + 7 * i) % 97 - 48))
  values.splice(3, 0, -(1n << 63n), (1n << 63n) - 1n)
  for (const width of [1, 2, 3, 32, 127, values.length, values.length + 1]) {
    let output = ''
    for (let end = width; end <= values.length; end++) {
      const window = values.slice(end - width, end).sort((a, b) => Number(a - b))
      output += window[(width - 1) >> 1] + '\n'
    }
    check(width, values.join('\r\n'), output)
  }
  check(2, '7\n1\ninvalid\n', '1\n', 'invalid integer on line 3\n')
  check(1, '', '')
} finally {
  rmSync(dir, {recursive: true, force: true})
}
