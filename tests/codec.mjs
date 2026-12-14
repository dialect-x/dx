import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

function check(name, args, output, error = '') {
  const result = spawnSync('./dx', ['run', 'examples/' + name + '.dx', ...args], {encoding: 'utf8', timeout: 30000})
  assert.equal(result.status, error ? 1 : 0, result.stderr)
  assert.equal(result.stdout, output)
  assert.equal(result.stderr, error)
}

const ascii = Array.from({length: 128}, (_, i) => '%' + i.toString(16).padStart(2, '0')).join('')
for (const fields of ['k=a+b&&k=%2b&missing&=yes&~*=x=y', '🍋=café&切=%23%26%3f', 'bytes=' + ascii]) {
  check('query', [fields], new URLSearchParams(fields).toString() + '\n')
}
check('query', ['a=1&b=%ff'], '', 'invalid UTF-8 at offset 6\n')

const id = '014B070A-148F-47B4-aE24-274dbf0224D0'
check('uuid', [id], id.toLowerCase() + '\n')
check('uuid', ['--compact', id], id.toLowerCase().replaceAll('-', '') + '\n')
check('uuid', [id.replace('-', '_')], '', 'expected a hyphen at offset 8\n')
