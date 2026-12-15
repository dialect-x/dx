import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'

// Measure a cold check, the first visit to each query and ten mixed revisits.
const file = process.argv[2]
const queries = file ? ['calls --bindings'] : ['check', 'type 11 14', 'definition 11 14', 'effects main']
const start = performance.now()
const proc = spawn('./dx', ['check', '--stdio', file ?? 'app/json-total.dx'], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
const answers = new Map()
const samples = new Map(queries.map(q => [q, []]))
try {
  for (let round = 0; round <= 10; round++) {
    for (const query of queries) {
      const before = answers.size ? performance.now() : start
      proc.stdin.write(query + '\n')
      const {value} = await replies.next()
      const elapsed = performance.now() - before
      if (round === 0) {
        const answer = JSON.parse(value)
        assert.ok(answer.ok, value)
        if (query.startsWith('type ')) assert.equal(answer.type, '(-> Batch i64/T)')
        if (query.startsWith('definition ')) assert.match(answer.definition, /json-total\.dx:11:13$/)
        if (query.startsWith('effects ')) assert.match(answer.effects, /fd_read/)
        answers.set(query, value)
      } else assert.equal(value, answers.get(query))
      samples.get(query).push(elapsed)
    }
  }
  proc.stdin.end()
  assert.deepEqual(await closed, [0, null])
  const results = {}
  for (const [query, [first, ...warm]] of samples) {
    const sorted = warm.toSorted((a, b) => a - b)
    results[query] = {first_ms: first, median_ms: (sorted[4] + sorted[5]) / 2, samples_ms: warm}
  }
  if (file) {
    const query = queries[0]
    const expected = JSON.parse(answers.get(query)).calls
    const fresh = []
    for (let i = 0; i < 3; i++) {
      const before = performance.now()
      const result = spawnSync('./dx', ['calls', '--bindings', file], {encoding: 'utf8', maxBuffer: 64 << 20})
      fresh.push(performance.now() - before)
      assert.ifError(result.error)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout, expected + '\n')
    }
    Object.assign(results[query], {
      file, bytes: Buffer.byteLength(expected), fresh_ms: fresh, fresh_median_ms: fresh.toSorted((a, b) => a - b)[1],
    })
  }
  console.log(JSON.stringify(results, null, 2))
} finally {
  proc.kill()
}
