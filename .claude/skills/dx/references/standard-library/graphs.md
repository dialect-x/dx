# Directed graphs

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/digraph`.
Use `((digraph/create text/T))` to create a mutable `(digraph/T text/T)`.
Keys must implement `hash/Hash` and remain stable while stored.
Keep node records separately when they carry mutable data.
Run `tests/run-wasm.sh trees` to compare forward and reverse traversals with [transitive closure](../../../../../tests/wasm/trees/check.dx) on all 512 directed graphs with three vertices.

- `digraph/add-node` registers an isolated node.
  `digraph/connect` adds a directed edge and registers both endpoints.
  Both return true for a new insertion.
  Self-links are allowed.
- `digraph/size` counts nodes.
  `digraph/contains` checks membership.
  `digraph/preview` returns up to the requested number of node keys in unspecified order without visiting edges.
  It reads at most `max(64, limit)` buckets, so a sparse graph can yield fewer keys or none.
  See [evaluator previews](../commands/previews.md#arrays-and-collections) for an example.
  `digraph/out-degree` counts distinct destinations without copying the neighbors and returns zero for missing keys.
  `digraph/neighbors` and `digraph/predecessors` return fresh arrays of outgoing and incoming neighbors in insertion order.
  A missing key has no neighbors.
- `digraph/breadth-first` and `digraph/reverse-breadth-first` return iterators starting at the supplied node.
  A missing start yields nothing.
  The cursor marks nodes when enqueued, visiting each reachable key once even with cycles or shared children.
  Each pull reads the current adjacency of the returned node.
  Finish a traversal before mutating the graph for a consistent view.
- `digraph/breadth-first-many` and `digraph/reverse-breadth-first-many` start from an array of keys.
  They visit distinct existing starts in input order and then follow edges by minimum distance from any start.
  Empty input or entirely missing keys produce an empty traversal.
- `digraph/strongly-connected-components` builds a snapshot in linear time using explicit stacks.
  `digraph/component-count` includes isolated nodes and returns zero for an empty graph.
  `digraph/same-component` tests mutual reachability in expected constant time and returns false if either key was missing.
  Rebuild the snapshot to include later changes.
  `digraph/component-filter` takes a snapshot and an array of starts and returns a predicate for keys in any selected component.
  Missing starts have no effect and missing keys fail the predicate.
  Building the predicate takes time proportional to the number of components plus the number of starts.
  Each call takes expected constant time and later edits to the starts leave the selection unchanged.
- `digraph/is-strongly-connected` checks whether every node can reach every other node.
  It returns false for an empty graph and true for a single node.
  It traverses outgoing and incoming edges from the same start in linear time.
  Run `tests/run-wasm.sh trees` to compare all 512 three-node graphs against transitive closure.

The [import report](../../../../../compiler/dependency.dx) uses outgoing edges for dependencies and incoming edges for affected modules.
Its `--component` option filters either traversal by mutual reachability.

```dx
(import std/digraph)

(test "a one-way import stays outside both selected components"
  (let/* [
    (graph ((digraph/create text/T)))
    (_ (digraph/connect graph "app" "ui"))
    (_ (digraph/connect graph "ui" "app"))
    (_ (digraph/connect graph "ui" "adapter"))
    (_ (digraph/connect graph "adapter" "data"))
    (groups (digraph/strongly-connected-components graph))
    (selected (digraph/component-filter groups (array/literal text/T "app" "data")))]
    (and (selected "ui") (selected "data") (! (selected "adapter")))))
```
