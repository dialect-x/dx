import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const [flag, compiler] = process.argv.slice(2)
if (flag !== '--compiler' || !compiler) throw new Error('Expected --compiler FILE.wasm')
const launcher = fileURLToPath(new URL('../dx', import.meta.url))
const fixtures = ['packed-view', 'bound-method', 'method-reference', 'persistent-cursor'].map(name =>
  fileURLToPath(new URL(`./fixtures/${name}.dx`, import.meta.url)))
const suite = spawnSync(launcher, ['test', '--compiler', compiler, ...fixtures], {encoding: 'utf8'})
assert.equal(suite.status, 0, suite.stderr)
assert.match(suite.stdout, /41 passed, 0 failed/)

const cwd = mkdtempSync(join(tmpdir(), 'dx packed view '))
try {
  writeFileSync(join(cwd, 'trail.dx'), `(import std/option :as o)
(trait Trail (maybe-next [Self] (o/T Self)) (maybe-step [Self] (o/T (p/T i32/T Self)))
  (try-step [Self] (r/T (o/T (p/T i32/T Self)) bool/T)))
(import std/result :as r)
(import std/pair :as p)`, {flag: 'wx'})
  writeFileSync(join(cwd, 'other.dx'), '(enum (T A) (None) (Some A))', {flag: 'wx'})
  writeFileSync(join(cwd, 'tuple.dx'), '(struct (T A B) [(first A) (second B)])', {flag: 'wx'})
  writeFileSync(join(cwd, 'view.dx'), `(import trail)
(import other :as o)
(import tuple :as p)
(import other :as r)
(trait Read :extends trail/Trail (type Item) (read [Self] Item))
(trait/view (Cursor A) :of (Read (Item A)) :pack pack)`, {flag: 'wx'})
  writeFileSync(join(cwd, 'api.dx'), `(trait Step (step [Self] Self))
(trait Read :extends Step (type Item) (read [Self] Item))
(trait/view (Cursor A) :of (Read (Item A)) :pack cursor)
(trait Keep ((keep A) [Self A] A))
(trait Make (make [] Self :static))
(import std/option :as o)
(trait Parse (maybe-parse [i32/T] (o/T Self) :static))
(trait Child :extends Parse)`, {flag: 'wx'})
  const client = join(cwd, 'main.dx')
  writeFileSync(client, `(import api :as c)
(fn increment [(n i32/T)] i32/T (+ n 1))
(fn identity [(n i32/T)] i32/T n)
(impl c/Step i32/T (step increment))
(impl c/Read i32/T (type Item i32/T) (read identity))
(test "imported child"
  (let next (method c/Step step (c/cursor 41))
    (= (method c/Read read next) 42)))
(test "bound parent method"
  (let advance (method/bind c/Step step (c/cursor 41))
    (= (method c/Read read (advance)) 42)))
(fn (keep A) [(n i32/T) (x A)] A x)
(impl c/Keep i32/T (keep keep))
(test "applied generic method"
  (let result (apply (method/bind c/Keep keep 0) 42)
    (= result 42)))
(test "saved generic method"
  (let save (method/bind c/Keep keep 0)
    (= (save 42) 42)))
(test "unbound inherited method"
  (let advance (method/ref c/Read step _)
    (= (advance 41) 42)))
(test "immediate generic reference"
  (= (apply (method/ref c/Keep keep _) 0 42) 42))
(fn answer [] i32/T 42)
(impl c/Make i32/T (make answer))
(test "static reference"
  (let (make (-> i32/T)) (method/ref c/Make make _)
    (= (make) 42)))
(test "packed method reference"
  (let step (method/ref c/Step step (c/Cursor i32/T))
    (= (method c/Read read (step (c/cursor 41))) 42)))
(import trail)
(import view)
(import std/option :as maybe)
(fn next [(n i32/T)] (maybe/T i32/T)
  (if (< n 42) (variant _ Some (+ n 1)) (variant _ None)))
(impl trail/Trail i32/T (maybe-next next) (maybe-step step) (try-step checked))
(impl view/Read i32/T (type Item i32/T) (read identity))
(test "an inherited optional result retains the specialized child view"
  (let advance (method/ref view/Read maybe-next (view/Cursor i32/T))
    (match (advance (view/pack 41))
      ((None) false)
      ((Some item)
        (and (= (method view/Read read item) 42)
          (match (advance item) ((None) true) (_ false)))))))
(import std/pair)
(fn step [(n i32/T)] (maybe/T (pair/T i32/T i32/T))
  (variant _ Some (pair/make n (try/option (next n)))))
(test "the parent resolves the pair even when its alias is shadowed in the view"
  (match (method trail/Trail maybe-step (view/pack 41))
    ((Some entry)
      (and (= (get entry first) 41)
        (= (method view/Read read (get entry second)) 42)))
    (_ false)))
(import std/result)
(fn checked [(n i32/T)] (result/T (maybe/T (pair/T i32/T i32/T)) bool/T)
  (variant _ Ok (step n)))
(test "a shadowed result alias resolves in the declaring trait"
  (match (method trail/Trail try-step (view/pack 41))
    ((Ok (Some entry)) (= (method view/Read read (get entry second)) 42))
    (_ false)))
(import other :as o)
(impl c/Parse i32/T (maybe-parse next))
(impl c/Child i32/T)
(fn parser [] (-> i32/T (maybe/T i32/T)) (method/ref c/Child maybe-parse _))
(test "static result aliases resolve in the declaring trait"
  (let parse (parser)
    (= (maybe/value-or (parse 41) 0) 42)))`, {flag: 'wx'})
  function query(mode, ...args) {
    const result = spawnSync(launcher, [mode, '--compiler', compiler, client, ...args], {encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trimEnd()
  }
  assert.match(query('test'), /12 passed, 0 failed/)
  const factory = readFileSync(client, 'utf8').indexOf('maybe-parse _)')
  assert.ok(factory >= 0)
  assert.equal(query('type', '--offset', String(factory + 'maybe-parse '.length)), 'i32/T')
  assert.equal(query('definition', '--offset', String(factory)), join(cwd, 'api.dx') + ':7:15')
  assert.equal(query('type', '60', '32'),
    '(-> (view/Cursor i32/T) (result/T (maybe/T (pair/T i32/T (view/Cursor i32/T))) bool/T))')
  assert.equal(query('type', '51', '32'), '(-> (view/Cursor i32/T) (maybe/T (pair/T i32/T (view/Cursor i32/T))))')
  assert.equal(query('type', '41', '38'), '(-> (view/Cursor i32/T) (maybe/T (view/Cursor i32/T)))')
  assert.equal(query('definition', '41', '38'), join(cwd, 'trail.dx') + ':2:15')
  assert.equal(query('type', '7', '8'), '(c/Cursor i32/T)')
  assert.equal(query('type', '7', '29'), '(-> (c/Cursor i32/T) (c/Cursor i32/T))')
  assert.equal(query('definition', '7', '29'), join(cwd, 'api.dx') + ':1:14')
  assert.equal(query('type', '10', '8'), '(-> (c/Cursor i32/T))')
  assert.equal(query('type', '10', '36'), '(-> (c/Cursor i32/T))')
  assert.equal(query('definition', '10', '36'), join(cwd, 'api.dx') + ':1:14')
  assert.equal(query('type', '15', '8'), 'i32/T')
  assert.equal(query('type', '15', '42'), '(-> i32/T i32/T)')
  assert.equal(query('definition', '15', '42'), join(cwd, 'api.dx') + ':4:15')

  assert.equal(query('type', '18', '8'), '(-> i32/T i32/T)')
  assert.equal(query('type', '18', '34'), '(-> i32/T i32/T)')
  assert.equal(query('definition', '18', '34'), join(cwd, 'api.dx') + ':4:15')

  assert.equal(query('type', '21', '40'), 'i32/T')
  assert.equal(query('type', '21', '35'), '(-> i32/T i32/T)')
  assert.equal(query('definition', '21', '35'), join(cwd, 'api.dx') + ':1:14')
  assert.equal(query('type', '24', '37'), 'i32/T')
  assert.equal(query('type', '24', '32'), '(-> i32/T i32/T i32/T)')
  assert.equal(query('definition', '24', '32'), join(cwd, 'api.dx') + ':4:15')
  assert.equal(query('type', '28', '45'), '(-> i32/T)')
  assert.equal(query('type', '28', '50'), 'i32/T')
  assert.equal(query('definition', '28', '45'), join(cwd, 'api.dx') + ':5:14')

  function reject(name, source, diagnostic) {
    const file = join(cwd, name + '.dx')
    writeFileSync(file, source, {flag: 'wx'})
    const result = spawnSync(launcher, ['check', '--compiler', compiler, file], {encoding: 'utf8'})
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, diagnostic)
  }
  reject('receiver-annotation', `(import std/order)
(fn bad [] i32/T
  (let (f (-> _ bool/T i32/T)) (method/ref order/Ord min _)
    (f 42 17)))`, /:3:17: expected bool\/T in type argument, got i32\/T/)
  reject('receiver-static', `(trait Make (make [i32/T] Self :static))
(fn bad [] i32/T (apply (method/ref Make make _) 42))`,
    /method make requires i32\/T to implement Make/)
  reject('factory-no-context', `(trait Make (make [i32/T] Self :static))
(fn wrap [(n i32/T)] i32/T n)
(impl Make i32/T (make wrap))
(fn bad [] unit/T (let value (apply (method/ref Make make _) 42) ()))`,
    /cannot infer method receiver type/)
  reject('factory-wrong-wrapper', `(import api)
(import other :as o)
(fn bad [] (-> i32/T (o/T i32/T)) (method/ref api/Child maybe-parse _))`,
    /cannot infer method receiver type/)
  reject('factory-missing-result', `(import api)
(fn bad [] unit/T (let parse (method/ref api/Child maybe-parse _) ()))`,
    /cannot infer method receiver type/)
  reject('factory-conflicting-results', `(import std/pair)
(trait Make (make [] (pair/T Self Self) :static))
(fn twice [] (pair/T i32/T i32/T) (pair/make 1 2))
(impl Make i32/T (make twice))
(fn bad [] (-> (pair/T i32/T bool/T)) (method/ref Make make _))`,
    /function result expects .*bool\/T.*got .*i32\/T i32\/T/)
  reject('static-wrong-wrapper', `(import api)
(import other :as o)
(fn bad [] (o/T i32/T) (method/static api/Child maybe-parse _ 42))`,
    /cannot infer method receiver type/)
  reject('static-instance-hole', `(trait Step (step [Self] Self))
(fn bad [] i32/T (method/static Step step _ 42))`,
    /use method for a receiver method/)
  reject('factory-fixed-result', `(trait Make (make [i32/T] i32/T :static))
(fn bad [] (-> i32/T i32/T) (method/ref Make make _))`,
    /static method without Self in its result requires an explicit type/)
  reject('factory-arity', `(trait Make (make [i32/T] Self :static))
(fn bad [] i32/T (apply (method/ref Make make _)))`,
    /'apply' expects 1 argument, got 0/)
  reject('factory-argument', `(trait Make (make [i32/T] Self :static))
(fn wrap [(n i32/T)] i32/T n)
(impl Make i32/T (make wrap))
(fn bad [] i32/T (apply (method/ref Make make _) true))`,
    /argument 1 of 'apply' expects i32\/T, got bool\/T/)
  reject('receiver-unused', `(trait Step (step [Self] Self))
(fn bad [] unit/T (let advance (method/ref Step step _) ()))`,
    /cannot infer method receiver type/)
  reject('receiver-exit', `(trait Step (step [Self] Self))
(fn bad [] unit/T (apply (method/ref Step step _) (trap)))`,
    /cannot infer method receiver type/)
  reject('receiver-arity', `(trait Step (step [Self] Self))
(fn bad [] unit/T (apply (method/ref Step step _)))`,
    /'apply' expects 1 argument, got 0/)
  reject('receiver-bound', `(trait Step (step [Self] Self))
(fn bad [] i32/T (apply (method/ref Step step _) 42))`,
    /requires i32\/T to implement Step/)
  reject('receiver-conflict', `(import std/order)
(fn bad [] i32/T (apply (method/ref order/Ord min _) 42 false))`,
    /argument 2 of 'apply' expects i32\/T, got bool\/T/)
  reject('receiver-reuse', `(import std/order)
(fn bad [] bool/T
  (let smaller (method/ref order/Ord min _)
    (do (smaller 17 18) (smaller true false))))`,
    /argument 1 of 'smaller' expects i32\/T, got bool\/T/)
  reject('reference-arity', `(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] i32/T (apply (method/ref Keep keep T) x))`,
    /'apply' expects 2 arguments, got 1/)
  reject('reference-static', `(trait Zero (zero [] Self :static))
(fn (bad (T Zero)) [(x T)] T (apply (method/ref Zero zero T) x))`,
    /'apply' expects 0 arguments, got 1/)
  reject('reference-extra', `(trait Zero (zero [] Self :static))
(fn (bad (T Zero)) [] (-> T) (method/ref Zero zero T T))`,
    /'method\/ref' expects 3 arguments, got 4/)
  reject('reference-unresolved', `(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [] unit/T (do (method/ref Keep keep T) ()))`,
    /cannot infer method type argument 'A'/)
  reject('reference-missing', `(trait Keep (keep [Self] Self))
(fn bad [] (-> i32/T i32/T) (method/ref Keep keep i32/T))`,
    /requires i32\/T to implement Keep/)
  reject('reference-bound', `(trait Read (read [Self] i32/T))
(trait Convert ((convert (A Read)) [Self A] i32/T))
(fn (bad (T Convert)) [] (-> T bool/T i32/T) (method/ref Convert convert T))`,
    /'convert' requires bool\/T to implement Read/)
  reject('generic', `(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T (do (method/bind Keep keep x) ()))`,
    /:2:57: cannot infer method type argument 'A'/)
  reject('static', `(trait Make (make [] Self :static))
(fn (bad (T Make)) [(x T)] (-> T) (method/bind Make make x))`,
    /:2:53: use method\/static for a static method/)
  reject('extra', `(trait Keep (keep [Self] Self))
(fn (bad (T Keep)) [(x T)] (-> T) (method/bind Keep keep x x))`,
    /'method\/bind' expects 3 arguments, got 4/)
  reject('bounds', `(trait Read (value [Self] i32/T))
(trait Convert ((convert (A Read)) [Self A] i32/T))
(fn (bad (T Convert)) [(x T)] (-> bool/T i32/T) (method/bind Convert convert x))`,
    /:3:70: 'convert' requires bool\/T to implement Read/)
  reject('apply-bounds', `(trait Read (value [Self] i32/T))
(trait Convert ((convert (A Read)) [Self A] i32/T))
(fn (bad (T Convert)) [(x T)] i32/T (apply (method/bind Convert convert x) false))`,
    /:3:65: 'convert' requires bool\/T to implement Read/)
  reject('apply-static', `(trait Make (make [] Self :static))
(fn (bad (T Make)) [(x T)] T (apply (method/bind Make make x)))`,
    /:2:55: use method\/static for a static method/)
  reject('apply-arity', `(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] i32/T (apply (method/bind Keep keep x)))`,
    /:2:35: 'apply' expects 1 argument, got 0/)
  reject('apply-conflict', `(trait Choose ((choose A) [Self A A] A))
(fn (bad (T Choose)) [(x T)] i32/T (apply (method/bind Choose choose x) 1 false))`,
    /:2:75: argument 2 of 'apply' expects i32\/T, got bool\/T/)
  reject('local-conflict', `(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T
  (let save (method/bind Keep keep x) (do (save 42) (save true) ())))`,
    /:3:59: argument 1 of 'save' expects i32\/T, got bool\/T/)
  for (const [name, body] of [['unused', '()'], ['exit', '(do (save (trap)) ())']]) {
    reject(name, `(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T
  (let save (method/bind Keep keep x) ${body}))`,
      /:3:31: cannot infer method type argument 'A'/)
  }
  reject('local-annotation', `(trait First ((fst A B) [Self A B] A))
(fn (first A B) [(n i32/T) (a A) (b B)] A a)
(impl First i32/T (fst first))
(fn f [] bool/T
  (let (choose (-> bool/T _ i32/T)) (method/bind First fst 0)
    (do (choose true 9) true)))`,
    /:5:29: expected i32\/T in type argument, got bool\/T/)
  reject('hidden', `(trait/object Step :type Cursor :pack cursor (step [Self] Self))
(fn increment [(n i32/T)] i32/T (+ n 1))
(impl Step i32/T (step increment))
(fn leak [] i32/T (step (cursor 0)))`, /function result expects i32\/T, got Cursor/)
  reject('lookalike', `(import other :as option)
(import std/option :as actual)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T Self)))`,
    /Self is only allowed/)
  reject('optional-argument', `(import std/option)
(trait/object Step :type Cursor :pack cursor (next [Self (option/T Self)] Self))`,
    /Self is only allowed/)
  reject('hidden-error', `(import std/result)
(trait/object Step :type Cursor :pack cursor (next [Self] (result/T Self Self)))`,
    /Self is only allowed/)
  reject('nested-option', `(import std/option)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T (array/T Self))))`,
    /Self is only allowed/)
  reject('pair-lookalike', `(import std/option)
(import tuple :as pair)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T (pair/T i32/T Self))))`,
    /Self is only allowed/)
  for (const [name, type] of [
    ['error', '(result/T (option/T (pair/T i32/T Self)) Self)'],
    ['item', '(result/T (option/T (pair/T Self Self)) bool/T)'],
    ['wrapper', '(tuple/T (option/T (pair/T i32/T Self)) bool/T)'],
    ['nested', '(result/T (option/T Self) bool/T)'],
  ]) {
    reject('fallible-' + name, `(import std/option)
(import std/pair)
(import std/result)
(import tuple)
(trait/object Step :type Cursor :pack cursor (next [Self] ${type}))`, /Self is only allowed/)
  }
  for (const [name, payload] of [
    ['first', '(pair/T Self i32/T)'],
    ['both', '(pair/T Self Self)'],
    ['mutable', '(pair/T (array/T Self) Self)'],
  ]) {
    reject('step-' + name, `(import std/option)
(import std/pair)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T ${payload})))`,
      /Self is only allowed/)
  }
  for (const [name, method] of [
    ['argument', '(combine [Self Self] Self)'],
    ['nested', '(copies [Self] (array/T Self))'],
  ]) {
    reject(name, `(trait Base ${method})
(trait Child :extends Base)
(trait/view Packed :of Child :pack pack)`, /Self is only allowed as the first object method parameter.*successor in an optional pair/)
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
