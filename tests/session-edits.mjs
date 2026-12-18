import assert from 'node:assert/strict'
import {mkdirSync, rmSync, writeFileSync} from 'node:fs'

/** Partitions standalone checker revisions into independent command tests. */
export const standaloneEditGroups = {
  'check-edits': ['overlay', 'reuse', 'names', 'suggestions', 'propagation', 'growth', 'items', 'derivations', 'annotations'],
  // The callback suite also runs bindings, constructors, private results, indirect calls and exits.
  'callback-edits': ['callbacks'],
  'pattern-edits': ['patterns'],
  'project-edits': ['project'],
}

/** Exercises import changes and recovery against a fresh checker process. */
export async function checkImportEdits(file, dep, compare) {
  // Dropping an import makes its deleted file irrelevant in the same revision.
  writeFileSync(file, '(fn run [] i32/T 7)')
  rmSync(dep)
  await compare(true)
  await compare(true)
  writeFileSync(file, '(import dep :as d) (fn run [] i32/T (d/value))')
  await compare(false)
  writeFileSync(dep, '(fn value [] i32/T 42)', {flag: 'wx'})
  await compare(true)
  for (const edit of ['(fn value [] bool/T true)', '(', Buffer.from([0xff])]) {
    writeFileSync(dep, edit)
    await compare(false)
  }
  rmSync(dep)
  mkdirSync(dep)
  await compare(false)
  rmSync(dep, {recursive: true})
  await compare(false)
  writeFileSync(dep, '(fn value [] i32/T 43)', {flag: 'wx'})
  await compare(true)
}

/** Checks local callback queries as the body and imported signatures change. */
export async function checkCallbackEdits(file, dep, compare, request, checkType = async (position, type) => {
  assert.deepEqual(await request('type ' + position), {ok: true, type})
}) {
  // Changing just the body can introduce or remove independent specializations.
  for (const [body, type] of [
    ['(keep 42)', '(-> i32/T i32/T)'],
    ['(if (keep true) (keep 42) 0)', '(-> T0 T0)'],
    ['(if (keep true) (keep false) 0)', null],
    ['(do (keep "ok") (apply keep 42))', '(-> T0 T0)'],
    ['(do (keep 1) (keep 2) (let f (array/literal _ keep) 42))', '(-> i32/T i32/T)'],
  ]) {
    writeFileSync(file, `(fn answer [] i32/T
  (let keep (lambda [x] x)
    ${body}))`)
    await compare(type !== null, type ? undefined : `${file}:3:34: argument 3 of 'if' expects bool/T, got i32/T`)
    if (type) assert.deepEqual(await request('type 2 8'), {ok: true, type})
  }
  // Reusing the same specialization still records two separate source calls.
  for (const [body, type] of [
    ['(put 42 n 0)', '(-> i32/T (array/T i32/T) i32/T unit/T)'],
    ['(do (put 42 n 0) (apply put true b 0))', '(-> T0 (array/T T0) i32/T unit/T)'],
    ['(put true n 0)', null],
    ['(do (put true b 0) (put 1 n 0))', '(-> T0 (array/T T0) i32/T unit/T)'],
    ['(do (put 1 n 0) (put 2 n 0))', '(-> T0 (array/T T0) i32/T unit/T)'],
    ['(put true b 0)', '(-> bool/T (array/T bool/T) i32/T unit/T)'],
  ]) {
    writeFileSync(file, `(fn run [(n (array/T i32/T)) (b (array/T bool/T))] unit/T
  (let put (lambda [x (xs (array/T _)) i] (array/set xs i x))
    ${body}))`)
    await compare(type !== null, type ? undefined : `${file}:3:15: argument 2 of 'put' expects (array/T bool/T), got (array/T i32/T)`)
    if (type) assert.deepEqual(await request('type 2 8'), {ok: true, type})
  }
  // An unused generic body must still reject a bad specialization at the call.
  for (const [helper, calls, expected] of [
    ['both (lambda [a b] (array/literal _ b a b))', '(both x x) (both 42 true)', "29: argument 2 of 'both'"],
    ['copies (lambda [x n] (array/repeat x n))', '(copies x 1) (apply copies 42 true)', "39: argument 2 of 'copies'"],
  ]) {
    writeFileSync(file, `(fn (bad T) [(x T)] unit/T
  (let ${helper}
    (do ${calls} ())))`)
    const diagnostic = `${file}:3:${expected} expects i32/T, got bool/T`
    await compare(false, diagnostic)
  }
  for (const arg of ['(if flag 41 0)', '(if/likely flag (return 7) 41)', '(if/unlikely flag 41 (trap))',
    '(select 41 0 flag)', '(do () (let step 41 step))', '(let/* [(n 41) (saved n) (n false)] (do n saved))',
    '(match flag (true 41) (false 0))', '(if flag (let x (return 7) false) 41)', '(id (if flag 41 0))']) {
    for (const call of ['step', 'apply step']) {
      writeFileSync(file, `(fn (id A) [(x A)] A x)
(fn answer [(flag bool/T)] i32/T
  (let step (lambda [n] (+ n 1))
    (+ 0 (${call} ${arg}))))`)
      assert.deepEqual(await request('type 3 22'), {ok: true, type: 'i32/T'}, call + ' ' + arg)
    }
  }
  // A position on the selected parameter shares its variable with the result.
  writeFileSync(file, `(fn answer [] i32/T
  (let pick (lambda [x y] y)
    (if (pick 1 true) (pick 1 42) 0)))`)
  await compare(true)
  for (const [position, type] of [
    ['2 8', '(-> T0 T1 T1)'], ['2 22', 'T0'], ['2 24', 'T1'], ['2 27', 'T1'],
    ['3 10', '(-> i32/T bool/T bool/T)'], ['3 24', '(-> i32/T i32/T i32/T)'],
  ]) assert.deepEqual(await request('type ' + position), {ok: true, type})
  // The same callback occurs twice, so its input, output and seed share one type.
  const integer = '(-> (-> i32/T i32/T) i32/T i32/T)'
  const generic = '(-> (-> T0 T0) T0 T0)'
  for (const [body, type] of [
    ['(twice inc 40)', integer],
    ['(if (twice flip true) (twice inc 40) 0)', generic],
    ['(if (twice flip 0) (twice inc 40) 0)', null],
    ['(do (twice inc 1) (twice inc 40))', generic],
    ['(twice inc 40)', integer],
  ]) {
    writeFileSync(file, `(fn inc [(n i32/T)] i32/T (+ n 1))
(fn flip [(b bool/T)] bool/T (! b))
(fn answer [] i32/T
  (let twice (lambda [f x] (f (apply f x)))
    ${body}))`)
    await compare(type !== null, type ? undefined : `${file}:5:21: argument 2 of 'twice' expects bool/T, got i32/T`)
    if (!type) continue
    await checkType('4 8', type)
    const item = type === generic ? 'T0' : 'i32/T'
    for (const column of [23, 29, 38]) {
      await checkType('4 ' + column, `(-> ${item} ${item})`)
    }
    await checkType('4 40', item)
    const call = body.lastIndexOf('twice') + 5
    assert.deepEqual(await request('type 5 ' + call), {ok: true, type: integer})
  }
  // Alternate a generic target with a concrete function of the same name.
  // The wrapper source and its two calls stay unchanged.
  writeFileSync(file, `(import dep :as d)
(fn answer [] i32/T
  (let keep (lambda [x] (d/id x))
    (if (keep true) (keep 42) 0)))`)
  for (const param of ['A', null, 'B']) {
    writeFileSync(dep, param
      ? `(fn (id ${param}) [(value ${param})] ${param} value)`
      : '(fn id [(value bool/T)] bool/T value)')
    await compare(param !== null, param ? undefined : `${file}:4:27: argument 1 of 'keep' expects bool/T, got i32/T`)
    if (param) {
      assert.deepEqual(await request('type 3 8'), {ok: true, type: `(-> ${param} ${param})`})
      assert.deepEqual(await request('type 3 22'), {ok: true, type: param})
      assert.deepEqual(await request('type 4 22'), {ok: true, type: '(-> i32/T i32/T)'})
    }
  }
  // Changing only the forwarding order must refresh the local signature.
  writeFileSync(dep, '(fn (pick A B) [(a A) (b B)] A a)')
  for (const [args, type] of [
    ['x y', '(-> A B A)'],
    ['y x', '(-> B A A)'],
    ['x x', null],
    ['y x', '(-> B A A)'],
  ]) {
    writeFileSync(file, `(import dep :as d)
(fn answer [] unit/T
  (let pick (lambda [x y] (d/pick ${args}))
    (do (pick true 42) (apply pick 42 true) ())))`)
    await compare(type !== null, type ? undefined : `${file}:4:36: argument 1 of 'apply' expects bool/T, got i32/T`)
    if (type) assert.deepEqual(await request('type 3 8'), {ok: true, type})
  }
}
