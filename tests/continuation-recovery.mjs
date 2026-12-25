import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

// Keep each invocation isolated while sharing one V8 process.
function load(name) {
  const bytes = readFileSync(join(process.argv[2], name + '.wasm'))
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

for (const name of ['required', 'nullable', 'copy']) {
  for (const suffix of ['', '-1', '-2']) {
    assert.equal(load(name + suffix).run(), 42)
    if (name === 'nullable') assert.equal(load(name + suffix).absent(), 1)
  }
}
for (const name of ['point', 'stored', 'global', 'table']) {
  for (const suffix of ['', '-1']) assert.equal(load(name + suffix).run(), 42)
}
assert.equal(load('erased').run(), 42)
assert.equal(load('trait').run(), 42n)

// Exchange inherited records across every original, rebuilt and directly compiled pair.
const modules = ['inherited', 'inherited-1', 'inherited-2', 'direct'].map(load)
for (const writer of modules) {
  for (const reader of modules) {
    const leaf = reader.make()
    assert.equal(writer.empty(leaf), 1)
    assert.equal(writer.first(leaf), 7)
    assert.throws(() => reader.child(leaf), {name: 'RuntimeError', message: /null/})
    writer.store(leaf)
    assert.equal(reader.child(leaf), 42)
    assert.throws(() => writer.parent(leaf), {name: 'RuntimeError', message: /continuation/})
    reader.store(leaf)
    assert.equal(writer.parent(leaf), 21)
    assert.throws(() => reader.child(leaf), {name: 'RuntimeError', message: /continuation/})
  }
}
