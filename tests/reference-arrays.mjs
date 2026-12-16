import assert from 'node:assert/strict'

export function checkReferenceArrays(compile) {
  const load = (binary, imports) => new WebAssembly.Instance(new WebAssembly.Module(binary), imports).exports
  // Empty arrays force the check to use the declared element type alone.
  const types = [
    'eq/T', '(Nullable eq/T)', 'i31/T', '(Nullable i31/T)', 'arrayref', 'structref',
    'extern/T', '(Nullable extern/T)', 'exception', '(Nullable exception)', 'funcref', 'non-null-funcref',
    '(FnRef i32/T i32/T)', '(Nullable (FnRef i32/T i32/T))',
    '(FnRef bool/T i32/T)', '(FnRef i32/T bool/T)',
    '(FnRef (FnRef i32/T i32/T) i32/T)', '(FnRef (FnRef bool/T i32/T) i32/T)',
    '(array/T (Nullable (FnRef i32/T i32/T)))', '(Nullable (array/T (FnRef i32/T i32/T)))',
  ]
  const producer = load(compile(types.map((type, i) =>
    `(fn make${i} [] (array/T ${type}) (array/literal ${type}))`).join('\n')))
  const consumer = load(compile(types.map((type, i) => `
    (type/alias A${i} (array/T ${type}))
    (fn test${i} [(v eq/T)] bool/T (ref/test A${i} v))
    (fn cast${i} [(v eq/T)] A${i} (ref/cast A${i} v))
    (fn match${i} [(v eq/T)] bool/T (match v ((:is A${i} _) true) (_ false)))`).reverse().join('\n')))
  for (const [i, actual] of types.entries()) {
    const value = producer[`make${i}`]()
    for (const [j, expected] of types.entries()) {
      const label = `${actual} as ${expected}`
      assert.equal(consumer[`test${j}`](value), Number(i === j), label)
      assert.equal(consumer[`match${j}`](value), Number(i === j), label)
      if (i === j) assert.equal(consumer[`cast${j}`](value), value, label)
      else assert.throws(() => consumer[`cast${j}`](value), WebAssembly.RuntimeError, label)
    }
  }

  const p = load(compile(`
    (type/alias Step (FnRef i32/T i32/T))
    (type/alias Slot (Nullable Step))
    (fn slots [] (array/T Slot) (array/literal Slot (ref/null Step)))
    (fn read [(xs (array/T Slot))] Slot (array/get xs 0))
    (fn wrong [] (array/T (Nullable (FnRef bool/T i32/T)))
      (array/literal _ (ref/null (FnRef bool/T i32/T))))
    (fn objects [] (array/T (Nullable eq/T)) (array/literal _ (ref/null eq/T)))
    (fn object [(xs (array/T (Nullable eq/T)))] (Nullable eq/T) (array/get xs 0))`))
  const client = compile(`
    (type/alias Step (FnRef i32/T i32/T))
    (type/alias Slots (array/T (Nullable Step)))
    (import/fn slots "p" "slots" [] Slots)
    (import/fn read "p" "read" [Slots] (Nullable Step))
    (import/fn objects "p" "objects" [] (array/T (Nullable eq/T)))
    (fn increment [(x i32/T)] i32/T (+ x 1))
    (fn make [] Slots (slots))
    (fn install [(v eq/T)] i32/T
      (match v
        ((:is Slots xs)
          (do (array/set xs 0 (ref/nullable (ref/func increment)))
            (apply (ref/require-non-null (read xs)) 41)))
        (_ -1)))
    (fn store [(obj eq/T)] (array/T (Nullable eq/T))
      (let xs (objects)
        (do (array/set xs 0 (ref/nullable obj)) xs)))`)
  const api = load(client, {p})
  const slots = api.make()
  assert.equal(p.read(slots), null)
  assert.equal(api.install(slots), 42)
  assert.equal(p.read(slots), api.increment)
  assert.equal(api.install(p.wrong()), -1)
  assert.equal(p.object(api.store(slots)), slots)
  assert.throws(() => load(client, {p: {...p, slots: p.wrong}}), WebAssembly.LinkError)

  const typesForPair = `
    (import std/pair)
    (type/alias Step (FnRef i32/T i32/T))
    (type/alias Slots (array/T (Nullable Step)))
    (type/alias Flags (array/T bool/T))
    (type/alias Reply (pair/T Slots (Nullable Flags)))`
  const source = `${typesForPair}
    (fn/private fetch [(flags (Nullable Flags))] Reply
      (pair/make (array/literal (Nullable Step) (ref/null Step)) flags))
    (export/values "fetch" fetch)
    (fn echo [(xs Slots)] Slots xs)
    (fn read [(xs Slots)] (Nullable Step) (array/get xs 0))`
  const service = load(compile(source))
  const caller = compile(`${typesForPair}
    (import/values fetch "p" "fetch" [(Nullable Flags)] Reply)
    (import/fn echo "p" "echo" [Slots] Slots)
    (table calls funcref 2)
    (elements calls 0 [fetch echo])
    (fn flags [] Flags (array/literal bool/T true))
    (fn inc [(n i32/T)] i32/T (+ n 1))
    (fn/private direct [(flags (Nullable Flags))] Reply (fetch flags))
    (fn/private indirect [(flags (Nullable Flags))] Reply
      (table/call-values calls 0 [(Nullable Flags)] Reply flags))
    (fn/private update [(flags Flags)] (pair/T (Nullable Flags) Slots)
      (let/* [(reply (fetch (ref/nullable flags)))
        (xs (table/call calls 1 [Slots] Slots (get reply first)))]
        (do (array/set xs 0 (ref/nullable (ref/func inc)))
          (pair/make (get reply second) xs))))
    (export/values "direct" direct)
    (export/values "indirect" indirect)
    (export/values "update" update)`)
  const pair = load(caller, {p: service})
  const flags = pair.flags()
  for (const call of [pair.direct, pair.indirect]) {
    for (const input of [null, flags]) {
      const [xs, returned] = call(input)
      assert.equal(returned, input)
      assert.equal(service.read(xs), null)
    }
  }
  const [returned, xs] = pair.update(flags)
  assert.equal(returned, flags)
  assert.equal(service.read(xs), pair.inc)
  // Only the result changes.
  // A mismatch in either field must prevent linking.
  for (const result of [
    '(pair/T (array/T (Nullable (FnRef bool/T i32/T))) (Nullable Flags))',
    '(pair/T Slots (Nullable (array/T i32/T)))',
    '(pair/T (Nullable Slots) (Nullable Flags))',
  ]) {
    const {fetch} = load(compile(`${typesForPair}
      (fn/private mismatch [(flags (Nullable Flags))] ${result} (trap))
      (export/values "fetch" mismatch)`))
    assert.throws(() => load(caller, {p: {...service, fetch}}), WebAssembly.LinkError, result)
  }

  // A closure keeps its captured environment when the array crosses both a table and a module boundary.
  const callbacks = `
    (import std/pair)
    (type/alias Slots (array/T (-> i32/T i32/T)))
    (type/alias Reply (pair/T Slots (Nullable (array/T bool/T))))`
  const provider = load(compile(`${callbacks}
    (fn/private fetch [(xs Slots)] Reply
      (let n (apply (array/get xs 0) 2)
        (pair/make (array/literal _ (lambda [x] (+ n x))) (ref/null (array/T bool/T)))))
    (export/values "fetch" fetch)`))
  const receiver = load(compile(`${callbacks}
    (import/values fetch "p" "fetch" [Slots] Reply)
    (table calls funcref 1)
    (elements calls 0 [fetch])
    (fn run [(base i32/T)] i32/T
      (let/* [
        (xs (array/literal (-> i32/T i32/T) (lambda [x] (+ base x))))
        ([result flags] (table/call-values calls 0 [Slots] Reply xs))]
        (if (ref/is-null flags) (apply (array/get result 0) 3) (trap))))`), {p: provider})
  assert.equal(receiver.run(37), 42)
  assert.equal(receiver.run(-5), 0)

  // Only the outer pair is unpacked.
  // Its package record and enum fields stay intact.
  const nested = `
    (import std/option)
    (import std/pair)
    (type/alias Record (pair/T i32/T bool/T))
    (type/alias Choice (option/T Record))
    (type/alias Both (pair/T Record Choice))`
  const owner = load(compile(`${nested}
    (fn make [] Record (pair/make 42 true))
    (fn/private wrap [(x Record)] Both (pair/make x (variant Choice Some x)))
    (export/values "wrap" wrap)`))
  const user = load(compile(`${nested}
    (import/values wrap "p" "wrap" [Record] Both)
    (table t funcref 1)
    (elements t 0 [wrap])
    (fn/private use [(x Record)] Both (table/call-values t 0 [Record] Both x))
    (export/values "use" use)
    (fn unwrap [(c Choice)] Record (match c ((Some x) x) ((None) (trap))))`), {p: owner})
  const record = owner.make()
  const [copy, choice] = user.use(record)
  assert.equal(copy, record)
  assert.equal(user.unwrap(choice), record)
}
