import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import {join, resolve} from 'node:path'

const root = resolve(process.argv[2] || '.')
function run(args, status = 0) {
  const result = spawnSync(join(root, 'dx'), args, {
    encoding: 'utf8', env: {...process.env, DX_COMPILER: '/missing/compiler.wasm'},
  })
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return status ? result.stderr : result.stdout
}
assert.match(run(['upgrade'], 2), /managed installation/)
const overview = run(['help'])
assert.equal(run(['--help']), overview)
assert.equal(run(['-h']), overview)
for (const [, command] of overview.matchAll(/^  (\w+) +/gm)) {
  assert.ok(run(['help', command]).includes('dx ' + command + ' '), command)
}
assert.match(run(['help', 'run']), /dx run .*--target/)
assert.match(run(['help', 'run']), /dx run .*--allow-run/)
const modules = readdirSync(join(root, 'std')).filter(name => name.endsWith('.dx') && !name.endsWith('.test.dx'))
assert.deepEqual(run(['help', 'std']).trim().split('\n').slice(2), modules.sort().map(name => 'std/' + name.slice(0, -3)))
const array = run(['help', 'std/array'])
assert.match(array, /\(fn \(map A B\)/)
assert.doesNotMatch(array, /copy-range|fn\/private|\(array\/get /)
const detail = run(['help', 'std/array/maybe-get'])
assert.match(detail, /@param index/)
assert.equal(detail, run(['help', 'std', 'array', 'maybe-get']))
assert.equal(detail, run(['help', 'std/array', 'maybe-get']))
assert.match(run(['help', '--search', 'MAYBE-GET']), /std\/array\/maybe-get/)
assert.match(run(['help', 'std/result/T']), /\(Ok Item\)/)
assert.match(run(['help', 'std/argument/Spec']), /^\(struct\/opaque Spec\)\n/)
for (const topic of ['constructor', 'std/../dx', 'std/array/copy-range']) run(['help', topic], 2)
