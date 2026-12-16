import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {builtins} from '../tools/builtin-help.mjs'
import {mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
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
assert.doesNotMatch(array.split('Built-in operations')[0], /copy-range|fn\/private|\(array\/get /)
const detail = run(['help', 'std/array/maybe-get'])
assert.match(detail, /@param index/)
assert.equal(detail, run(['help', 'std', 'array', 'maybe-get']))
assert.equal(detail, run(['help', 'std/array', 'maybe-get']))
assert.match(run(['help', '--search', 'MAYBE-GET']), /std\/array\/maybe-get/)
assert.match(run(['help', 'std/result/T']), /\(Ok Item\)/)
assert.match(run(['help', 'std/argument/Spec']), /^\(struct\/opaque Spec\)\n/)
for (const topic of ['constructor', 'std/../dx', 'std/array/copy-range']) run(['help', topic], 2)
assert.match(array, /Built-in operations .*no import required/)
assert.match(run(['help', 'std/array/get']), /array\/maybe-get/)
assert.match(run(['help', 'std/i64/*']), /\(i64\/\* left right\)  \(-> i64\/T i64\/T i64\/T\)/)
assert.match(run(['help', 'std/f64//']), /Divides left by right/)
assert.match(run(['help', '--search', 'bitwise XOR']), /std\/i32\/\^/)

// The release test supplies the bundle root and its compiler.
// The checkout help checks also run before a seed is installed.
if (process.argv[2]) checkExamples()

function checkExamples() {
  const samples = []
  for (const name of modules) {
    for (const {parameters, call, result} of builtins(name.slice(0, -3))) {
      const id = 'sample-' + samples.length
      const args = Object.entries(parameters).map(([arg, type]) => '(' + arg + ' ' + type + ')')
      const fn = name === 'array.dx' ? '(' + id + ' A)' : id
      samples.push('(fn ' + fn + ' [' + args.join(' ') + '] ' + result + ' ' + call + ')')
    }
  }
  const work = mkdtempSync(join(tmpdir(), 'dx-help-'))
  try {
    const path = join(work, 'example.dx')
    writeFileSync(path, samples.join('\n'), {flag: 'wx'})
    execFileSync(join(root, 'dx'), ['check', path], {
      env: {...process.env, DX_COMPILER: '', DX_MOONBIT: '', DX_CACHE_DIR: work},
    })
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
