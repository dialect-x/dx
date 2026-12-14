import assert from 'node:assert/strict'

// Compute the nth word directly so a skipped or repeated advance is observable.
function word(seed, n) {
  const mask = (1n << 64n) - 1n
  let x = (seed + BigInt(n) * 0x9e3779b97f4a7c15n) & mask
  x = ((x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n) & mask
  x = ((x ^ (x >> 27n)) * 0x94d049bb133111ebn) & mask
  return BigInt.asIntN(64, x ^ (x >> 31n))
}

export function checkRandom(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/array)
(import std/random)
(import std/gen)
(import std/pair)
(import std/option)
(fn seed [(s i64/T)] random/T (random/of-i64 s))
(fn draw [(s random/T)] (pair/T i64/T random/T) (random/next s))
(fn value [(p (pair/T i64/T random/T))] i64/T (get p first))
(fn rest [(p (pair/T i64/T random/T))] random/T (get p second))
(fn sample [(s random/T) (bound i32/T)] (pair/T i32/T random/T)
  (option/value-or (random/below s bound) (pair/make -1 s)))
(fn integer [(s random/T) (min i32/T) (max i32/T)] (pair/T i32/T random/T)
  (match (gen/try-draw (gen/integer min max) s)
    ((Ok pair) pair)
    ((Err _) (trap))))
(fn number [(p (pair/T i32/T random/T))] i32/T (get p first))
(fn after [(p (pair/T i32/T random/T))] random/T (get p second))
(type/alias Rows (pair/T (array/T (array/T i32/T)) random/T))
(fn rows [(source random/T)] Rows
  (match (gen/try-draw (gen/array (gen/array (gen/below 1431655766) 8) 10) source)
    ((Ok pair) pair)
    ((Err _) (trap))))
(fn count [(rows Rows)] i32/T (array/length (get rows first)))
(fn row [(rows Rows) (i i32/T)] (array/T i32/T) (array/get (get rows first) i))
(fn size [(row (array/T i32/T))] i32/T (array/length row))
(fn item [(row (array/T i32/T)) (i i32/T)] i32/T (array/get row i))
(fn remaining [(rows Rows)] random/T (get rows second))
(type/alias Sample (pair/T (array/T i32/T) random/T))
(fn indices [(length i32/T)] (array/T i32/T)
  (array/init length (lambda [i] i)))
(fn shuffled [(source random/T) (length i32/T)] Sample
  (random/shuffled source (indices length)))
(fn subset [(source random/T) (length i32/T) (count i32/T)] Sample
  (match (random/maybe-sample source (indices length) count)
    ((Some pair) pair)
    (_ (trap))))
(fn chosen [(source random/T) (length i32/T)] (pair/T i32/T random/T)
  (match (random/maybe-choose source (indices length))
    ((Some pair) pair)
    (_ (trap))))
(fn picks [(sample Sample)] (array/T i32/T) (get sample first))
(fn resume [(sample Sample)] random/T (get sample second))
`))).exports
  // This seed makes the first word zero, forcing a rejection for a bound of three.
  const retrySeed = 0x61c8864680b583ebn
  assert.equal(word(retrySeed, 1), 0n)
  const seeds = [0n, 1n, -1n, -(1n << 63n), (1n << 63n) - 1n, retrySeed]
  function values(pair) {
    const xs = api.picks(pair)
    return Array.from({length: api.size(xs)}, (_, i) => api.item(xs, i))
  }
  const permutations = new Set()
  for (let s = 0n; s < 256n; s++) {
    const xs = values(api.shuffled(api.seed(s), 4))
    assert.deepEqual(xs.toSorted(), [0, 1, 2, 3])
    permutations.add(xs.join())
  }
  assert.equal(permutations.size, 24)
  let longest = 0
  for (const seed of seeds) {
    const initial = api.seed(seed)
    let state = initial
    for (let n = 1; n <= 128; n++) {
      const pair = api.draw(state)
      assert.equal(api.value(pair), word(seed, n))
      state = api.rest(pair)
    }
    // Verify the entire nested stream, including rejected draws and empty rows.
    let cursor = 0
    function below(bound) {
      let bits
      do {
        bits = Number(BigInt.asUintN(32, word(seed, ++cursor)))
      } while (bits < 2 ** 32 % bound)
      return bits % bound
    }
    // Remove a chosen slot from a shrinking pool and fill its hole with the head.
    for (const length of [0, 1, 2, 3, 4, 7, 8, 9, 32, 137]) {
      cursor = 0
      const pool = Array.from({length}, (_, i) => i)
      const selected = []
      for (let count = 0; count <= length; count++) {
        if (count) {
          const index = pool.length === 1 ? 0 : below(pool.length)
          selected.push(pool[index])
          pool[index] = pool[0]
          pool.shift()
        }
        const pair = api.subset(initial, length, count)
        assert.deepEqual(values(pair), selected)
        const next = word(seed, cursor + 1)
        assert.equal(api.value(api.draw(api.resume(pair))), next)
        if (count === 1) {
          const choice = api.chosen(initial, length)
          assert.equal(api.number(choice), selected[0])
          assert.equal(api.value(api.draw(api.after(choice))), next)
        }
        if (count === length) {
          const all = api.shuffled(initial, length)
          assert.deepEqual(values(all), selected)
          assert.equal(api.value(api.draw(api.resume(all))), next)
        }
      }
    }
    cursor = 0
    state = initial
    for (let trial = 0; trial < 32; trial++) {
      const rows = api.rows(state)
      const length = below(10)
      assert.equal(api.count(rows), length)
      for (let i = 0; i < length; i++) {
        const row = api.row(rows, i)
        const size = below(8)
        assert.equal(api.size(row), size)
        for (let j = 0; j < size; j++) assert.equal(api.item(row, j), below(1431655766))
      }
      state = api.remaining(rows)
      assert.equal(api.value(api.draw(state)), word(seed, cursor + 1))
    }
    for (const [min, max] of [
      [-2147483648, 2147483647], [-2147483648, 0], [-2147483648, -2147483648],
      [2147483647, 2147483647], [-8, 8], [-100, -3], [-1, 2147483647],
    ]) {
      cursor = 0
      state = initial
      for (let i = 0; i < 128; i++) {
        const pair = api.integer(state, min, max)
        assert.equal(api.number(pair), min + below(max - min + 1))
        state = api.after(pair)
        assert.equal(api.value(api.draw(state)), word(seed, cursor + 1))
      }
    }
    for (const invalid of [0, -1, -2147483648]) {
      assert.equal(api.number(api.sample(initial, invalid)), -1)
    }
    for (const bound of [1, 2, 3, 17, 65536, 1073741825, 1431655766, 2147483647]) {
      const threshold = 2 ** 32 % bound
      state = initial
      let n = 0
      for (let i = 0; i < 128; i++) {
        const start = n
        let bits
        do {
          bits = Number(BigInt.asUintN(32, word(seed, ++n)))
        } while (bits < threshold)
        longest = Math.max(longest, n - start)
        const pair = api.sample(state, bound)
        assert.equal(api.number(pair), bits % bound, `seed ${seed}, bound ${bound}, draw ${i}`)
        state = api.after(pair)
        assert.equal(api.value(api.draw(state)), word(seed, n + 1))
      }
    }
  }
  assert.ok(longest >= 3, 'exercise multiple rejected words in one draw')
}
