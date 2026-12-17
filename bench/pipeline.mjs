// Compare fresh pipeline checks with nested calls and execute the boundary cases.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCompiler} from '../tools/in-memory.mjs'

const [command, ...adapters] = process.argv.slice(2)
if (!adapters.length) throw new Error('Usage: node bench/pipeline.mjs COMMAND.wasm ADAPTER.wasm [BASELINE.wasm]')
const hosts = adapters.map(path => createCompiler(new WebAssembly.Module(readFileSync(path))))
const entry = 'pipeline.dx'
const kinds = ['named', 'generic', 'local', 'mixed', 'callback', 'pairs', 'lifted']

function fixture(kind, count, nested = false, initial = '42', stage = ' f') {
  if (kind === 'pairs' || kind === 'lifted') {
    const names = Array.from({length: count}, (_, i) => i % 4 < 2 ? 'f' : 'g')
    const expr = nested ? names.reduce((value, name) => `(${name} ${value})`, initial)
      : `(|> ${initial}${names.map(name => stage.replace('f', name)).join('')})`
    if (kind === 'lifted') return `(fn run [] i32/T
  (let/* [
    (n 1)
    (f (lambda [(x i32/T)] (+ x n)))
    (g (lambda [(x i32/T)] (- x n)))]
    ${expr}))`
    return `(fn f [(x i32/T)] i32/T (+ x 1))
(fn g [(x i32/T)] i32/T (- x 1))
(fn repeat [(f (-> i32/T i32/T)) (g (-> i32/T i32/T))] i32/T ${expr})
(fn run [] i32/T (repeat f g))`
  }
  if (kind === 'mixed' || kind === 'callback') {
    const stages = Array.from({length: count}, (_, i) => i % 2 ? 'g' : 'f')
    const expression = nested
      ? stages.reduce((value, name) => `(${name} ${value})`, initial)
      : `(|> ${initial}${stages.map(name => stage.replace('f', name)).join('')})`
    const output = count % 2 ? 'bool/T' : 'i32/T'
    const declarations = [
      '(fn f [(n i32/T)] bool/T (= n 42))',
      '(fn g [(b bool/T)] i32/T (if b 43 42))',
    ]
    if (kind === 'callback') declarations.push(`(fn repeat [(g (-> bool/T i32/T))] ${output} ${expression})`)
    declarations.push(`(fn run [] ${output} ${kind === 'callback' ? '(repeat g)' : expression})`)
    return declarations.join('\n')
  }
  const input = nested ? '(f '.repeat(count) + initial + ')'.repeat(count) : '(|> ' + initial + stage.repeat(count) + ')'
  const fn = '(fn f [(n i32/T)] i32/T (+ n 1))'
  if (kind === 'local') return [
    fn,
    '(fn repeat [(f (-> i32/T i32/T))] i32/T ' + input + ')',
    '(fn run [] i32/T (repeat f))',
  ].join('\n')
  return [kind === 'generic' ? '(fn (f A) [(n A)] A n)' : fn, '(fn run [] i32/T ' + input + ')'].join('\n')
}

function measure(kind, count, nested) {
  const sources = {[entry]: fixture(kind, count, nested)}
  const times = hosts.map(() => [])
  for (let round = 0; round < 24; round++) {
    for (let j = 0; j < hosts.length; j++) {
      const i = (round + j) % hosts.length
      const start = performance.now()
      const reply = hosts[i].snapshot(sources).check(entry)
      const elapsed = performance.now() - start
      assert.deepEqual(reply, {ok: true})
      if (round >= 9) times[i].push(elapsed)
    }
  }
  console.log(JSON.stringify({kind, count, nested, median_ms: times.map(samples => samples.toSorted((a, b) => a - b)[7])}))
}

// Compare diagnostics, navigation and emitted bytes outside the timed region.
function compare(kind) {
  for (const count of [2, 3, 128]) for (const initial of ['42', 'true', '(return 41)', '(f 41)']) {
    for (const stage of [' f', ' (f)']) {
      const source = fixture(kind, count, false, initial, stage)
      const results = hosts.map(host => {
        const snapshot = host.snapshot({[entry]: source})
        return [snapshot.check(entry), snapshot.selectDetails(entry, '(atom f)'),
          snapshot.selectDetails(entry, '(atom g)'), snapshot.compile(entry)]
      })
      for (const result of results.slice(1)) assert.deepEqual(result, results[0])
    }
  }
}

const dir = mkdtempSync(join(tmpdir(), 'dx-pipeline-'))
try {
  for (const kind of kinds) {
    for (const count of [32, 128]) {
      measure(kind, count, false)
      measure(kind, count, true)
    }
    for (const count of [128, 129, 1024]) {
      const source = fixture(kind, count)
      const file = join(dir, kind + '-' + count + '.dx')
      const output = file + '.wasm'
      writeFileSync(file, source, {flag: 'wx'})
      assert.deepEqual(hosts[0].check({[entry]: source}, entry), {ok: true})
      execFileSync('./dx', ['build', '--compiler', command, '--module', file, '-o', output],
        {env: {...process.env, DX_CACHE_DIR: join(dir, 'cache')}})
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output)))
      const expected = kind === 'mixed' || kind === 'callback'
        ? (count % 2 ? Number(count % 4 === 1) : 42 + (count / 2) % 2)
        : kind === 'pairs' || kind === 'lifted' ? 42 + Math.min(count % 4, 4 - count % 4)
          : kind === 'generic' ? 42 : 42 + count
      assert.equal(instance.exports.run(), expected)
    }
  }
  if (hosts.length > 1) for (const kind of kinds) compare(kind)
} finally {
  rmSync(dir, {recursive: true, force: true})
}
