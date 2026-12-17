import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'

// Measure a cold check, the first visit to each query and ten mixed revisits.
const unsaved = process.argv[2] === '--unsaved'
const file = unsaved ? undefined : process.argv[2]
const entry = file ?? 'app/json-total.dx'
const source = unsaved ? '; unsaved\n' + readFileSync(entry, 'utf8') : null
const line = unsaved ? 12 : 11
const queries = file ? ['calls --bindings'] : ['check', 'type ' + line + ' 14', 'definition ' + line + ' 14', 'effects main']
const paired = 'type --with-definition --select (atom total)'
const forms = 'type --sexp --with-definition --select (atom total)'
if (unsaved) queries.push(paired, forms,
  'rename --select (inside (form get batch) (atom batch)) input',
  'patch (replace (atom total) subtotal)')
const start = performance.now()
const proc = spawn('./dx', ['check', '--stdio', entry], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
const answers = new Map()
const samples = new Map(queries.map(q => [q, []]))
try {
  for (let round = 0; round <= 10; round++) {
    for (const query of queries) {
      const before = answers.size ? performance.now() : start
      const prefix = unsaved ? 'check-source ' + JSON.stringify(source) + ' ' : ''
      proc.stdin.write(prefix + query + '\n')
      const {value} = await replies.next()
      const elapsed = performance.now() - before
      if (round === 0) {
        const answer = JSON.parse(value)
        assert.ok(answer.ok, value)
        if (query === paired) {
          assert.equal(answer.matches.length, 2)
          for (const hit of answer.matches) {
            assert.equal(source.slice(hit.start, hit.end), 'total')
            assert.equal(hit.type, '(-> Batch i64/T)')
            assert.ok(hit.definition.endsWith(entry + ':' + line + ':13'))
          }
        } else if (query === forms) {
          const {matches} = JSON.parse(answers.get(paired))
          const rows = matches.map(({start, end, type, definition}) =>
            `(type "total" (span ${start} ${end}) :type ${type} :result i64/T :definition ${JSON.stringify(definition)})`)
          assert.equal(answer.forms, rows.join('\n'))
        } else if (query.startsWith('type ')) assert.equal(answer.type, '(-> Batch i64/T)')
        if (query.startsWith('definition ')) assert.ok(answer.definition.endsWith(entry + ':' + line + ':13'))
        if (query.startsWith('effects ')) assert.match(answer.effects, /fd_read/)
        if (query.startsWith('rename ')) {
          assert.equal(answer.source, source.replace('(batch Batch)', '(input Batch)').replace('(get batch ', '(get input '))
        }
        if (query.startsWith('patch ')) assert.equal(answer.source, source.replace('fn/private total ', 'fn/private subtotal ').replace('(total batch)', '(subtotal batch)'))
        answers.set(query, value)
      } else assert.equal(value, answers.get(query))
      samples.get(query).push(elapsed)
    }
  }
  if (unsaved) {
    const times = []
    for (let i = 0; i <= 10; i++) {
      const replacement = '(i64/literal "' + i + '")'
      const query = 'patch (replace (form i64/from-i32) ' + replacement + ')'
      const before = performance.now()
      proc.stdin.write('check-source ' + JSON.stringify(source) + ' ' + query + '\n')
      const {value} = await replies.next()
      times.push(performance.now() - before)
      assert.deepEqual(JSON.parse(value), {ok: true, source: source.replace('(i64/from-i32 (get item cents))', replacement)})
    }
    samples.set('distinct body patches', times)
  }
  proc.stdin.end()
  assert.deepEqual(await closed, [0, null])
  const results = {}
  for (const [query, [first, ...warm]] of samples) {
    const sorted = warm.toSorted((a, b) => a - b)
    results[query] = {first_ms: first, median_ms: (sorted[4] + sorted[5]) / 2, samples_ms: warm}
  }
  if (file || unsaved) {
    const query = file ? queries[0] : queries.find(q => q.startsWith('patch '))
    const answer = JSON.parse(answers.get(query))
    const expected = file ? answer.calls + '\n' : answer.source
    const args = file ? ['calls', '--bindings', file] : ['select', '--source', '--check', '(' + query + ')', '-']
    const fresh = []
    for (let i = 0; i < 3; i++) {
      const before = performance.now()
      const result = spawnSync('./dx', args, {input: source ?? undefined, encoding: 'utf8', maxBuffer: 64 << 20})
      fresh.push(performance.now() - before)
      assert.ifError(result.error)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout, expected)
    }
    Object.assign(results[query], {
      file: entry, bytes: Buffer.byteLength(file ? answer.calls : expected), fresh_ms: fresh, fresh_median_ms: fresh.toSorted((a, b) => a - b)[1],
    })
  }
  console.log(JSON.stringify(results, null, 2))
} finally {
  proc.kill()
}
