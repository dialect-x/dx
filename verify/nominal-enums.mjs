// Independently compile a recursive enum and record through different package aliases.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from './fixture.mjs'

const work = mkdtempSync(join(tmpdir(), 'dx-enum-identity-'))
try {
  const {build, variants, directions} = fixture(work)
  const term = '(enum Term (Number i32/T) (Branch Node) (Empty))'
  const node = '(struct Node [(child Term)])'
  const declarations = '(enum Term (Number i32/T) (Empty))'
  const local = build(declarations +
    ' (fn leaf [] Term (variant Term Number 42))')
  const marked = build(
    '(import app/term :as e) (fn leaf [] e/Term (variant e/Term Number 42))',
    new Map([['app/term', declarations]]))
  const typeSize = bytes => Number(/^\s*types\s*\|[^|]+\|\s*(\d+) bytes/m.exec(
    execFileSync('wasm-tools', ['objdump', '-'], {input: bytes, encoding: 'utf8'}))[1])
  assert.equal(marked.length - local.length, typeSize(marked) - typeSize(local))
  console.log(`app/term + Term: type section ${typeSize(local)} → ${typeSize(marked)} bytes; binary ${local.length} → ${marked.length} bytes.`)
  const matrix = directions(build => {
    const provider = (path, cases = term) => build(`
      (import ${path} :as t)
      (fn leaf [] t/Term (variant t/Term Number 42))
      (fn branch [] t/Term (variant t/Term Branch (new t/Node (leaf))))
      (fn empty [] t/Term (variant t/Term Empty))
      (fn node [] t/Node (new t/Node (empty)))
      (fn echo [(v t/Term)] t/Term v)
      (fn items [] (array/T t/Term) (array/literal t/Term (leaf)))`,
      new Map([[path, cases + node]]))
    const bytes = provider('app/term')
    const other = new WebAssembly.Instance(new WebAssembly.Module(provider('app/other'))).exports
    const extended = provider('app/term', '(enum Term (Number i32/T) (Branch Node) (Empty) (Extra i64/T))')
    const changed = new WebAssembly.Instance(new WebAssembly.Module(extended)).exports
    const consumer = new WebAssembly.Module(build(`
      (import app/term :as expr)
      (enum Box (Value eq/T))
      (import/fn echo "provider" "echo" [expr/Term] expr/Term)
      (fn unpack [(v expr/Term)] i32/T
        (match v
          ((Number n) n)
          ((Branch node) (unpack (get node child)))
          ((Empty) -1)))
      (fn read [(v eq/T)] i32/T
        (match (variant Box Value v)
          ((Value (:is expr/Term term)) (unpack (echo term)))
          ((Value (:is expr/Node n)) (unpack (get n child)))
          ((Value (:is (array/T expr/Term) xs)) (unpack (array/get xs 0)))
          (_ -2)))
      (fn narrow [(v eq/T)] expr/Term (ref/cast expr/Term v))
      (fn optional [(v (Nullable eq/T))] bool/T (ref/test (Nullable expr/Term) v))`,
      new Map([['app/term', node + term]])))
    return {versions: variants(bytes), other, changed, consumer}
  })
  for (const [{versions, other, changed}, {consumer}] of matrix) {
    assert.throws(() => new WebAssembly.Instance(consumer, {provider: other}), WebAssembly.LinkError)
    assert.throws(() => new WebAssembly.Instance(consumer, {provider: changed}), WebAssembly.LinkError)
    for (const binary of versions) {
      const own = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      const {read, narrow, optional} = new WebAssembly.Instance(consumer, {provider: own}).exports
      for (const [make, expected] of [['leaf', 42], ['branch', 42], ['empty', -1]]) {
        const value = own[make]()
        assert.equal(read(value), expected)
        assert.equal(narrow(value), value)
        assert.equal(read(other[make]()), -2)
        assert.throws(() => narrow(other[make]()), WebAssembly.RuntimeError)
      }
      assert.equal(optional(null), 1)
      assert.equal(read(own.node()), -1)
      assert.equal(read(other.node()), -2)
      assert.equal(read(own.items()), 42)
      assert.equal(read(other.items()), -2)
    }
  }
  const optionLibrary = '(import std/option :as o)'
  function optionModule(source) {
    return new WebAssembly.Module(build(optionLibrary + source))
  }
  const options = [
    ['bool/T', 'true', 1], ['i32/T', '42', 42],
  ].map(([type, literal, expected]) => {
    const t = `(o/T ${type})`
    const provider = new WebAssembly.Instance(optionModule(`
      (fn some [] ${t} (variant o/T Some ${literal}))
      (fn none [] ${t} (variant o/T None))
      (fn factory [] (FnRef ${t}) (ref/func some))`)).exports
    const consumer = optionModule(`
      (import/fn factory "p" "factory" [] (FnRef ${t}))
      (fn read [] ${type} (match (apply (factory)) ((Some x) x) ((None) ${literal})))
      (fn narrow [(v eq/T)] ${t} (ref/cast ${t} v))`)
    return {provider, consumer, expected}
  })
  for (const {provider, consumer, expected} of options) {
    const {read, narrow} = new WebAssembly.Instance(consumer, {p: provider}).exports
    assert.equal(read(), expected)
    for (const {provider: p} of options) {
      for (const value of [p.some(), p.none()]) {
        if (p === provider) assert.equal(narrow(value), value)
        else assert.throws(() => narrow(value), WebAssembly.RuntimeError)
      }
      if (p !== provider) {
        assert.throws(() => new WebAssembly.Instance(consumer, {p}), WebAssembly.LinkError)
      }
    }
  }
  // A tag-only enum must still distinguish owners, names and case counts.
  const modes = '(enum Mode (Low) (High))'
  const modeConsumer = new WebAssembly.Module(build(`
    (import app/modes :as m)
    (import/fn make "p" "make" [] m/Mode)
    (fn read [] i32/T (match (make) ((Low) 1) ((High) 2)))
    (fn accepts [(v eq/T)] bool/T (ref/test m/Mode v))
    (fn narrow [(v eq/T)] m/Mode (ref/cast m/Mode v))`,
    new Map([['app/modes', modes]])))
  function modeProvider(path, name, declaration) {
    return build(`(import ${path} :as settings)
      (fn make [] settings/${name} (variant settings/${name} High))`,
    new Map([[path, declaration]]))
  }
  const matching = modeProvider('app/modes', 'Mode', modes)
  const mismatches = [
    modeProvider('app/other', 'Mode', modes),
    modeProvider('app/modes', 'Speed', modes.replace('Mode', 'Speed')),
    modeProvider('app/modes', 'Mode', '(enum Mode (Low) (High) (Auto))'),
  ]
  for (const binary of variants(matching)) {
    const p = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    const {read, accepts, narrow} = new WebAssembly.Instance(modeConsumer, {p}).exports
    const value = p.make()
    assert.notEqual(value, p.make())
    assert.equal(read(), 2)
    assert.equal(accepts(value), 1)
    assert.equal(narrow(value), value)
    for (const mismatch of mismatches) {
      const other = new WebAssembly.Instance(new WebAssembly.Module(mismatch)).exports
      assert.throws(() => new WebAssembly.Instance(modeConsumer, {p: other}), WebAssembly.LinkError)
      assert.equal(accepts(other.make()), 0)
      assert.throws(() => narrow(other.make()), WebAssembly.RuntimeError)
    }
  }
  const phantom = '(enum (Tag A B) (Only))'
  const registry = new Map([['app/tag', phantom]])
  const labels = ['i32/T bool/T', 'bool/T i32/T', 'bool/T bool/T']
  const instances = labels.map(args => {
    const ty = `(tag/Tag ${args})`
    const binary = build(`(import app/tag)
      (fn make [] ${ty} (variant ${ty} Only))
      (fn accepts [(v eq/T)] bool/T (ref/test ${ty} v))`, registry)
    return variants(binary).map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  })
  for (const [i, consumers] of instances.entries()) {
    for (const [j, providers] of instances.entries()) {
      for (const a of consumers) {
        for (const b of providers) assert.equal(a.accepts(b.make()), Number(i === j))
      }
    }
  }
  const sameCase = '(fn leaf [] (t/Term bool/T) (variant t/Term Number 42))'
  const specialized = build('(import app/term :as t) ' + sameCase,
    new Map([['app/term', '(enum (Term A) (Number i32/T) (Empty))']]))
  console.log(`One phantom scalar argument: type section ${typeSize(marked)} → ${typeSize(specialized)} bytes.`)
} finally {
  rmSync(work, {recursive: true, force: true})
}
