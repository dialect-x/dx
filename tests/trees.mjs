import assert from 'node:assert/strict'

export function checkTrees(compile) {
  const mod = new WebAssembly.Module(compile(`
(import std/digraph)
(import std/array)
(import std/iter)
(import std/option)
(import std/sexp)
(import std/json)
(import std/result)
(fn create [] (digraph/T i32/T) (digraph/create))
(fn connected [(g (digraph/T i32/T))] bool/T (digraph/is-strongly-connected g))
(fn size [(g (digraph/T i32/T))] i32/T (digraph/size g))
(fn node [(g (digraph/T i32/T)) (n i32/T)] bool/T (digraph/add-node g n))
(fn edge [(g (digraph/T i32/T)) (a i32/T) (b i32/T)] bool/T (digraph/connect g a b))
(fn walk [(g (digraph/T i32/T)) (n i32/T) (back bool/T)] (iter/T i32/T)
  (if back (digraph/reverse-breadth-first g n) (digraph/breadth-first g n)))
(fn many [(g (digraph/T i32/T)) (a i32/T) (b i32/T) (back bool/T)] (iter/T i32/T)
  (let starts (array/literal i32/T a b)
    (if back (digraph/reverse-breadth-first-many g starts) (digraph/breadth-first-many g starts))))
(fn adjacent [(g (digraph/T i32/T)) (n i32/T) (back bool/T)] (iter/T i32/T)
  (iter/of-array (if back (digraph/predecessors g n) (digraph/neighbors g n))))
(fn pull [(it (iter/T i32/T))] i32/T (option/value-or (iter/next it) -1))
(struct Count [(mut n i32/T)])
(fn counter [] Count (new Count 0))
(fn count [(c Count)] i32/T (get c n))
(fn tree [(c Count) (limit i32/T)] (iter/T i32/T)
  (iter/of-tree 1
    (lambda [n]
      (do (set c n (+ 1 (get c n)))
        (if (< n limit) (iter/range (* 2 n) (+ 2 (* 2 n))) (iter/range 0 0))))))
(fn chain [(limit i32/T)] i32/T
  (iter/fold (iter/of-tree 0 (lambda [n] (iter/range (+ n 1) (if (< n limit) (+ n 2) 0))))
    0 (lambda [acc _] (+ acc 1))))
(fn nodes [] i32/T
  (let value (match (json/read "{\\"x\\":[true,null]}") ((Ok v) v) (_ (trap)))
    (match (sexp/of-json value)
      ((Ok tree) (iter/fold (sexp/walk tree) 0 (lambda [n _] (+ n 1))))
      (_ (trap)))))
(fn invalid [] bool/T
  (match (sexp/write (variant sexp/T Node "bad) (tag" (array/literal sexp/T)))
    ((Err (InvalidTag _)) true)
    (_ false)))
(fn cycle [] bool/T
  (let/* [(children (array/literal sexp/T (variant sexp/T String "")))
    (node (variant sexp/T Node "loop" children))]
    (do (array/set children 0 node)
      (match (sexp/write node) ((Err (TooDeep)) true) (_ false)))))`))
  assert.deepEqual(WebAssembly.Module.imports(mod), [])
  const api = new WebAssembly.Instance(mod).exports
  function collect(cursor) {
    const items = []
    for (let i = 0; i < 100; i++) {
      const n = api.pull(cursor)
      if (n === -1) return items
      items.push(n)
    }
    assert.fail('traversal did not stop')
  }
  // Compare all directed graphs on three vertices against transitive closure.
  for (let mask = 0; mask < 512; mask++) {
    const graph = api.create()
    const nodes = [0, 1, 2]
    for (const i of nodes) api.node(graph, i)
    const reach = nodes.map(i => nodes.map(j => {
      const edge = Boolean(mask & (1 << (3 * i + j)))
      if (edge) api.edge(graph, i, j)
      return i === j || edge
    }))
    for (const k of nodes) for (const i of nodes) for (const j of nodes) {
      reach[i][j] ||= reach[i][k] && reach[k][j]
    }
    assert.equal(api.connected(graph), Number(reach.every(row => row.every(Boolean))), mask)
    for (const a of nodes) for (const b of nodes) {
      const roots = a === b ? [a] : [a, b]
      const rest = nodes.filter(n => !roots.includes(n))
      for (const back of [false, true]) {
        const hits = collect(api.many(graph, a, b, back))
        assert.deepEqual(hits.slice(0, roots.length), roots)
        assert.deepEqual(hits.toSorted(), [...roots, ...rest.filter(n =>
          roots.some(start => back ? reach[n][start] : reach[start][n]))].sort())
      }
    }
  }
  const g = api.create()
  assert.equal(api.connected(g), 0)
  assert.deepEqual(collect(api.walk(g, 0, false)), [])
  assert.equal(api.node(g, 0), 1)
  assert.equal(api.connected(g), 1)
  assert.equal(api.node(g, 0), 0)
  assert.deepEqual(collect(api.walk(g, 0, false)), [0])
  for (const [u, v] of [[1, 3], [1, 2], [3, 4], [2, 4], [4, 1], [4, 4]]) {
    assert.equal(api.edge(g, u, v), 1)
    assert.equal(api.edge(g, u, v), 0)
  }
  assert.equal(api.size(g), 5)
  assert.equal(api.connected(g), 0)
  assert.deepEqual(collect(api.adjacent(g, 1, false)), [3, 2])
  assert.deepEqual(collect(api.adjacent(g, 4, true)), [3, 2, 4])
  assert.deepEqual(collect(api.walk(g, 1, false)), [1, 3, 2, 4])
  assert.deepEqual(collect(api.walk(g, 4, true)), [4, 3, 2, 1])
  assert.deepEqual(collect(api.walk(g, 1, true)), [1, 4, 3, 2])
  const c = api.counter(), cursor = api.tree(c, 4)
  assert.equal(api.count(c), 0)
  assert.equal(api.pull(cursor), 1)
  assert.equal(api.count(c), 0)
  assert.equal(api.pull(cursor), 2)
  assert.equal(api.count(c), 1)
  assert.deepEqual(collect(cursor), [4, 5, 3, 6, 7])
  assert.equal(api.count(c), 7)
  assert.equal(api.chain(20000), 20001)
  assert.equal(api.nodes(), 7)
  assert.equal(api.invalid(), 1)
  assert.equal(api.cycle(), 1)
}
