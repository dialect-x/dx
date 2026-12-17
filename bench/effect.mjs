import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-effects-'))
const entry = join(work, 'cycle.dx')
const size = 500
const ignoredCases = {
  shallow: [1, size, true],
  short: [size, 1, true],
  shared: [size, size, false],
  half: [size, size / 2, true],
  ignored: [size, size, true],
}
const modes = process.argv.includes('--ignored') ? Object.keys(ignoredCases) : ['none', 'one', 'all', 'choices', 'ignored', 'indexed', 'fields', 'nested']

// Each alias doubles the number of paths while the set of targets stays fixed.
function choices(value, host) {
  const lines = [
    '(import/fn read "host" "read" [] i32/T)',
    '(fn one [] i32/T ' + value + ')',
    '(fn two [] i32/T 2)',
    '(fn invoke [(f (-> i32/T))] i32/T (f))',
    '(fn root [(flag bool/T)] i32/T :effects []',
    '  (let/* [',
    '    (c0 (if flag one ' + (host ? 'read' : 'two') + '))',
  ]
  for (let i = 1; i < size; i++) {
    lines.push(`    (c${i} (if flag c${i - 1} c${i - 1}))`)
  }
  lines.push('    ]', `    (invoke c${size - 1})))`)
  return lines.join('\n')
}

// Both projections reuse the preceding record, so rewalking its construction would double work.
function fields(value, host, nested) {
  const selected = size % 2 ? 'first' : 'second'
  const field = nested ? 'Box' : '(-> i32/T)'
  const callback = nested ? `(get (get h ${selected}) run)` : `(get h ${selected})`
  const inputs = (host ? ['local', 'read'] : ['read', 'local'])
    .map(name => nested ? `(new Box ${name})` : name)
  const lines = [
    '(import/fn read "host" "read" [] i32/T)',
    ...(nested ? ['(struct Box [(run (-> i32/T))])'] : []),
    `(struct Hooks [(first ${field}) (second ${field})])`,
    '(fn local [] i32/T ' + value + ')',
    `(fn invoke [(h Hooks)] i32/T (apply ${callback}))`,
    '(fn root [] i32/T :effects []',
    '  (let/* [',
    `    (h0 (new Hooks ${inputs.join(' ')}))`,
  ]
  for (let i = 1; i <= size; i++) {
    lines.push(`    (h${i} (new Hooks {second (get h${i - 1} first) first (get h${i - 1} second)}))`)
  }
  lines.push('    ]', `    (invoke h${size})))`)
  return lines.join('\n')
}

// All calls share the same proof about the final helper's callback slot.
function ignored(value, host, depth, count, distinct) {
  const steps = Array.from({length: depth}, (_, i) => `    (g${i + 1} (if flag g${i} g${i}))`)
  if (!distinct) steps.push('    (callback (lambda [] (read)))')
  const calls = Array(count).fill(`      (g${depth} ${distinct ? '(lambda [] (read))' : 'callback'})`)
  return `(import/fn read "host" "read" [] i32/T)
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    (g0 (lambda [(f (-> i32/T))] ${host ? '(f)' : value}))
${steps.join('\n')}]
    (do
${calls.join('\n')})))`
}

// Repeated calls through one binding share the same set of possible indexed lambdas.
function indexed(value, host) {
  const steps = Array.from({length: size}, (_, i) => `    (g${i + 1} (if flag g${i} g${i}))`)
  const calls = Array(size).fill(`      (g${size} slot)`)
  return `(import/fn read "host" "read" [] i32/T)
(fn local [] i32/T ${value})
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    (items (immutable-array/literal (-> i32/T) read local))
    (slot ${host ? 0 : 1})
    (g0 (lambda [(key i32/T)] (let copy key (apply (immutable-array/get items copy)))))
${steps.join('\n')}]
    (do
${calls.join('\n')})))`
}

// Change a literal on every request to force a fresh check of the same graph.
function program(mode, value, host) {
  if (Object.hasOwn(ignoredCases, mode)) return ignored(value, host, ...ignoredCases[mode])
  if (mode === 'indexed') return indexed(value, host)
  if (mode === 'choices') return choices(value, host)
  if (mode === 'fields' || mode === 'nested') return fields(value, host, mode === 'nested')
  const lines = ['(import/fn read "host" "read" [] i32/T)']
  for (let i = 0; i < size; i++) {
    const bound = mode === 'all' || (mode === 'one' && i === 0) ? ' :effects []' : ''
    const next = i + 1 === size ? (host ? '(read)' : '(f0)') : '(f' + (i + 1) + ')'
    const body = i === 0 ? '(+ ' + value + ' ' + next + ')' : next
    lines.push('(fn f' + i + ' [] i32/T' + bound + ' ' + body + ')')
  }
  return lines.join('\n')
}

writeFileSync(entry, program('one', 0, false), {flag: 'wx'})
const proc = spawn(dx, ['check', '--stdio', entry], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
async function check(mode, value, host = false) {
  writeFileSync(entry, program(mode, value, host))
  const start = performance.now()
  proc.stdin.write('check\n')
  const {value: line, done} = await replies.next()
  const elapsed = performance.now() - start
  assert.equal(done, false)
  const reply = JSON.parse(line)
  if (host && mode !== 'none') {
    assert.equal(reply.ok, false)
    if (Object.hasOwn(ignoredCases, mode) || mode === 'indexed') assert.match(reply.diagnostic, /cannot verify :effects \[\]: root -> read -> host\.read$/)
    else assert.match(reply.diagnostic, ['choices', 'fields', 'nested'].includes(mode)
      ? /cannot verify :effects \[\]: root -> invoke -> read -> host\.read$/
      : /cannot verify :effects \[\]: f0 -> f1 .* -> read -> host\.read$/)
  } else {
    assert.deepEqual(reply, {ok: true})
  }
  return elapsed
}

try {
  const samples = Object.fromEntries(modes.map(mode => [mode, []]))
  for (const mode of modes) {
    await check(mode, 1, true)
    await check(mode, 2)
  }
  for (let round = 0; round < 9; round++) {
    for (const mode of modes) samples[mode].push(await check(mode, round + 3))
    modes.push(modes.shift())
  }
  const median = Object.fromEntries(modes.map(mode =>
    [mode, samples[mode].toSorted((a, b) => a - b)[4]]))
  proc.stdin.end()
  assert.deepEqual(await closed, [0, null])
  function build(bound, name) {
    const output = join(work, name)
    writeFileSync(entry, [
      '(import std/cli)',
      '(import std/text)',
      '(fn edit [(s text/T)] text/T ' + bound + ' (text/replace s "a" "b"))',
      '(fn main [] unit/T (cli/print (edit "abc")))',
    ].join('\n'))
    execFileSync(dx, ['build', entry, '-o', output])
    return readFileSync(output)
  }
  const plain = build('', 'plain.wasm')
  assert.deepEqual(build(':effects []', 'bound.wasm'), plain)
  const workload = process.argv.includes('--ignored')
    ? {cases: Object.fromEntries(Object.entries(ignoredCases).map(([name, [aliases, calls, distinct]]) =>
      [name, {aliases, calls, callbacks: distinct ? calls : 1}]))}
    : {functions: size, aliases: size}
  console.log(JSON.stringify({...workload, command_bytes: plain.length, median_ms: median, samples_ms: samples}, null, 2))
} finally {
  proc.kill()
  rmSync(work, {recursive: true, force: true})
}
