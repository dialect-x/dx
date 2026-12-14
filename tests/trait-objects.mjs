import assert from 'node:assert/strict'

export function checkTraitObjects(compile) {
  for (const [input, diagnostic] of [
    ['(trait/object Read :type Read :pack of (read [Self] i32/T))', /the trait and packed type need distinct names/],
    ['(trait/object Read :type T :pack of)', /expected :type and :pack names/],
    ['(trait/object Read :type T :pack of (copy [Self] (array/T Self)))', /Self is only allowed as the first object method parameter/],
    ['(trait/object Read :type T :pack of (same [Self Self] bool/T))', /Self is only allowed as the first object method parameter/],
    ['(trait/object Read :type T :pack of ((map A) [Self A] A))', /generic methods cannot be packed/],
    ['(trait/object Read :type T :pack of (make [] i32/T :static))', /static methods cannot be packed/],
    ['(trait/object Read :type T :pack of (type Item) (read [Self] Item))', /associated types cannot be packed/],
    ['(trait/object Read :type T :pack of (read [Self] i32/T)) (fn bad [] T (of true))', /requires bool\/T to implement Read/],
  ]) {
    assert.throws(() => compile(input + ' (fn run [] i32/T 42)'), diagnostic, input)
  }

  {
    const api = `(trait/object Score :type T :pack pack (score [Self] i32/T))
      (trait/object Scale :type Scaled :pack of-scale (scale [Self i32/T i32/T] i32/T))
      (trait/object Count :type Counted :pack pack-count
        (current [Self] i32/T)
        (add [Self i32/T] unit/T)
        (above [Self i32/T] bool/T :default above-default))
      (fn/private (above-default (A Count)) [(c A) (n i32/T)] bool/T
        (> (method Count current c) n))`
    const source = `
      (import app/scoring :as s)
      (import/fn observe "host" "observe" [i32/T] i32/T)
      (struct Counter [(mut n i32/T)])
      (fn/private current [(c Counter)] i32/T (get c n))
      (impl s/Score Counter (score current))
      (fn/private increment [(c Counter) (n i32/T)] unit/T (set c n (+ (get c n) n)))
      (impl s/Count Counter (add increment) (current current))
      (fn shared [] i32/T
        (let/* [(c (new Counter (observe 12))) (obj (s/pack-count (do (observe 7) c)))]
          (do
            (s/add obj (observe 30))
            (if (method s/Count above obj 41) (+ (s/current obj) (get c n)) 0))))
      (fn/private twice [(n i32/T)] i32/T (* 2 n))
      (impl s/Score i32/T (score twice))
      (fn/private (read-score (A s/Score)) [(value A)] i32/T (method s/Score score value))
      (struct (Box A) [(item A)])
      (fn/private (score-box (A s/Score)) [(box (Box A))] i32/T
        (method s/Score score (get box item)))
      (impl s/Score Box (score score-box))
      (fn conditional [] i32/T
        (s/score (s/pack (new (Box i32/T) 21))))
      (fn/private scaled [(n i32/T) (a i32/T) (b i32/T)] i32/T (+ (* n a) b))
      (impl s/Scale i32/T (scale scaled))
      (fn with-args [] i32/T
        (method s/Scale scale (s/of-scale (observe 10)) (observe 4) (observe 2)))
      (fn run [] i32/T
        (let/* [(c (new Counter 1))
          (xs (array/literal s/T (s/pack (observe 11)) (s/pack c)))]
          (do (set c n 20)
            (+ (s/score (array/get xs 0)) (read-score (array/get xs 1))))))`
    const binary = compile(source, new Map([['app/scoring', api]]))
    const observed = []
    const instance = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      host: {observe(n) { observed.push(n); return n }},
    })
    assert.equal(instance.exports.run(), 42)
    assert.equal(instance.exports.conditional(), 42)
    assert.equal(instance.exports['with-args'](), 42)
    assert.equal(instance.exports.shared(), 84)
    assert.deepEqual(observed, [11, 10, 4, 2, 12, 7, 30])
  }

  {
    const modules = new Map()
    for (const [name, modifiers, offset] of [['left', 'object&private', 1], ['right', 'private&object', 2]]) {
      modules.set(name, `
        (trait/${modifiers} Read :type T :pack pack (value [Self] i32/T))
        (fn/private read-int [(n i32/T)] i32/T (+ n ${offset}))
        (impl Read i32/T (value read-int))
        (fn run [] i32/T (value (pack 10)))`)
    }
    const binary = compile('(import left) (import right) (fn total [] i32/T (+ (left/run) (right/run)))', modules)
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(api.total(), 23)
    assert.ok(Object.keys(api).every(name => !/(?:^|\/)(?:pack|value)$/.test(name)))
  }

  {
    const source = `
      (trait/object&private Joint :type T :pack pack :extends A B)
      (trait/private A (value [Self] i32/T :default number))
      (trait/private B (value [Self] bool/T :default flag))
      (fn/private (number Item) [(x Item)] i32/T 20)
      (fn/private (flag Item) [(x Item)] bool/T false)
      (fn/private enabled [(x i32/T)] bool/T true)
      (impl A i32/T)
      (impl B i32/T (value enabled))
      (impl Joint i32/T)
      (fn get-value [] i32/T
        (let x (pack 1)
          (if (method B value x) (+ 22 (method A value x)) 0)))`
    const bytes = compile(source)
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api['get-value'](), 42)
    assert.deepEqual(Object.keys(api), ['get-value'])
  }

  {
    const modules = new Map([
      ['api/reading', '(trait Read (current [Self] i32/T))'],
      ['api/count', `(import api/reading :as r)
        (trait Count :extends r/Read (add [Self i32/T] unit/T)
          (positive [Self] bool/T :default positive-default))
        (fn/private (positive-default (A Count)) [(x A)] bool/T (> (method r/Read current x) 0))`],
      ['store/count', `(import api/count :as c)
        (trait/view T :of c/Count :pack of)
        (trait/private&view Local :of c/Count :pack wrap)
        (fn read-again [(x T)] i32/T (method c/Count current (wrap x)))`],
    ])
    const source = `(import api/reading :as r) (import api/count :as c) (import store/count :as v)
      (struct Counter [(mut n i32/T)])
      (fn/private current [(x Counter)] i32/T (get x n))
      (fn/private add [(x Counter) (n i32/T)] unit/T (set x n (+ n (get x n))))
      (impl r/Read Counter (current current))
      (impl c/Count Counter (add add))
      (fn run [] i32/T
        (let x (v/of (new Counter 40))
          (do (method c/Count add x 2)
            (if (method c/Count positive x) (v/read-again x) 0))))`
    const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, modules))).exports
    assert.equal(api.run(), 42)
    // The parent import belongs to api/count and remains invisible in store/count.
    const hidden = new Map(modules)
    hidden.set('store/count', modules.get('store/count') +
      ' (fn bad [(x T)] i32/T (method r/Read current x))')
    assert.throws(() => compile(source, hidden), /unknown trait 'r\/Read'/)
    assert.ok(Object.keys(api).every(name => !name.startsWith('store/count/') || name.endsWith('/read-again')))
  }

  // The view defines its item using a different import alias from the caller.
  {
    const modules = new Map([
      ['api/source', '(trait Source (type Item) (read [Self] Item))'],
      ['model/value', '(struct T [(n i32/T)])'],
      ['store/view', `(import api/source :as src)
        (import model/value :as m)
        (trait/view T :of (src/Source (Item m/T)) :pack of)`],
    ])
    const binary = compile(`(import api/source :as s)
      (import model/value :as v)
      (import store/view :as view)
      (fn make [(n i32/T)] v/T (new v/T n))
      (impl s/Source i32/T (type Item v/T) (read make))
      (fn run [] i32/T (get (method s/Source read (view/of 42)) n))`, modules)
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(api.run(), 42)
  }

  // Both specializations cross the same public view boundary.
  {
    const modules = new Map([
      ['api/source', '(trait Source (type Item) (read [Self] Item))'],
      ['store/view', `(import api/source :as src)
        (trait/view (T E) :of (src/Source (Item E)) :pack of)
        (fn (get E) [(x (T E))] E (method src/Source read x))`],
    ])
    const binary = compile(`(import api/source :as s)
      (import store/view :as v)
      (fn (head A) [(xs (array/T A))] A (array/get xs 0))
      (impl s/Source array/T :params [A] (type Item A) (read head))
      (fn run [(n i32/T)] i32/T
        (let/* [(x (v/of (array/literal _ n)))
          (ok (v/of (array/literal _ (> n 0))))]
          (if (v/get ok) (v/get x) 0)))`, modules)
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(api.run(42), 42)
    assert.equal(api.run(-1), 0)
  }

  // Both sides inherit Read.
  // The redeclaration on Left and the original method remain independently callable on the same erased receiver.
  const modules = new Map([
    ['model/reading', '(struct T [(n i32/T)])'],
    ['api/base', `
      (import model/reading :as r)
      (trait/object Read :type T :pack pack (reading [Self] r/T))
      (fn (read (A Read)) [(x A)] i32/T (get (method Read reading x) n))`],
    ['api/counter', `
      (import api/base :as base)
      (trait/object Count :type T :pack pack :extends Left Right
        (add [Self i32/T] unit/T))
      (trait Left :extends base/Read (reading [Self] i32/T))
      (trait Right :extends base/Read)`],
  ])
  const binary = compile(`
    (import api/counter :as c)
    (import api/base :as b)
    (import model/reading :as result)
    (import/fn observe "host" "observe" [i32/T] i32/T)
    (struct Counter [(mut n i32/T)])
    (fn/private snapshot [(x Counter)] result/T (new result/T (get x n)))
    (fn/private scaled [(x Counter)] i32/T (* (get x n) 10))
    (fn/private add [(x Counter) (n i32/T)] unit/T (set x n (+ (get x n) n)))
    (impl b/Read Counter (reading snapshot))
    (impl c/Left Counter (reading scaled))
    (impl c/Right Counter)
    (impl c/Count Counter (add add))
    (fn run [] i32/T
      (let obj (c/pack (new Counter (observe 40)))
        (let parent (b/pack obj)
          (do (c/add obj 2)
            (+ (b/read obj) (+ (get (b/reading parent) n) (method c/Count reading obj)))))))`, modules)
  const visits = []
  const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    host: {observe(n) { visits.push(n); return n }},
  }).exports
  assert.equal(run(), 504)
  assert.deepEqual(visits, [40])
}
