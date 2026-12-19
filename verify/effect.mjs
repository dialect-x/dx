// Checks host access through callbacks, static trait methods and structural derivations.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {parseArgs} from 'node:util'
import {bootstrapJobs} from '../tests/bootstrap-worker.mjs'
import {runMutants} from './effect-mutant.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'
import {localCompiler} from '../tools/local-compiler.mjs'
import {compilerSession} from '../tools/standalone-session.mjs'
import {compilerArgs, sourceDiagnostic, sourceLayout} from '../tools/standalone.mjs'

const {values: {compiler, adapter, mutate, model, jobs}} = parseArgs({options: {
  compiler: {type: 'string'}, adapter: {type: 'string'}, mutate: {type: 'boolean'}, model: {type: 'string', multiple: true}, jobs: {type: 'string'},
}})
const concurrency = jobs === undefined ? bootstrapJobs() : Number(jobs)
if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('Expected --jobs to be a positive integer')
if (adapter !== undefined && (!adapter || compiler !== undefined)) {
  throw new Error('Choose either --adapter SEED.wasm or --compiler COMMAND.wasm')
}
const targets = ['local', 'read']
const edges = [null]
for (const next of [0, 1]) {
  for (const arg of ['callback', ...targets]) edges.push({next, arg})
}
const helpers = [false, true].flatMap(invoke => edges.map(edge => ({invoke, edge})))

// There are four possible (helper, callback) states.
// After four visits execution has stopped or it must revisit a deterministic state.
function hostPath(program, entry, target) {
  const path = ['root']
  for (let depth = 0; depth < 4; depth++) {
    const {invoke, edge} = program[entry]
    path.push('f' + entry)
    if (invoke && target === 'read') return [...path, 'read']
    if (!edge) break
    entry = edge.next
    if (edge.arg !== 'callback') target = edge.arg
  }
  return null
}

function callbacks(program, entry, target) {
  return [
    '(import/fn read "env" "read" [] i32/T)',
    '(fn local [] i32/T 0)',
    ...program.map(({invoke, edge}, index) => {
      const tail = edge ? `(f${edge.next} ${edge.arg})` : '0'
      const body = invoke ? `(do (callback) ${tail})` : tail
      return `(fn f${index} [(callback (-> i32/T))] i32/T ${body})`
    }),
    `(fn root [] i32/T :effects [] (f${entry} ${target}))`,
  ].join('\n')
}

// Encode the same state machine with type arguments selecting the implementation.
function methods(program, entry, target, nested = false) {
  const type = name => nested ? `(array/T (array/T ${name}))` : name
  const types = {local: type('i32/T'), read: type('bool/T'), callback: 'A'}
  return [
    '(import/fn read "env" "read" [] i32/T)',
    '(fn local [] i32/T 0)',
    '(trait Source (value [] i32/T :static))',
    `(impl Source ${types.local} (value local))`,
    `(impl Source ${types.read} (value read))`,
    ...program.map(({invoke, edge}, index) => {
      const tail = edge ? `((f${edge.next} ${types[edge.arg]}))` : '0'
      const body = invoke ? `(do (method/static Source value A) ${tail})` : tail
      return `(fn (f${index} (A Source)) [] i32/T ${body})`
    }),
    `(fn root [] i32/T :effects [] ((f${entry} ${types[target]})))`,
  ].join('\n')
}

function* recursiveCases(source) {
  if (source === methods) {
    // Both receivers start with two array constructors and share a shallow specialization key.
    for (const arg of targets) {
      const program = [{invoke: true, edge: {next: 0, arg}}, {invoke: false, edge: null}]
      const path = hostPath(program, 0, 'local')
      yield {text: methods(program, 0, 'local', true), expected: path !== null, path}
    }
  }
  for (const a of helpers) for (const b of helpers) {
    for (const entry of [0, 1]) for (const target of targets) {
      const program = [a, b]
      const path = hostPath(program, entry, target)
      yield {text: source(program, entry, target), expected: path !== null, path}
    }
  }
}

// Follow the two argument values independently of the spelling order of the calls.
// Each round either preserves the pair or swaps it, so two rounds suffice.
function forwardedPath(first, second, invoked, swaps) {
  const path = ['root']
  for (let step = 0; step < 4; step++) {
    const helper = step % 2
    path.push('f' + helper)
    const calls = invoked >> (2 * helper)
    if (((calls & 1) && first === 'read') || ((calls & 2) && second === 'read')) {
      return [...path, 'read']
    }
    if (swaps & (1 << helper)) [first, second] = [second, first]
  }
  return null
}

// Give only one argument a host effect at a time to identify each abstract dependency.
function forwardedType(invoked, swaps) {
  const slots = []
  const parameters = [0, 1].map(i => {
    const args = i === 0 ? ['read', 'local'] : ['local', 'read']
    if (!forwardedPath(...args, invoked, swaps)) return '(-> i32/T)'
    const row = `(row ${i})`
    slots.push(row)
    return `(-> i32/T :effects [${row}])`
  })
  const effects = ` :effects [${slots.join(' ')}]`
  return `(-> ${parameters.join(' ')} i32/T${effects})`
}

function* forwarding() {
  function call(name, first, second, reverse) {
    const args = reverse ? `:g ${second} :f ${first}` : `:f ${first} :g ${second}`
    return `(${name} ${args})`
  }
  for (const first of targets) for (const second of targets) {
    for (let invoked = 0; invoked < 16; invoked++) for (let swaps = 0; swaps < 4; swaps++) {
      const path = forwardedPath(first, second, invoked, swaps)
      const helperType = forwardedType(invoked, swaps)
      for (let order = 0; order < 8; order++) {
        const functions = [0, 1].map(i => {
          const args = swaps & (1 << i) ? ['g', 'f'] : ['f', 'g']
          const next = call('f' + (1 - i), ...args, order & (1 << i))
          const body = ['f', 'g'].filter((_, j) => invoked & (1 << (2 * i + j))).map(f => `(${f})`)
          body.push(next)
          return `(fn f${i} [(f (-> i32/T)) (g (-> i32/T))] i32/T (do ${body.join(' ')}))`
        })
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 0)
${functions.join('\n')}
(fn root [] i32/T :effects [] ${call('f0', first, second, order & 4)})`
        yield {text, helperType, expected: path !== null, path}
      }
    }
  }
}

// The array and its element identities stay fixed while the selected index changes.
function* indexCalls(route, aliases = false) {
  for (const kind of ['named', 'lambda', 'native']) {
    const type = kind === 'native' ? '(FnRef i32/T)' : '(-> i32/T)'
    const wrap = name => kind === 'native' ? `(ref/func ${name})`
      : kind === 'lambda' ? `(lambda [] (${name}))` : name
    const params = `[(xs (immutable-array/T ${type})) (key i32/T) (extra i32/T)]`
    const lookup = array => aliases
      ? `(let copy key (let key copy (apply (immutable-array/get ${array} key))))`
      : `(apply (immutable-array/get ${array} key))`
    const body = lookup('xs')
    for (const left of targets) for (const right of targets) {
      for (const keys of [['0'], ['1'], ['0', '1'], ['1', '0'], ['0', 'i'], ['(do (read) i)']]) {
        const invokeAt = key => route === 'captured' ? `(pick ${key})` : `(${route} items ${key} 0)`
        const calls = keys.map(key => aliases ? `(let slot ${key} ${invokeAt('slot')})` : invokeAt(key))
        const invoke = calls.length === 1 ? calls[0] : `(do ${calls.join(' ')})`
        const result = route === 'captured'
          ? `(let pick (lambda [(key i32/T)] ${lookup('items')}) ${invoke})`
          : route === 'pick' ? `(let pick (lambda ${params} ${body}) ${invoke})` : invoke
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn run ${params} i32/T ${body})
(fn relay ${params} i32/T (run :key key :extra extra :xs xs))
(fn root [(i i32/T)] i32/T :effects []
  (let items (immutable-array/literal ${type} ${wrap(left)} ${wrap(right)}) ${result}))`
        const runs = [0, 1].map(input => {
          const chosen = keys.map(key => [left, right][key === '0' || key === '1' ? Number(key) : input])
          const calls = chosen.filter(name => name === 'read').length + keys.filter(key => key.startsWith('(')).length
          return {input, calls, result: chosen.at(-1) === 'read' ? 7 : 42}
        })
        const witness = runs.find(run => run.calls)
        const via = route === 'captured' || route === 'pick' || keys[0].startsWith('(') ? [] : route === 'run' ? ['run'] : ['relay', 'run']
        yield {text, runs, expected: !!witness, input: witness?.input, path: witness ? ['root', ...via, 'read'] : null}
      }
    }
  }
}

function* indexAliases() {
  yield* indexCalls('run', true)
  yield* indexCalls('captured', true)
}

function* helperIndices() {
  yield* indexCalls('run')
  yield* indexCalls('relay')
}

function* lambdaIndices() {
  yield* indexCalls('captured')
  yield* indexCalls('pick')
}

// Vary both tables independently so losing either branch changes the expected host access.
function* indexChoices() {
  const tables = targets.flatMap(a => targets.map(b => [a, b]))
  for (const left of tables) for (const right of tables) {
    for (const key of [0, 1]) for (const setup of [false, true]) {
      const flag = setup ? '(do (read) (= i 0))' : '(= i 0)'
      for (const choice of [`(if ${flag} a b)`, `(select a b ${flag})`, `(match i (_ :when ${flag} a) (_ b))`]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [(i i32/T)] i32/T :effects []
  (let/* [
    (xs (immutable-array/literal (-> i32/T) ${left.join(' ')}))
    (ys (immutable-array/literal (-> i32/T) ${right.join(' ')}))
    (a (lambda [(k i32/T)] (apply (immutable-array/get xs k))))
    (b (lambda [(k i32/T)] (apply (immutable-array/get ys k))))
    (pick ${choice})]
    (pick ${key})))`
        const runs = [left, right].map((table, input) => {
          const read = table[key] === 'read'
          return {input, calls: Number(setup) + Number(read), result: read ? 7 : 42}
        })
        const witness = runs.find(run => run.calls)
        yield {text, runs, expected: !!witness, input: witness?.input, path: witness ? ['root', 'read'] : null}
      }
    }
  }
}

// Reuse the same array across calls so an index-blind factory cache can mask a reachable import.
function* safeLookup() {
  for (const kind of ['named', 'lambda', 'native']) {
    const type = kind === 'native' ? '(FnRef i32/T)' : '(-> i32/T)'
    const wrap = name => kind === 'native' ? `(ref/func ${name})`
      : kind === 'lambda' ? `(lambda [] (${name}))` : name
    for (const left of targets) for (const right of targets) {
      for (const lookup of ['fixed/maybe-get', 'lookup', 'relay']) {
        const invoke = key => `(match (${lookup} items ${key}) ((Some f) (apply f)) ((None) -1))`
        for (const indices of [['0'], ['1'], ['-1'], ['2'], ['i'], ['(do (read) i)'], ['0', '1'], ['2', 'i']]) {
          const calls = indices.map(invoke)
          const body = calls.length === 1 ? calls[0] : `(do ${calls.join(' ')})`
          const text = `(import std/immutable-array :as fixed)
(import std/option)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn (lookup A) [(xs (fixed/T A)) (key i32/T)] (option/T A)
  (if (i32/less-unsigned key (fixed/length xs)) (variant _ Some (fixed/get xs key)) (variant _ None)))
(fn (relay B) [(xs (fixed/T B)) (key i32/T)] (option/T B) (lookup xs key))
(fn root [(i i32/T)] i32/T :effects []
  (let items (fixed/literal ${type} ${wrap(left)} ${wrap(right)}) ${body}))`
          const runs = [-1, 0, 1, 2].map(input => {
            let calls = 0, result
            for (const key of indices) {
              if (key.startsWith('(')) calls++
              const target = [left, right][key === 'i' || key.startsWith('(') ? input : Number(key)]
              if (target === 'read') calls++
              result = target === 'read' ? 7 : target === 'local' ? 42 : -1
            }
            return {input, calls, result}
          })
          const witness = runs.find(run => run.calls)
          yield {text, runs, expected: !!witness, input: witness?.input, path: witness ? ['root', 'read'] : null}
        }
      }
    }
  }
}

// Evaluate a repeated initializer once even when the array is empty or discarded.
function* repeatedCallbacks() {
  for (const kind of ['named', 'native', 'lambda']) {
    const wrap = name => kind === 'native' ? `(ref/func ${name})`
      : kind === 'lambda' ? `(lambda [] (${name}))` : name
    const type = kind === 'native' ? '(FnRef i32/T)' : '(-> i32/T)'
    for (const name of targets) for (const eager of [false, true]) {
      const value = eager ? `(do (read) ${wrap(name)})` : wrap(name)
      for (const length of ['0', '3', '(+ i 3)', '(do (read) 3)']) {
        const repeat = `(immutable-array/repeat ${value} ${length})`
        const literal = `(immutable-array/literal ${type} ${wrap('local')} ${wrap('local')})`
        for (const mode of length === '0' ? ['discard'] : ['discard', 'constant', 'dynamic', 'branch']) {
          const array = mode === 'branch' ? `(if (= i 0) ${literal} ${repeat})` : repeat
          const result = mode === 'discard' ? '42' : `(apply (immutable-array/get items ${mode === 'dynamic' ? 'i' : '1'}))`
          const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [(i i32/T)] i32/T :effects [] (let items ${array} ${result}))`
          const runs = [0, 1].map(input => {
            const built = mode !== 'branch' || input === 1
            const invoked = built && mode !== 'discard' && name === 'read'
            const setup = built ? Number(eager) + Number(length.includes('read')) : 0
            return {input, calls: setup + Number(invoked), result: invoked ? 7 : 42}
          })
          const witness = runs.find(run => run.calls)
          yield {text, runs, expected: !!witness, input: witness?.input, path: witness ? ['root', 'read'] : null, bound: []}
        }
      }
    }
  }
}

// Evaluate both initializers and the index before invoking exactly one stored callback.
function* immutableCallbacks() {
  for (const kind of ['named', 'native', 'lambda']) {
    const type = kind === 'native' ? '(FnRef i32/T)' : '(-> i32/T)'
    const element = name => {
      const target = name === 'eager' ? 'local' : name
      const value = kind === 'native' ? `(ref/func ${target})`
        : kind === 'lambda' ? `(lambda [] (${target}))` : target
      return name === 'eager' ? `(do (read) ${value})` : value
    }
    for (const left of [...targets, 'eager']) for (const right of [...targets, 'eager']) {
      const items = [left, right]
      const eager = items.filter(name => name === 'eager').length
      const literal = `(immutable-array/literal ${type} ${items.map(element).join(' ')})`
      for (const index of ['i', '0', '1', '(do (read) i)']) {
        const runs = [0, 1].map(input => {
          const read = items[index === '0' || index === '1' ? Number(index) : input] === 'read'
          return {input, calls: eager + Number(index.startsWith('(')) + Number(read), result: read ? 7 : 42}
        })
        const expected = runs.some(run => run.calls)
        for (const route of ['literal', 'alias', 'factory', 'parameter']) {
          const select = source => `(apply (immutable-array/get ${source} ${index}))`
          const body = route === 'literal' ? select(literal) : route === 'alias'
            ? `(let items ${literal} (let copy items ${select('copy')}))`
            : route === 'factory' ? select('(make)') : `(invoke ${literal} i)`
          const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn make [] (immutable-array/T ${type}) ${literal})
(fn invoke [(items (immutable-array/T ${type})) (i i32/T)] i32/T ${select('items')})
(fn root [(i i32/T)] i32/T :effects [] ${body})`
          const via = route === 'factory' && eager && !index.startsWith('(') && runs.every(run => run.calls === eager)
            ? 'make' : route === 'parameter' && !eager ? 'invoke' : null
          const path = expected ? ['root', ...(via ? [via] : []), 'read'] : null
          yield {text, runs, path, expected, input: runs[0].calls ? 0 : 1, bound: [], via: via ? via + ' -> ' : ''}
        }
      }
    }
  }
}

// A read in an initializer always runs, even when the other field supplies the callback.
function* fields() {
  const values = ['read', 'local', 'eager']
  for (const native of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const call = native ? '(apply f)' : '(f)'
    const reference = name => native ? `(ref/func ${name})` : name
    const value = name => name === 'eager' ? `(do (read) ${reference('local')})` : reference(name)
    for (const first of values) for (const second of values) {
      for (const field of ['first', 'second']) for (const reversed of [false, true]) {
        const inputs = reversed
          ? `{second ${value(second)} first ${value(first)}}`
          : `${value(first)} ${value(second)}`
        const selected = field === 'first' ? first : second
        const calls = [first, second].filter(name => name === 'eager').length + Number(selected === 'read')
        for (const alias of [false, true]) {
          const record = `(new Hooks ${inputs})`
          const bindings = alias
            ? `(hooks ${record}) (other hooks) (f (get other ${field}))`
            : `(f (get ${record} ${field}))`
          const text = `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(first ${type}) (second ${type})])
(fn local [] i32/T 42)
(fn root [] i32/T :effects []
  (let/* [
    ${bindings}]
    ${call}))`
          yield {text, expected: calls > 0, path: calls ? ['root', 'read'] : null,
            calls, result: selected === 'read' ? 7 : 42}
        }
      }
    }
  }
}

// Only the chosen position can call the host.
// Replay without the helper bound to witness the effect even when the checker rejects the program.
function* indexedGrants() {
  for (const allowed of [[0], [1], [2], [0, 2], [2, 0], [2, 1, 0]]) {
    const slot = allowed.map(i => `(call (immutable-array/get xs ${i}))`).join(' ')
    for (const i of [0, 1, 2, 3]) for (const deferred of [false, true]) {
      const items = [0, 1, 2, 3].map(j => j === i ? 'read' : 'local').join(' ')
      const call = `(apply (immutable-array/get xs ${i}))`
      const invoke = `(helper (immutable-array/literal (-> i32/T) ${items}))`
      const program = grant => `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn helper [(xs (immutable-array/T (-> i32/T)))]
  ${deferred ? `(-> i32/T${grant}) (lambda [] ${call})` : `i32/T${grant} ${call}`})
(fn root [] i32/T ${deferred ? `(apply ${invoke})` : invoke})`
      yield {text: program(` :effects [${slot}]`), expected: !allowed.includes(i), slot,
        replay: program(''), calls: 1, result: 7}
    }
  }
}

// Check a symbolic slot against concrete callers, including a deferred invocation.
function* indexedInputs() {
  for (const kind of ['->', 'FnRef']) for (const boxed of [false, true]) {
    const type = `(immutable-array/T (${kind} i32/T))`
    const ref = name => kind === '->' ? name : `(ref/func ${name})`
    for (const i of [0, 1]) for (const deferred of [false, true]) {
      const get = input => `(immutable-array/get ${boxed ? `(get ${input} items)` : input} ${i})`
      const call = `(apply ${get('xs')})`
      const row = `:effects [(row ${get('0')})]`
      const output = deferred ? `(-> i32/T ${row}) :effects []` : `i32/T ${row}`
      const helperType = `(-> ${boxed ? 'Box' : type} ${output})`
      const reports = {helper: deferred ? '(effects)' :
        `(effects\n  (callback "xs"${boxed ? ' "items"' : ''} (index ${i}) (path "helper")))`}
      for (const left of ['read', 'local']) for (const right of targets) {
        const items = `(immutable-array/literal (${kind} i32/T) ${ref(left)} ${ref(right)})`
        const invoke = `(helper ${boxed ? `(new Box ${items})` : items})`
        const program = grant => `(import/fn read "env" "read" [] i32/T)
(struct Box [(items ${type})])
(fn helper [(xs ${boxed ? 'Box' : type})] ${deferred ? `(-> i32/T${grant}) (lambda [] ${call})` : `i32/T${grant} ${call}`})
(fn local [] i32/T 42)
(fn root [] i32/T :effects [] ${deferred ? `(apply ${invoke})` : invoke})`
        const calls = Number([left, right][i] === 'read')
        const path = deferred ? ['root', 'read'] : ['root', 'helper', 'read']
        const example = {expected: !!calls, path: calls ? path : null, reports, helperType, calls, result: calls ? 7 : 42}
        yield {...example, text: program('')}
        yield {...example, text: program(` :effects [(call ${get('xs')})]`), sameAsPrevious: true}
      }
    }
  }
}

// A helper can permit both fields while invoking just one.
// Its abstract proof must not cover a concrete caller that supplies a host callback.
function* projections() {
  for (const native of [false, true]) for (const field of ['run', 'other']) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const reports = {helper: `(effects\n  (callback "h" "${field}" (path "helper")))`}
    for (const both of [true, false]) for (const alias of [false, true]) {
      const bound = both ? '(call (get h run)) (call (get h other))' : `(call (get h ${field}))`
      const call = alias ? `(let copy h (apply (get copy ${field})))` : `(apply (get h ${field}))`
      for (const run of targets) for (const other of targets) {
        const calls = Number((field === 'run' ? run : other) === 'read')
        for (const reversed of [false, true]) for (const named of [false, true]) {
          const fields = reversed ? `{other ${ref(other)} run ${ref(run)}}` : `${ref(run)} ${ref(other)}`
          const hooks = `(new Hooks ${fields})`
          const args = named ? `:offset 1 :h ${hooks}` : `${hooks} 1`
          const text = `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run ${type}) (other ${type})])
(fn local [] i32/T 42)
(fn helper [(h Hooks) (offset i32/T)] i32/T :effects [${bound}]
  (+ offset ${call}))
(fn root [] i32/T :effects [] (helper ${args}))`
          yield {text, expected: calls > 0, path: calls ? ['root', 'helper', 'read'] : null,
            reports, calls, result: calls ? 8 : 43}
        }
      }
    }
  }
}

function* compareFieldContracts(example, grant) {
  const infer = text => text.replace(` :effects [${grant}]`, '')
  const replay = infer(example.replay)
  yield {...example, reports: {helper: '(effects)'}, text: infer(example.text), replay, unbounded: replay}
  yield {...example, reports: {helper: '(effects)'}, sameAsPrevious: true}
}

function* inferredFields() {
  for (const kind of ['->', 'FnRef']) for (const nested of [false, true]) {
    const ref = name => kind === '->' ? name : `(ref/func ${name})`
    const type = nested ? 'Outer' : 'Box'
    // Exercise a missed import before a spurious one when field identity is erased.
    for (const key of ['run', 'other']) for (const left of ['read', 'local']) for (const right of targets) {
      const field = nested ? `(get (get box inner) ${key})` : `(get box ${key})`
      const value = `(new Box ${ref(left)} ${ref(right)})`
      const calls = Number((key === 'run' ? left : right) === 'read')
      const path = calls ? ['root', 'read'] : null
      const grant = `(call ${field})`
      for (const form of ['direct', 'lambda', 'copy']) {
        const output = form === 'direct' ? kind : '->'
        const body = form === 'direct' ? field : form === 'lambda' ? `(lambda [] (apply ${field}))`
          : `(lambda [] (let copy box (apply ${field.replace('box', 'copy')})))`
        const program = bound => `(import/fn read "env" "read" [] i32/T)
(struct Box [(run (${kind} i32/T)) (other (${kind} i32/T))])
(struct Outer [(inner Box)])
(fn local [] i32/T 42)
(fn helper [(box ${type})] (${output} i32/T :effects [${grant}]) :effects [] ${body})
(fn root [] i32/T${bound} (apply (helper ${nested ? `(new Outer ${value})` : value})))`
        const replay = program('')
        const queries = [['5 5', `(-> ${type} (${output} i32/T :effects [(row ${field.replace('box', '0')})]) :effects [])`]]
        yield* compareFieldContracts({text: program(' :effects []'), expected: !!calls, path, queries, calls,
          result: calls ? 7 : 42, replay, unbounded: replay, bound: [], via: ''}, grant)
      }
    }
  }
  yield* delayedFields(true)
}

// Check delayed field reads against the host calls reached by both runtime branches.
function* delayedFields(inferred = false) {
  for (const kind of ['->', 'FnRef']) for (const nested of [false, true]) {
    const ref = name => kind === '->' ? name : `(ref/func ${name})`
    const field = nested ? '(get (get box inner) task)' : '(get box task)'
    const type = nested ? 'Outer' : 'Box'
    for (const tag of ['Ok', 'Err']) for (const yes of ['read', 'local']) for (const no of ['read', 'local']) {
      const value = `(new Box (if flag (variant _ Ok ${ref(yes)}) (variant _ Err ${ref(no)})))`
      const runs = [no, yes].map((name, input) => {
        const active = input === Number(tag === 'Ok')
        return {input, calls: Number(active && name === 'read'), result: !active ? 0 : name === 'read' ? 7 : 42}
      })
      const expected = runs.some(run => run.calls)
      const path = expected ? ['root', 'read'] : null
      const program = (grant, bound) => `(import std/result)
(import/fn read "env" "read" [] i32/T)
(struct Box [(task (result/T (${kind} i32/T) (${kind} i32/T)))])
(struct Outer [(inner Box)])
(fn local [] i32/T 42)
(fn helper [(box ${type})] (-> i32/T :effects [(call ${field} ${grant})]) :effects []
  (lambda [] (match ${field} ((Ok f) ${tag === 'Ok' ? '(apply f)' : '0'}) ((Err g) ${tag === 'Err' ? '(apply g)' : '0'}))))
(fn root [(flag bool/T)] i32/T${bound}
  (apply (helper ${nested ? `(new Outer ${value})` : value})))`
      const replay = program(tag, '')
      const queries = [['6 5', `(-> ${type} (-> i32/T :effects [(row ${field.replace('box', '0')} ${tag})]) :effects [])`]]
      const common = {runs, input: Number(tag === 'Ok'), path, queries, replay, unbounded: replay}
      if (inferred) {
        yield* compareFieldContracts({...common, text: program(tag, ' :effects []'), expected, bound: [], via: ''},
          `(call ${field} ${tag})`)
        continue
      }
      const other = tag === 'Ok' ? 'Err' : 'Ok'
      yield {...common, text: program(other, ''), expected: true, slot: `(call ${field} ${other})`}
      yield {...common, text: program(tag, ' :effects []'), expected, slot: null, bound: [], via: ''}
    }
  }
}

// Compare one case and both orders of complementary grants against the same calls.
function* resultFieldCases() {
  yield* resultFieldPaths(true)
}

function* resultFieldPaths(caseGrants = false) {
  // Start the mutation replay with a reachable host call in either case.
  const candidates = caseGrants ? [...targets].reverse() : targets
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  // Check both absent layers and a mixed callback pair before the direct results.
  for (const [ok, err, optional] of [['->', 'FnRef', true], ['->', '->'], ['->', 'FnRef'], ['FnRef', '->'], ['FnRef', 'FnRef']]) {
    const result = `(result/T (${ok} i32/T) (${err} i32/T))`
    const task = optional ? `(option/T (option/T ${result}))` : result
    const arm = pattern => optional ? `(Some (Some ${pattern}))` : pattern
    for (const nested of [false, true]) for (const pattern of [false, true]) {
      const fields = nested ? '"inner" "task"' : '"task"'
      const field = nested ? '(get (get box inner) task)' : '(get box task)'
      const source = nested ? '(get box inner)' : 'box'
      const tag = nested ? 'Outer' : 'Box'
      for (const mask of [1, 2, 3]) for (const success of candidates) for (const failure of candidates) {
        const cases = [mask & 2 && 'Err', mask & 1 && 'Ok'].filter(Boolean)
        const rows = cases.map(name => `(callback "box" ${fields} (case "${name}") (path "helper"))`)
        const reports = {helper: `(effects\n  ${rows.join('\n  ')})`}
        const match = `(match ${pattern ? 'task' : field} (${arm('(Ok f)')} ${mask & 1 ? '(apply f)' : '0'}) (${arm('(Err g)')} ${mask & 2 ? '(apply g)' : '0'})${optional ? ' (_ 0)' : ''})`
        const body = pattern ? `(match ${source} ({task task} ${match}))` : match
        const choice = `(if ${optional ? '(= flag 1)' : 'flag'} (variant _ Ok ${ref(ok, success)}) (variant _ Err ${ref(err, failure)}))`
        const selected = optional
          ? `(if (= flag 2) (variant _ None) (variant _ Some (if (= flag 3) (variant _ None) (variant _ Some ${choice}))))`
          : choice
        const value = `(new Box ${selected})`
        const text = `(import std/result)${optional ? ' (import std/option)' : ''}
(import/fn read "env" "read" [] i32/T)
(struct Box [(task ${task})])
(struct Outer [(inner Box)])
(fn local [] i32/T 42)
(fn helper [(box ${tag})] i32/T :effects [(call ${field})]
  ${body})
(fn root [(flag ${optional ? 'i32/T' : 'bool/T'})] i32/T :effects []
  (helper ${nested ? `(new Outer ${value})` : value}))`
        const runs = [failure, success].map((name, input) => {
          const called = mask & (input ? 1 : 2)
          return {input, calls: Number(!!called && name === 'read'), result: !called ? 0 : name === 'read' ? 7 : 42}
        })
        if (optional) runs.push({input: 2, calls: 0, result: 0}, {input: 3, calls: 0, result: 0})
        const expected = runs.some(run => run.calls)
        const path = expected ? ['root', 'helper', 'read'] : null
        if (caseGrants) {
          const whole = `(call ${field})`
          const replay = text.replace(' :effects []', '')
          const grant = name => `(call ${field} ${name})`
          for (const names of [['Ok'], ['Err'], ['Ok', 'Err'], ['Err', 'Ok']]) {
            const missing = cases.find(name => !names.includes(name))
            const permission = names.map(grant).join(' ')
            const checked = (missing ? replay : text).replace(whole, permission)
            const valid = missing ? replay : replay.replace(whole, permission)
            yield {text: checked, expected: !!missing || expected, reports, path, runs, replay: valid, unbounded: valid,
              slot: missing ? permission : null, input: missing ? Number(missing === 'Ok') : runs[1].calls,
              sameAsPrevious: names.length === 2 && names[0] === 'Err'}
          }
        } else yield {text, expected, reports, path, runs, input: runs[1].calls}
      }
    }
  }
}

// Both parents lead to the same leaf declaration.
// A cached visit must distinguish their positions even after the children exchange places.
function* paths() {
  for (const native of [false, true]) for (const field of ['left', 'right']) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const reports = {helper: `(effects\n  (callback "h" "${field}" "run" (path "helper")))`}
    const permit = key => `(call (get (get h ${key}) run))`
    for (const both of [false, true]) for (const alias of [false, true]) {
      const bound = both ? `${permit('left')} ${permit('right')}` : permit(field)
      const call = alias ? `(let child (get h ${field}) (apply (get child run)))` : `(apply (get (get h ${field}) run))`
      for (const left of targets) for (const right of targets) for (const swap of [false, true]) {
        const next = swap ? '(new Hooks (get h right) (get h left))' : 'h'
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Hook [(run ${type})])
(struct Hooks [(left Hook) (right Hook)])
(fn local [] i32/T 42)
(fn helper [(h Hooks)] i32/T :effects [${bound}]
  ${call})
(fn root [] i32/T :effects []
  (let h (new Hooks {right (new Hook ${ref(right)}) left (new Hook ${ref(left)})})
    (+ (* 2 (helper h)) (helper ${next}))))`
        const first = field === 'left' ? left : right
        const second = swap ? (field === 'left' ? right : left) : first
        const calls = Number(first === 'read') + Number(second === 'read')
        const result = 2 * (first === 'read' ? 7 : 42) + (second === 'read' ? 7 : 42)
        yield {text, expected: calls > 0, path: calls ? ['root', 'helper', 'read'] : null,
          reports, calls, result}
      }
    }
  }
}

// One recursive edge visits every permutation reachable under the chosen swap.
// Weight the first result to distinguish the two invocation orders at runtime.
function* records() {
  yield* recordCases(false)
}

function* nested() {
  yield* recordCases(true)
}

function* recordCases(boxed) {
  yield* rotations(boxed, '(fn via [(h Hooks)] i32/T (let alias h (invoke alias)))', '(via h)')
  yield* rotations(boxed,
    '(fn (via A) [(h A) (f (-> A i32/T))] i32/T :effects [(call f)] (let alias h (f alias)))',
    '(via h invoke)')
}

function* rotations(boxed, helper, use) {
  for (const native of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const call = native ? '(apply f)' : '(f)'
    const ref = name => native ? `(ref/func ${name})` : name
    const value = name => boxed ? `(new Box ${ref(name)})` : ref(name)
    const fieldType = boxed ? 'Box' : type
    const select = field => boxed ? `(get (get h ${field}) run)` : `(get h ${field})`
    for (const first of targets) for (const second of targets) {
      for (const reversed of [false, true]) for (const swap of [false, true]) {
        const args = reversed
          ? `{second ${value(second)} first ${value(first)}}`
          : `${value(first)} ${value(second)}`
        const next = swap ? '(new Hooks (get h second) (get h first))' : 'h'
        for (const field of ['first', 'second']) {
          const reports = {invoke: boxed
            ? `(effects\n  (callback "h" "${field}" "run" (path "invoke")))`
            : `(effects\n  (callback "h" "${field}" (path "invoke")))`}
          const text = `(import/fn read "env" "read" [] i32/T)
${boxed ? `(struct Box [(run ${type})])\n` : ''}(struct Hooks [(first ${fieldType}) (second ${fieldType})])
(fn local [] i32/T 42)
(fn invoke [(h Hooks)] i32/T (let f ${select(field)} ${call}))
${helper}
(fn rotate [(h Hooks) (n i32/T)] i32/T
  (let x ${use}
    (if (= n 0) x (+ (* 2 x) (rotate ${next} (- n 1))))))
(fn root [] i32/T :effects [] (rotate (new Hooks ${args}) 1))`
          const before = field === 'first' ? first : second
          const after = swap ? (field === 'first' ? second : first) : before
          const calls = Number(before === 'read') + Number(after === 'read')
          const result = 2 * (before === 'read' ? 7 : 42) + (after === 'read' ? 7 : 42)
          const prefix = before === 'read' ? ['root', 'rotate'] : ['root', 'rotate', 'rotate']
          const path = calls ? [...prefix, 'via', 'invoke', 'read'] : null
          yield {text, expected: calls > 0, path, calls, result, reports}
        }
      }
    }
  }
}

// Distinct arguments reveal exactly when the receiver and its selected callback run.
function* computedReceivers() {
  for (const kind of ['->', 'FnRef']) for (const mode of ['inside', 'saved', 'outside']) {
    for (const setup of [false, true]) for (const host of [true, false]) for (const count of [0, 1, 2]) {
      // Keep a known call in the union so dropping the field cannot trigger the conservative fallback.
      const receiver = setup ? '(do (read 1 2) box)' : '(do (local 1 2) box)'
      const outside = mode === 'outside'
      const field = `(get ${receiver} run)`
      const body = outside ? field : mode === 'inside'
        ? `(lambda [] (apply ${field} 3 4))`
        : `(lambda [] (let saved ${receiver} (apply (get saved run) 3 4)))`
      const callback = host ? 'read' : 'local'
      const value = kind === '->' ? callback : `(ref/func ${callback})`
      const invoke = outside ? '(apply job 3 4)' : '(job)'
      const text = `(import/fn read "env" "read" [i32/T i32/T] i32/T)
(struct Box [(run (${kind} i32/T i32/T i32/T))])
(fn local [(x i32/T) (y i32/T)] i32/T (+ x y))
(fn make [(box Box)] ${outside ? `(${kind} i32/T i32/T i32/T)` : '(-> i32/T)'} ${body})
(fn root [] i32/T :effects []
  (let job (make (new Box ${value})) ${count === 0 ? '0' : count === 1 ? invoke : `(do ${invoke} ${invoke})`}))`
      const steps = outside && setup ? [[1, 2]] : []
      for (let i = 0; i < count; i++) {
        if (!outside && setup) steps.push([1, 2])
        if (host) steps.push([3, 4])
      }
      const path = !steps.length ? null : outside && !(host && count) ? ['root', 'make', 'read'] : ['root', 'read']
      yield {text, path, expected: !!path, runs: [{steps, calls: steps.length, result: !count ? 0 : host ? 8 : 7}]}
    }
  }
}

// Replace either the record or its callback through an alias before invoking the original.
function* mutable() {
  for (const native of [false, true]) for (const outer of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    for (const initial of targets) for (const replacement of ['read', 'local']) {
      const update = outer
        ? `(set alias hooks (new Hooks ${ref(replacement)}))`
        : `(set (get alias hooks) run ${ref(replacement)})`
      const field = '(get (get w hooks) run)'
      const program = (resultType, body, saved, use) => `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(${outer ? '' : 'mut '}run ${type})])
(struct Wrapper [(${outer ? 'mut ' : ''}hooks Hooks)])
(fn local [] i32/T 42)
(fn invoke [(w Wrapper)] ${resultType} ${body})
(fn root [] i32/T :effects []
  (let/* [
    (w (new Wrapper (new Hooks ${ref(initial)})))
    (alias w)${saved ? '\n    (saved (invoke w))' : ''}]
    (do ${update} ${use})))`
      const text = program('i32/T', `(apply ${field})`, false, '(invoke w)')
      yield {text, expected: true, unresolved: true, path: ['root', 'invoke'],
        calls: Number(replacement === 'read'), result: replacement === 'read' ? 7 : 42}
      // Copying the field saves the old callback while capturing the receiver observes the write.
      for (const copy of [false, true]) for (const invoke of [false, true]) {
        const resultType = copy ? type : '(-> i32/T)'
        const factory = copy ? field : `(lambda [] (apply ${field}))`
        const text = program(resultType, factory, true, invoke ? '(apply saved)' : '0')
        const calls = Number(invoke && (copy ? initial : replacement) === 'read')
        yield {text, expected: invoke, unresolved: invoke, path: invoke ? ['root'] : null,
          reports: {invoke: '(effects)'}, calls, result: !invoke ? 0 : calls ? 7 : 42}
      }
    }
  }
}

// Keep the collision witnesses runnable through the normal effects command.
function boundedFixture(name) {
  const file = `tests/fixtures/${name}.dx`
  const unbounded = readFileSync(file, 'utf8')
  const header = '(fn root [(flag bool/T)] i32/T'
  assert.equal(unbounded.split(header).length, 2, file)
  return unbounded.replace(header, header + ' :effects []')
}

// Only the constructor changes between visits, so forgetting the case can hide the second call.
// Separate the callbacks with an integer to distinguish payload indices from callback ordinals.
function* payloads() {
  const collision = boundedFixture('case-collision')
  const reverse = collision.replace('(+ (invoke safe) (invoke host))', '(+ (invoke host) (invoke safe))')
  assert.notEqual(collision, reverse)
  for (const text of [collision, reverse]) {
    yield {text, expected: true, path: ['root', 'invoke', 'read'],
      runs: [{input: 0, calls: 1, result: 49}, {input: 1, calls: 1, result: 49}]}
  }
  for (const native of [false, true]) for (const boxed of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const subject = boxed ? '(get arg convert)' : 'arg'
    for (const guarded of [false, true]) {
      const action = guarded ? ':when (= (apply f) 7) 7' : '(apply f)'
      for (const a of targets) for (const b of targets) {
        const use = tag => {
          const expr = `(variant Convert ${tag} ${ref(a)} 0 ${ref(b)})`
          return `(invoke ${boxed ? `(new Spec ${expr})` : expr})`
        }
        const cases = ['First', 'Second']
        for (const first of cases) for (const second of cases) {
          const text = `(import/fn read "env" "read" [] i32/T)
(enum Convert (First ${type} i32/T ${type}) (Second ${type} i32/T ${type}))
(struct Spec [(convert Convert)])
(fn local [] i32/T 42)
(fn invoke [(arg ${boxed ? 'Spec' : 'Convert'})] i32/T
  (match ${subject}
    ((First f _ _) ${action})
    ((Second _ _ f) ${action})${guarded ? '\n    (_ 42)' : ''}))
(fn root [] i32/T :effects []
  (+ (* 2 ${use(first)}) ${use(second)}))`
          const selected = tag => tag === 'First' ? a : b
          const calls = Number(selected(first) === 'read') + Number(selected(second) === 'read')
          const result = 2 * (selected(first) === 'read' ? 7 : 42) + (selected(second) === 'read' ? 7 : 42)
          yield {text, expected: calls > 0, path: calls ? ['root', 'invoke', 'read'] : null, calls, result}
        }
      }
    }
  }
}

// Both cases carry the same record but bind a different field under the same name.
// Vary the field order independently of the order used by each pattern.
function* patterns() {
  yield* patternCases(false)
}

function* alternatives() {
  yield {text: boundedFixture('alternative-target'), expected: true, path: ['root', 'invoke', 'read'],
    runs: [{input: 0, calls: 1, result: 7}, {input: 1, calls: 0, result: 42}]}
  yield* patternCases(true)
}

function* patternCases(combined) {
  for (const native of [false, true]) for (const guarded of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const action = guarded ? ':when (= (apply f) 7) 7' : '(apply f)'
    const firstArm = '(First _ {right _ left f})'
    const secondArm = '(Second _ {right f left _})'
    const arms = combined
      ? `((:or ${firstArm} ${secondArm}) ${action})`
      : `(${firstArm} ${action})\n    (${secondArm} ${action})`
    for (const left of ['read', 'local']) for (const right of targets) {
      for (const reversed of [false, true]) {
        const inputs = reversed
          ? `{right ${ref(right)} left ${ref(left)}}`
          : `${ref(left)} ${ref(right)}`
        const use = tag => `(invoke (variant Convert ${tag} 0 (new Hooks ${inputs})))`
        const cases = {First: left, Second: right}
        for (const first of Object.keys(cases)) for (const second of Object.keys(cases)) {
          const text = `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(left ${type}) (right ${type})])
(enum Convert (First i32/T Hooks) (Second i32/T Hooks))
(fn local [] i32/T 42)
(fn invoke [(choice Convert)] i32/T
  (match choice
    ${arms}${guarded ? '\n    (_ 42)' : ''}))
(fn root [] i32/T :effects []
  (+ (* 2 ${use(first)}) ${use(second)}))`
          const calls = Number(cases[first] === 'read') + Number(cases[second] === 'read')
          const result = 2 * (cases[first] === 'read' ? 7 : 42) + (cases[second] === 'read' ? 7 : 42)
          yield {text, expected: calls > 0, path: calls ? ['root', 'invoke', 'read'] : null, calls, result}
        }
      }
    }
  }
}

// Check both executions even though the bound must cover their union.
function* branches() {
  yield* branchCases(false)
}

function* arms() {
  yield* branchCases(true)
}

function* branchCases(guarded) {
  for (const native of [false, true]) for (const wrapped of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const branch = (left, right, reversed) => {
      const fields = reversed ? `{right ${ref(right)} left ${ref(left)}}` : `${ref(left)} ${ref(right)}`
      const record = `(new Hooks ${fields})`
      return wrapped ? `(variant Action Use 0 ${record})` : record
    }
    for (const field of ['left', 'right']) for (const reversed of [false, true]) {
      const helper = wrapped
        ? `(enum Action (Use i32/T Hooks))
(fn invoke [(action Action)] i32/T
  (match action ((Use _ {${field} f}) (apply f))))`
        : `(fn invoke [(hooks Hooks)] i32/T (apply (get hooks ${field})))`
      for (const a of targets) for (const b of targets) for (const c of targets) for (const d of targets) {
        const yes = branch(a, b, reversed)
        const no = branch(c, d, !reversed)
        const choice = guarded ? `(match flag (_ :when flag ${yes}) (_ ${no}))` : `(if flag ${yes} ${no})`
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(left ${type}) (right ${type})])
(fn local [] i32/T 42)
${helper}
(fn root [(flag bool/T)] i32/T :effects []
  (invoke ${choice}))`
        const selected = field === 'left' ? [c, a] : [d, b]
        const runs = selected.map((target, input) =>
          ({input, calls: Number(target === 'read'), result: target === 'read' ? 7 : 42}))
        const input = selected.indexOf('read')
        const expected = input !== -1
        yield {text, expected, path: expected ? ['root', 'invoke', 'read'] : null, input, runs}
      }
    }
  }
}

// Each constructor carries the opposite callback in the slot selected by the other case.
// Repeat a payload case in the fallback to exercise joins after another tag has appeared.
function* tags() {
  for (const native of [false, true]) for (const combined of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const arms = combined
      ? '((:or (First f _) (Second _ f)) (apply f))'
      : '((First f _) (apply f))\n    ((Second _ f) (apply f))'
    const choices = [{tag: 'Skip', expr: '(variant Action Skip)', calls: 0, result: 0}]
    for (const tag of ['First', 'Second']) for (const target of targets) {
      const other = target === 'read' ? 'local' : 'read'
      const args = tag === 'First' ? [target, other] : [other, target]
      const expr = `(variant Action ${tag} ${args.map(ref).join(' ')})`
      choices.push({tag, expr, calls: Number(target === 'read'), result: target === 'read' ? 7 : 42})
    }
    for (const a of choices) for (const b of choices) {
      if (a.tag === b.tag) continue
      const repeat = a.tag === 'Skip' ? b.tag : a.tag
      for (const c of [null, ...choices.filter(item => item.tag === repeat)]) {
        const choice = c
          ? `(match n (0 ${a.expr}) (_ :when (= n 1) ${b.expr}) (_ ${c.expr}))`
          : `(if (= n 0) ${a.expr} ${b.expr})`
        const text = `(import/fn read "env" "read" [] i32/T)
(enum Action (First ${type} ${type}) (Second ${type} ${type}) (Skip))
(fn local [] i32/T 42)
(fn invoke [(action Action)] i32/T
  (match action
    ${arms}
    ((Skip) 0)))
(fn root [(n i32/T)] i32/T :effects []
  (invoke ${choice}))`
        const runs = (c ? [a, b, c] : [a, b]).map(({calls, result}, input) => ({input, calls, result}))
        const input = runs.findIndex(run => run.calls > 0)
        const expected = input !== -1
        yield {text, expected, path: expected ? ['root', 'invoke', 'read'] : null, input, runs}
      }
    }
  }
}

// Compare binding the callback in the pattern with reading it from a shared record binder.
// The two cases put the record in different slots and initialize its fields in opposite orders.
function* whole() {
  for (const native of [false, true]) for (const field of ['left', 'right']) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const choices = [{tag: 'Skip', expr: '(variant Action Skip)', calls: 0, result: 0}]
    for (const tag of ['First', 'Second']) for (const target of targets) {
      const other = target === 'read' ? 'local' : 'read'
      const [left, right] = field === 'left' ? [target, other] : [other, target]
      const args = tag === 'First'
        ? `(new Hooks ${ref(left)} ${ref(right)}) 0`
        : `0 (new Hooks {right ${ref(right)} left ${ref(left)}})`
      choices.push({tag, expr: `(variant Action ${tag} ${args})`, calls: Number(target === 'read'), result: target === 'read' ? 7 : 42})
    }
    for (const [i, a] of choices.entries()) for (const b of choices.slice(i + 1)) {
      if (a.tag === b.tag) continue
      const runs = [a, b].map(({calls, result}, input) => ({input, calls, result}))
      const input = runs.findIndex(run => run.calls > 0)
      const expected = input !== -1
      for (const guarded of [false, true]) for (const direct of [true, false]) {
        const binding = direct ? `{${field} f}` : 'hooks'
        const call = direct ? '(apply f)' : `(apply (get hooks ${field}))`
        const action = guarded ? `:when (= ${call} 42) 42` : call
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(left ${type}) (right ${type})])
(enum Action (First Hooks i32/T) (Second i32/T Hooks) (Skip))
(fn local [] i32/T 42)
(fn invoke [(action Action)] i32/T
  (match action
    ((:or (First ${binding} _) (Second _ ${binding})) ${action})
    ((Skip) 0)${guarded ? '\n    (_ 7)' : ''}))
(fn root [(flag bool/T)] i32/T :effects []
  (invoke (if flag ${b.expr} ${a.expr})))`
        yield {text, expected, path: expected ? ['root', 'invoke', 'read'] : null, input, runs}
      }
    }
  }
}

// Visit the same helper first with a complete value and then with a partial one.
// Even when the known part is identical, the second visit may reach the host.
function* partial() {
  yield {text: boundedFixture('partial-collision'), expected: true, unresolved: true, path: ['root', 'choose', 'invoke'],
    runs: [{input: 0, calls: 1, result: 49}, {input: 1, calls: 0, result: 84}]}
  for (const native of [false, true]) for (const variant of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const decl = variant ? `(enum Task (Run ${type}) (Skip))` : `(struct Task [(run ${type})])`
    const invoke = variant ? '(match task ((Run f) (apply f)) ((Skip) 42))' : '(apply (get task run))'
    const known = variant ? '(variant Task Skip)' : `(new Task ${ref('local')})`
    for (const reversed of [false, true]) for (const target of ['read', 'local']) {
      const other = variant ? `(variant Task Run ${ref(target)})` : `(new Task ${ref(target)})`
      const first = reversed ? 'Second' : 'First'
      const second = reversed ? 'First' : 'Second'
      const text = `(import/fn read "env" "read" [] i32/T)
${decl}
(struct Box [(mut task Task)])
(enum Action (First Task) (Second Task))
(fn local [] i32/T 42)
(fn invoke [(task Task)] i32/T ${invoke})
(fn choose [(x Action)] i32/T
  (match x ((:or (First t) (Second t)) (invoke t))))
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    (known ${known})
    (box (new Box ${other}))]
    (+ (invoke known)
      (choose
        (if flag
          (variant Action ${first} known)
          (variant Action ${second} (get box task)))))))`
      const calls = Number(target === 'read')
      yield {text, expected: true, unresolved: true, path: ['root', 'choose', 'invoke'],
        runs: [{input: 0, calls, result: calls ? 49 : 84}, {input: 1, calls: 0, result: 84}]}
    }
  }
}

// Admission depends on every possible target, even when the helper ignores the callback.
function* contracts() {
  for (const used of [true, false]) for (const name of targets) {
    for (const value of [name, `(keep ${name})`, `(let alias ${name} alias)`,
      `(lambda [] (${name}))`, `(wrap ${name})`, `(if false ${name} local)`]) {
      for (const apply of [false, true]) {
        const call = apply ? `(apply use ${value})` : `(use :f ${value})`
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn (keep A) [(x A)] A x)
(fn wrap [(g (-> i32/T))] (-> i32/T) (lambda [] (g)))
(fn/private use [(f (-> i32/T :effects []))] i32/T ${used ? '(f)' : '0'})
(fn root [] i32/T ${call})`
        const expected = name === 'read'
        const calls = Number(used && expected && !value.startsWith('(if'))
        yield {text, expected, calls, result: used ? (calls ? 7 : 42) : 0}
      }
    }
  }
}

// A helper parameter limits which arguments the receiving function may supply.
function* higher() {
  for (const strict of [true, false]) for (const apply of [false, true]) {
    for (const capture of [false, true]) for (const name of targets) {
      for (const value of [name, `(keep ${name})`, `(lambda [] (${name}))`]) {
        const call = `(${apply ? 'apply ' : ''}k ${value})`
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn (keep A) [(x A)] A x)
(fn/private invoke [(f (-> i32/T${strict ? ' :effects []' : ''}))] i32/T (f))
(fn/private pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T
  ${capture ? `(let run (lambda [] ${call}) (run))` : call})
(fn root [] i32/T (pass invoke))`
        const expected = name === 'read'
        yield {text, replay: expected ? text.replaceAll(' :effects []', '') : text, expected, slot: 'k',
          calls: Number(expected), result: expected ? 7 : 42}
      }
    }
  }
}

// Count evaluation separately from invoking the resulting callback.
function* eager() {
  const values = ['local', 'read', 'prepare']
  for (const native of [false, true]) for (const strict of [true, false]) {
    const ref = name => native ? `(ref/func ${name})` : name
    const value = name => name === 'prepare' ? `(do (read) ${ref('local')})` : ref(name)
    for (const left of values) for (const right of values) {
      for (const test of [false, true]) for (const call of [true, false]) {
        const flag = test ? '(do (read) flag)' : 'flag'
        const choice = strict ? `(select ${value(left)} ${value(right)} ${flag})`
          : `(if ${flag} ${value(left)} ${value(right)})`
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [(flag bool/T)] i32/T :effects []
  ${call ? `(apply ${choice})` : `(do ${choice} 0)`})`
        const runs = [right, left].map((name, input) => {
          const evaluated = strict ? [left, right] : [name]
          const calls = Number(test) + evaluated.filter(item => item === 'prepare').length
            + Number(call && name === 'read')
          return {input, calls, result: call ? (name === 'read' ? 7 : 42) : 0}
        })
        const expected = runs.some(run => run.calls > 0)
        yield {text, runs, expected, input: Number(runs[0].calls === 0),
          replay: expected ? text.replace(' :effects []', '') : text, path: expected ? ['root', 'read'] : null}
      }
    }
  }
}

// The helper can access the host even though its argument must be independent.
function* selection() {
  const names = ['invoke', 'loose', 'host']
  for (const left of names) for (const right of names) {
    for (const choice of [`(if flag ${left} ${right})`, `(select ${left} ${right} flag)`, `(if/let true flag ${left} ${right})`,
      `(do 0 (if flag ${left} ${right}))`, `(let alias ${left} (if flag alias ${right}))`,
      `(let/* [(a ${left}) (b ${right})] (select a b flag))`,
      `(match flag (true ${left}) (false ${right}))`, `(match flag (_ :when flag ${left}) (_ ${right}))`]) {
      for (const apply of [false, true]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn/private invoke [(f (-> i32/T :effects []))] i32/T (f))
(fn/private loose [(f (-> i32/T))] i32/T (+ 1 (f)))
(fn/private host [(f (-> i32/T :effects []))] i32/T (read))
(fn/private pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T (k local))
(fn root [(flag bool/T)] i32/T :effects [] (${apply ? 'apply ' : ''}pass ${choice}))`
        const expected = left === 'host' || right === 'host'
        const runs = [right, left].map((name, input) =>
          ({input, calls: Number(name === 'host'), result: name === 'host' ? 7 : name === 'loose' ? 43 : 42}))
        const unbounded = text.replace(' :effects [] (', ' (')
        yield {text, expected, runs, input: Number(left === 'host'), unbounded,
          replay: expected ? unbounded : text, path: expected ? ['root', 'pass', 'host', 'read'] : null}
      }
    }
  }
}

// The aliases name one declaration but impose requirements on opposite slots.
function* aliases() {
  const strict = '(-> i32/T :effects [])'
  const plain = '(-> i32/T)'
  for (const reversed of [false, true]) for (const apply of [false, true]) {
    for (const a of targets) for (const b of targets) for (const c of targets) for (const d of targets) {
      const invoke = (alias, x, y) => `(${apply ? 'apply ' : ''}${alias} ${x} ${y})`
      const first = reversed ? 'right' : 'left'
      const second = reversed ? 'left' : 'right'
      const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn/private pair [(f (-> i32/T)) (g (-> i32/T))] i32/T (+ (* 2 (f)) (g)))
(fn root [] i32/T
  (let/* [
    ((left (-> ${strict} ${plain} i32/T)) pair)
    ((right (-> ${plain} ${strict} i32/T)) pair)
    (alias ${first})]
    (+ (* 4 ${invoke('alias', a, b)}) ${invoke(second, c, d)})))`
      const violation = (side, x, y) => side === 'left' ? x === 'read' && 'f' : y === 'read' && 'g'
      const slot = violation(first, a, b) || violation(second, c, d)
      const values = [a, b, c, d]
      const result = values.reduce((total, name) => total * 2 + (name === 'read' ? 7 : 42), 0)
      yield {text, replay: slot ? text.replaceAll(' :effects []', '') : text, expected: Boolean(slot), slot, result, calls: values.filter(name => name === 'read').length}
    }
  }
}

// Construction always ticks once, even when the consumer drops the returned callback.
function* producers() {
  yield* producerCases(false)
}

function* nativeProducers() {
  yield* producerCases(true)
}

function* producerCases(native) {
  for (const bound of [[], ['read']]) for (const early of [true, false]) {
    for (const indirect of [true, false]) for (const used of [true, false]) {
      for (const left of ['local', 'read', 'tick']) for (const right of ['local', 'read', 'tick']) {
        const clause = ` :effects [${bound.join(' ')}]`
        const wrap = name => {
          const value = native ? `(ref/func ${name})` : name
          if (!indirect) return value
          return native ? `(let g ${value} g)` : `(let g ${value} (lambda [] (return (g))))`
        }
        const invoke = native ? '(apply f)' : '(f)'
        const yes = early ? `(return ${wrap(left)})` : wrap(left)
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn/private make [(flag bool/T)] (${native ? 'FnRef' : '->'} i32/T${clause}) :effects [tick]
  (do (tick) (if flag ${yes} ${wrap(right)})))
(fn root [(flag bool/T)] i32/T (let f (make flag) ${used ? invoke : '0'}))`
        const denied = [left, right].filter(name => name !== 'local' && !bound.includes(name))
        const expected = denied.length > 0
        const runs = [right, left].map((name, input) => ({
          input, calls: Number(used && name === 'read'), ticks: 1 + Number(used && name === 'tick'),
          result: used ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0,
        }))
        const example = {text, expected, bound, denied, runs, input: Number(denied.includes(left)),
          replay: expected ? text.replace(clause, '').replace(' :effects [tick]', '') : text}
        yield example
        const arrow = native ? 'FnRef' : '->'
        const alias = code => code.replace(`(${arrow} i32/T${clause})`, '(Hook i32/T)') +
          `\n(type/alias (Hook A) (${arrow} A${clause}))`
        const shared = alias(text)
        yield {...example, text: shared, sameAsPrevious: true,
          replay: expected ? shared.replace(clause, '').replace(' :effects [tick]', '') : shared}
      }
    }
  }
}

// The imported factory stays checked when replaying rejected forwarding functions.
function* boundedResultFactories() {
  for (const tag of ['Err', 'Ok']) for (const kind of ['->', 'FnRef']) for (const name of ['tick', 'read']) {
    const other = tag === 'Err' ? 'Ok' : 'Err'
    const base = [tag.toLowerCase(), kind === '->' ? 'closure' : 'native', name].join('-')
    const wrap = host => {
      const item = `(${kind} i32/T :effects [${host}])`
      return tag === 'Err' ? `(r/T i32/T ${item})` : `(r/T ${item} i32/T)`
    }
    const callback = kind === '->' ? `(lambda [] (${name}))` : `(ref/func ${name})`
    const code = `(fn ${base} [(flag bool/T)] ${wrap(name)} :effects []
  (if flag (return (variant _ ${tag} ${callback})) (variant _ ${other} 5)))`
    yield {tag, other, name, base, type: wrap('factory/read'), code}
  }
}

function* factoryLibrary() {
  yield '(import std/result :as r)'
  yield '(import/fn read "env" "read" [] i32/T)'
  yield '(import/fn tick "env" "tick" [] i32/T)'
  for (const {code} of boundedResultFactories()) yield code
}

// Each result case owns one host grant, including when an early exit supplies the error.
function* pairedProducers() {
  const callback = (kind, name) => kind === '->' ? `(lambda [] (${name}))` : `(ref/func ${name})`
  for (const left of ['->', 'FnRef']) for (const right of ['->', 'FnRef']) {
    const type = `(r/T (${left} i32/T :effects [read]) (${right} i32/T :effects [tick]))`
    for (const [yes, no] of [['read', 'read'], ['tick', 'tick'], ['read', 'tick']]) {
      const ok = `(variant _ Ok ${callback(left, yes)})`
      const error = callback(right, no)
      const err = `(variant _ Err ${error})`
      const option = '(if flag (variant (o/T i32/T) Some 1) (variant _ None))'
      const source = '(if flag (variant (r/T i32/T i32/T) Ok 1) (variant _ Err 0))'
      const paths = [
        `(if flag ${ok} ${err})`,
        `(if flag (return ${ok}) ${err})`,
        `(do (try/option ${option} :error ${error}) ${ok})`,
        `(do (try/result ${source} :map-error (lambda [n] ${error})) ${ok})`,
      ]
      for (const body of paths) for (const used of [true, false]) for (const alias of [false, true]) {
        const consume = used ? '(match (make flag) ((Ok f) (apply f)) ((Err g) (apply g)))' : '(do (make flag) 0)'
        const text = `(import std/result :as r)
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn make [(flag bool/T)] ${alias ? 'Task' : type} ${body})
(fn root [(flag bool/T)] i32/T ${consume})` + (alias ? `\n(type/alias Task ${type})` : '')
        const expected = yes === no
        const runs = [0, 1].map(input => {
          const read = (input ? yes : no) === 'read'
          return {input, calls: Number(used && read), ticks: Number(used && !read), result: !used ? 0 : read ? 7 : 11}
        })
        yield {text, expected, runs, input: Number(yes === 'tick'), bound: [yes === 'tick' ? 'read' : 'tick'],
          denied: [yes], sameAsPrevious: alias,
          replay: expected ? text.replace(' :effects [read]', '').replace(' :effects [tick]', '') : text,
          reports: {make: '(effects)'},
          report: expected ? undefined : used
            ? '(effects\n  (import/fn "env" "read" (path "root" "read"))\n  (import/fn "env" "tick" (path "root" "tick")))'
            : '(effects)',
          queries: expected ? undefined : [['5 5', `(-> bool/T ${type} :effects [])`]]}
      }
    }
  }
}

function* resultProducers() {
  for (const {tag, other, name, base, type} of boundedResultFactories()) {
    const call = `(factory/${base} flag)`
    const paths = [
      `(variant _ Ok (try/result ${call}))`,
      `(variant _ Ok (try/result ${call} :map-error (lambda [e] e)))`,
      `(if flag (return ${call}) (variant _ ${other} 5))`,
      call,
    ]
    for (const body of paths) for (const used of [true, false]) for (const alias of [false, true]) {
      const consume = used ? `(match (make flag) ((${tag} f) (apply f)) ((${other} n) n))` : '(do (make flag) 0)'
      const text = `(import factory)
(import std/result :as r)
(fn make [(flag bool/T)] ${alias ? 'Task' : type} ${body})
(fn root [(flag bool/T)] i32/T ${consume})` + (alias ? `\n(type/alias Task ${type})` : '')
      const expected = name === 'tick'
      const runs = [0, 1].map(input => {
        const active = used && Boolean(input)
        return {input, calls: Number(active && !expected), ticks: Number(active && expected),
          result: !used ? 0 : !active ? 5 : expected ? 11 : 7}
      })
      yield {text, expected, runs, input: 1, bound: ['factory/read'], denied: ['tick'], sameAsPrevious: alias,
        replay: expected ? text.replace(' :effects [factory/read]', '') : text,
        path: expected ? undefined : used ? ['root', 'factory/read'] : null,
        reports: {make: '(effects)'},
        queries: expected ? undefined : [['3 5', `(-> bool/T ${type} :effects [])`]]}
    }
  }
}

// Only the present branch can invoke a callback, but both branches construct the option.
function* optionalProducers() {
  for (const bound of [[], ['read']]) for (const native of [false, true]) {
    const clause = ` :effects [${bound.join(' ')}]`
    const type = `(option/T (${native ? 'FnRef' : '->'} i32/T${clause}))`
    const invoke = native ? '(apply f)' : '(f)'
    const match = value => `(match ${value} ((Some f) ${invoke}) ((None) 0))`
    for (const early of [true, false]) for (const present of [true, false]) {
      for (const mode of ['match', 'forward', 'discard']) for (const name of ['local', 'read', 'tick']) {
        const payload = native ? `(ref/func ${name})` : `(lambda [] (${name}))`
        const some = `(variant option/T Some ${payload})`
        const none = '(variant option/T None)'
        const yes = present ? some : none
        const call = '(make flag)'
        const body = mode === 'match' ? match(call) : mode === 'forward' ? `(use ${call})` : `(do ${call} 0)`
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn/private make [(flag bool/T)] ${type} :effects [tick]
  (do (tick) (if flag ${early ? `(return ${yes})` : yes} ${present ? none : some})))
(fn/private use [(value ${type})] i32/T ${match('value')})
(fn root [(flag bool/T)] i32/T ${body})`
        const expected = name !== 'local' && !bound.includes(name)
        const runs = [0, 1].map(input => {
          const used = mode !== 'discard' && Boolean(input) === present
          return {input, calls: Number(used && name === 'read'), ticks: 1 + Number(used && name === 'tick'),
            result: used ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}
        })
        const example = {text, expected, bound, denied: expected ? [name] : [], runs, input: Number(present),
          replay: expected ? text.replaceAll(clause, '').replace(' :effects [tick]', '') : text}
        yield example
        const alias = `(type/alias (Hook A) (${native ? 'FnRef' : '->'} A${clause}))`
        const hook = text.replaceAll(type, '(option/T (Hook i32/T))') + '\n' + alias
        const whole = hook.replaceAll('(option/T (Hook i32/T))', '(Maybe i32/T)') +
          '\n(type/alias (Maybe A) (option/T (Hook A)))'
        for (const variant of [hook, whole]) {
          yield {...example, text: variant, sameAsPrevious: true,
            replay: expected ? variant.replace(clause, '').replace(' :effects [tick]', '') : variant}
        }
      }
    }
  }
}

// A returned function runs at the consumer while a capturing lambda is checked at its definition.
function* returns() {
  const definitions = {
    identity: '(fn (make A) [(f A)] A f)',
    alias: '(fn (make A) [(f A)] A (let g f (do () g)))',
    chain: '(fn (keep A) [(f A)] A f) (fn (make A) [(f A)] A (keep f))',
    field: '(fn make [(f (-> i32/T))] (-> i32/T) (get (new Hook f) run))',
    capture: '(fn make [(f (-> i32/T))] (-> i32/T) (lambda [] (f)))',
    early: '(fn make [(f (-> i32/T))] (-> i32/T) (do (return f) local))',
  }
  for (const [mode, definition] of Object.entries(definitions)) {
    for (const first of ['read', 'local']) for (const second of targets) {
      for (const direct of [false, true]) {
        const use = name => direct ? `(apply (make ${name}))` : `(invoke (make ${name}))`
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Hook [(run (-> i32/T))])
(fn local [] i32/T 42)
${definition}
(fn invoke [(f (-> i32/T))] i32/T (f))
(fn root [] i32/T :effects []
  (+ (* 2 ${use(first)}) ${use(second)}))`
        const calls = Number(first === 'read') + Number(second === 'read')
        const result = 2 * (first === 'read' ? 7 : 42) + (second === 'read' ? 7 : 42)
        const consumer = direct ? ['root'] : ['root', 'invoke']
        const unresolved = mode === 'early'
        const path = unresolved ? consumer : calls ? [...consumer, 'read'] : null
        const reports = mode === 'capture' ? {make: '(effects)'} : undefined
        yield {text, expected: unresolved || calls > 0, path, unresolved, calls, result, reports}
      }
    }
  }
  // Compare internal forwarding with a host handing the same opaque closure back to dX.
  yield {
    text: `(import/fn read "env" "read" [] i32/T)
(fn offer [] (-> i32/T) read)
(fn invoke [(f (-> i32/T))] i32/T (f))
(fn root [] i32/T :effects [] (invoke (offer)))`,
    expected: true,
    path: ['root', 'invoke', 'read'],
    reports: {offer: '(effects)', invoke: '(effects\n  (callback "f" (path "invoke")))'},
    runs: [
      {result: 7, calls: 1},
      {result: 7, calls: 1, execute: ({offer, invoke}) => invoke(offer())},
    ],
  }
}

// Both calls use the same factory with independently selected callback arguments.
// Early returns may bypass the final local callback and must stay unresolved.
function* factories() {
  yield* factoryCases(false)
}

function* wrappers() {
  yield* factoryCases(true)
}

function* factoryCases(wrapped) {
  const bodies = {
    direct: '(new Hooks f)',
    alias: '(let alias f (new Hooks alias))',
    capture: '(new Hooks (lambda [] (f)))',
    eager: '(let x (f) (new Hooks (lambda [] x)))',
    early: '(let _ (if flag (return (new Hooks f)) ()) (new Hooks local))',
  }
  if (wrapped) {
    bodies.outerCapture = '(new Hooks f)'
    bodies.outerEager = '(new Hooks f)'
    bodies.outerEarly = '(new Hooks f)'
  }
  for (const [mode, body] of Object.entries(bodies)) {
    const wrapper = {
      outerCapture: '(inner flag (lambda [] (f)))',
      outerEager: '(let x (f) (inner flag (lambda [] x)))',
      outerEarly: '(let _ (if flag (return (new Hooks f)) ()) (inner flag local))',
    }[mode] ?? '(let alias f (inner flag alias))'
    const signature = '[(flag bool/T) (f (-> i32/T))] Hooks'
    const definitions = wrapped
      ? `(fn inner ${signature} ${body})\n(fn make ${signature} ${wrapper})`
      : `(fn make ${signature} ${body})`
    for (const first of ['read', 'local']) for (const second of targets) {
      for (const direct of [false, true]) {
        const use = name => direct ? `(apply (get (make true ${name}) run))` : `(invoke (make true ${name}))`
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (-> i32/T))])
(fn local [] i32/T 42)
${definitions}
(fn invoke [(h Hooks)] i32/T (apply (get h run)))
(fn root [] i32/T :effects []
  (+ (* 2 ${use(first)}) ${use(second)}))`
        const calls = Number(first === 'read') + Number(second === 'read')
        const result = 2 * (first === 'read' ? 7 : 42) + (second === 'read' ? 7 : 42)
        const consumer = direct ? ['root'] : ['root', 'invoke']
        const inner = wrapped ? ['root', 'make', 'inner'] : ['root', 'make']
        const site = mode === 'eager' ? inner
          : mode === 'outerCapture' || mode === 'outerEager' ? ['root', 'make'] : consumer
        const unresolved = mode === 'early' || mode === 'outerEarly'
        const path = unresolved ? consumer : calls ? [...site, 'read'] : null
        yield {text, expected: unresolved || calls > 0, path, unresolved, calls, result}
      }
    }
  }
}

// Exercise the same payloads as observed inputs and as transformed results.
function* eventRows() {
  const event = '(Event i32/T)'
  const shapes = [
    ['(struct (Event A) [(value A)])', '(get e value)', n => `(new ${event} ${n})`],
    ['(enum (Event A) (Item A))', '(match e ((Item n) n))', n => `(variant ${event} Item ${n})`],
    ['(enum (Event A) (Empty) (Link A (Event A)))', '(match e ((Empty) 0) ((Link n _) n))',
      n => `(variant ${event} Link ${n} (variant _ Empty))`],
    ['(struct (Event A) [(value (o/T A))])', '(match (get e value) ((Some n) n) ((None) 0))',
      n => `(new ${event} (variant _ Some ${n}))`],
    ['(struct (Box A) [(value A)]) (enum (Event A) (Item (Box A)))', '(match e ((Item box) (get box value)))',
      n => `(variant ${event} Item (new (Box i32/T) ${n}))`],
  ]
  for (const [declaration, get, create] of shapes) for (const kind of ['->', 'FnRef']) {
    const mark = ' :effects [(row 1)]'
    for (const mode of ['observe', 'transform', 'generic']) {
      const transform = mode !== 'observe'
      const result = transform ? event : 'i32/T'
      const signature = `(-> ${event} (o/T (${kind} ${event} ${result}${mark})) ${result}${mark})`
      const input = mode === 'generic' ? 'A' : event
      const output = mode === 'generic' ? 'A' : result
      const name = mode === 'generic' ? '(report A)' : 'report'
      const wrap = n => transform ? create(n) : n
      for (const target of ['', 'host', 'local']) for (const setup of [false, true]) for (const allow of [false, true]) {
        const value = create(setup ? '(+ n (read))' : 'n')
        const hook = !target ? '' : kind === '->' ? ` :f ${target}` : ` :f (ref/func ${target})`
        const call = `(report ${value}${hook})`
        const replay = `(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
${declaration}
(fn ${name} [(x ${input}) (f (o/T (${kind} ${input} ${output})) :optional)] ${output}
  (match f ((Some g) (apply g x)) ((None) ${transform ? 'x' : '0'})))
(fn host [(e ${event})] ${result} ${wrap(`(+ ${get} (read))`)})
(fn local [(e ${event})] ${result} ${wrap(`(+ ${get} 1)`)})
(fn root [(n i32/T)] i32/T ${transform ? `(let e ${call} ${get})` : call})`
        const text = replay.replace('[(n i32/T)] i32/T', `[(n i32/T)] i32/T :effects [${allow ? 'read' : ''}]`)
        const calls = Number(setup) + Number(target === 'host')
        const path = setup ? ['root', 'read'] : target === 'host' ? ['root', 'report', 'host', 'read'] : null
        const runs = [-11, 42].map(input => ({input, calls,
          result: target || transform ? input + 7 * calls + Number(target === 'local') : 0}))
        const query = mode === 'generic' ? '8 ' + (replay.split('\n')[7].indexOf('report') + 1) : '4 5'
        yield {text, replay, unbounded: replay, expected: !allow && calls > 0, path, runs, queries: [[query, signature]]}
      }
    }
  }
}

function optionLayers(value, count, wrap) {
  for (let i = 0; i < count; i++) value = wrap(value)
  return value
}

// Use the same imported helpers for type queries, bound checks and unbounded replays.
function* nestedHelpers(depth, kind) {
  for (const named of [false, true]) {
    const name = (named ? 'declared' : 'inferred') + (kind === 'FnRef' ? '-native-' : '-') + depth
    const row = named ? ' :effects [(row E)]' : ''
    const wrap = value => optionLayers(value, depth, inner => `(o/T ${inner})`)
    const type = wrap(`(${kind} i32/T${row})`)
    const pattern = optionLayers('f', depth, inner => `(Some ${inner})`)
    const code = `(fn ${name} [(hook ${type})] i32/T${row} (match hook (${pattern} (apply f)) (_ 0)))`
    yield {name, named, code}
  }
}

function* nestedLibrary() {
  yield '(import std/option :as o)'
  for (const depth of [2, 3]) for (const kind of ['->', 'FnRef']) {
    for (const {code} of nestedHelpers(depth, kind)) yield code
  }
}

function* nestedOptions() {
  for (const depth of [2, 3]) for (const kind of ['->', 'FnRef']) {
    for (let n = 0; n <= depth + 1; n++) for (const setup of [false, true]) {
      for (const {name, named} of nestedHelpers(depth, kind)) {
        const target = n === depth ? 'read' : 'local'
        const callback = kind === 'FnRef' ? `(ref/func ${target})` : target
        const payload = n < depth ? '(variant o/T None)' : callback
        const wrapped = optionLayers(payload, Math.min(depth, n), inner => `(variant o/T Some ${inner})`)
        const argument = setup ? `(do (tick) ${wrapped})` : wrapped
        const entry = `nested-hook/${name}`
        const replay = `(import std/option :as o)
(import nested-hook)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn root [] i32/T (${entry} ${argument}))`
        const calls = Number(n === depth)
        const denied = setup ? ['tick'] : ['read']
        const bound = setup ? ['read'] : []
        const text = replay.replace('root [] i32/T', `root [] i32/T :effects [${bound.join(' ')}]`)
        const via = setup ? '' : entry + ' -> '
        const input = optionLayers(`(${kind} i32/T :effects [(row 0)])`, depth, inner => `(o/T ${inner})`)
        const queries = [['6 21', `(-> ${input} i32/T :effects [(row 0)])`]]
        yield {text, replay, expected: setup || !!calls, denied, bound, via, queries, sameAsPrevious: named,
          runs: [{calls, ticks: Number(setup), result: calls * 7}]}
      }
    }
  }
}

// Exercise the implicit outer Some independently of the result tag and any explicit inner option.
function* optionalResultPrograms() {
  for (const depth of [1, 2]) for (const kind of ['->', 'FnRef']) for (const tag of ['Ok', 'Err']) {
    const other = tag === 'Ok' ? 'Err' : 'Ok'
    const pattern = optionLayers('(' + tag + ' f)', depth, inner => '(Some ' + inner + ')')
    const input = row => {
      const callback = '(' + kind + ' i32/T' + row + ')'
      const pair = tag === 'Ok' ? callback + ' i32/T' : 'i32/T ' + callback
      return optionLayers('(r/T ' + pair + ')', depth, inner => '(o/T ' + inner + ')')
    }
    for (const optional of [true, false]) for (const mode of ['omit', 'data', 'setup', 'local', 'read']) {
      const marker = optional ? ':optional' : ':default (variant _ None)'
      const setup = mode === 'setup'
      const data = setup || mode === 'data'
      const target = kind === 'FnRef' ? '(ref/func ' + mode + ')' : mode
      const value = data ? other + (setup ? ' (tick)' : ' 1') : tag + ' ' + target
      const wrapped = optionLayers('(variant _ ' + value + ')', depth - Number(optional), inner => '(variant _ Some ' + inner + ')')
      const argument = mode === 'omit' ? '' : ' :task ' + wrapped
      yield {input, marker, pattern, argument, mode, setup}
    }
  }
}

function* omittedResultRows() {
  for (const {input, marker, pattern, argument, mode, setup} of optionalResultPrograms()) {
    for (const named of [false, true]) {
      const row = named ? ' :effects [(row E)]' : ''
      const replay = [
        '(import std/option :as o) (import std/result :as r)',
        '(import/fn read "env" "read" [] i32/T)',
        '(import/fn tick "env" "tick" [] i32/T)',
        '(fn local [] i32/T 3)',
        '(fn helper [(task ' + input(row) + ' ' + marker + ')] i32/T' + row +
          ' (match task (' + pattern + ' (apply f)) (_ 0)))',
        '(fn root [] i32/T (helper' + argument + '))',
      ].join('\n')
      const calls = Number(mode === 'read')
      const text = replay.replace('root [] i32/T', 'root [] i32/T :effects []')
      const queries = [['5 5', '(-> ' + input(' :effects [(row 0)]') + ' i32/T :effects [(row 0)])']]
      yield {text, replay, expected: setup || !!calls, denied: [setup ? 'tick' : 'read'], bound: [],
        via: setup ? '' : 'helper -> ', queries, sameAsPrevious: named,
        runs: [{calls, ticks: Number(setup), result: mode === 'local' ? 3 : calls * 7}]}
    }
  }
}

// Creating a closure incurs setup effects even when its invocation is discarded.
function* delayedResultRows() {
  for (const {input, marker, pattern, argument, mode, setup} of optionalResultPrograms()) {
    const call = '(helper' + argument + ')'
    for (const invoke of [true, false]) for (const named of [false, true]) {
      const row = named ? ' :effects [(row E)]' : ''
      const construction = named ? ' :effects []' : ''
      const replay = [
        '(import std/option :as o) (import std/result :as r)',
        '(import/fn read "env" "read" [] i32/T)',
        '(import/fn tick "env" "tick" [] i32/T)',
        '(fn local [] i32/T 3)',
        '(fn helper [(task ' + input(row) + ' ' + marker + ')] (-> i32/T' + row + ')' + construction +
          ' (lambda [] (match task (' + pattern + ' (apply f)) (_ 0))))',
        '(fn root [] i32/T ' + (invoke ? '(apply ' + call + ')' : '(let _ ' + call + ' 0)') + ')',
      ].join('\n')
      const calls = Number(invoke && mode === 'read')
      const text = replay.replace('root [] i32/T', 'root [] i32/T :effects []')
      const queries = [['5 5', '(-> ' + input(' :effects [(row 0)]') + ' (-> i32/T :effects [(row 0)]) :effects [])']]
      yield {text, replay, expected: setup || !!calls, denied: [setup ? 'tick' : 'read'], bound: [], via: '', queries, sameAsPrevious: named,
        runs: [{calls, ticks: Number(setup), result: invoke && mode === 'local' ? 3 : calls * 7}]}
    }
  }
}

// The scalar between two tasks has no callback summary but still occupies a payload position.
function* nestedEnumArms() {
  yield* enumArmPrograms('direct')
}

function* delayedEnumArms() {
  yield* enumArmPrograms('invoke')
  yield* enumArmPrograms('discard')
}

function* dispatchedEnumArms() {
  yield* enumArmPrograms('dispatch')
}

// Alias the message, one nested task and the invoked callback without changing the expected calls.
function* aliasedEnumArms() {
  for (const action of ['direct', 'invoke', 'discard', 'dispatch']) yield* enumArmPrograms(action, 'alias')
}

// Both patterns can match the same message while binding different callbacks.
function* alternativeEnumArms() {
  for (const action of ['direct', 'invoke', 'discard', 'dispatch']) yield* enumArmPrograms(action, 'alternative')
}

// Vary which arms return before the shared continuation, including the dead suffix.
// A factory constructs two or three message shapes, each with a different callback.
function* nestedCases() {
  for (const mask of [3, 5, 6, 7]) for (const run of targets) for (const cold of targets) for (const empty of targets) {
    const shapes = ['(variant _ Pack (variant _ Run ' + run + '))', '(variant _ Pack (variant _ Cold))', '(variant _ Empty)']
    const choices = shapes.filter((_, i) => mask & (1 << i))
    const body = choices.reduceRight((rest, item, i) => `(if (= n ${i}) ${item} ${rest})`)
    for (const reverse of [false, true]) for (const mode of ['direct', 'return', 'invoke', 'discard']) {
      const delayed = mode === 'invoke' || mode === 'discard'
      const use = name => delayed ? name : `(${name})`
      const early = name => mode === 'direct' ? use(name) : `(return ${use(name)})`
      const runArm = `((Pack (Run f)) ${use('f')})`
      const coldArms = `((Pack (Cold)) :when (do (tick) true) ${early(cold)}) ((Pack (Cold)) ${use(cold)})`
      const emptyArm = `((Empty) ${use(empty)})`
      const arms = reverse ? [emptyArm, coldArms, runArm] : [runArm, coldArms, emptyArm]
      const match = `(match (make n) ${arms.join(' ')})`
      const helper = delayed ? `(fn helper [(n i32/T)] (-> i32/T) (let h ${match} (lambda [] (h))))\n` : ''
      const call = delayed ? `(let h (helper n) ${mode === 'invoke' ? '(h)' : '0'})` : match
      const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum Task (Run (-> i32/T)) (Cold))
(enum Message (Pack Task) (Empty))
(fn make [(n i32/T)] Message (do (tick) ${body}))
${helper}(fn root [(n i32/T)] i32/T ${call})`
      const text = replay.replace('(fn root [(n i32/T)] i32/T ', '$&:effects [tick] ')
      const runs = choices.map((choice, input) => {
        const i = shapes.indexOf(choice)
        const calls = Number(mode !== 'discard' && [run, cold, empty][i] === 'read')
        return {input, calls, ticks: 1 + Number(i === 1), result: mode === 'discard' ? 0 : 3 + 4 * calls}
      })
      const witness = runs.find(run => run.calls)
      yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: '', replay}
    }
  }
}

// An unknown field cannot prove a match, but a different field can prove a mismatch.
function* partialPatterns() {
  for (const shape of ['enum', 'record', 'mutable']) for (const reverse of [false, true]) {
    const pair = shape === 'enum'
    const mutable = shape === 'mutable'
    const type = pair ? '(enum Pair (Both State State))'
      : `(struct Pair [(${mutable ? 'mut ' : ''}first State) (second State)])`
    const pattern = pair ? '(Both (On) (On))'
      : reverse ? '{second (On) first (On)}' : '{first (On) second (On)}'
    for (const certain of ['On', 'Off']) {
      const fixed = `(variant State ${certain})`
      const build = pair ? `(variant Pair Both ${reverse ? fixed + ' x' : 'x ' + fixed})`
        : `(new Pair ${mutable ? '(variant _ Off)' : 'x'} ${fixed})`
      for (const yes of targets) for (const no of targets) for (const mode of ['call', 'invoke', 'discard']) {
        const action = name => mode === 'call' ? `(${name})` : name
        const select = `(match item (${pattern} (do (tick) ${action(yes)})) (_ ${action(no)}))`
        const use = mode === 'call' ? select : `(let f ${select} ${mode === 'invoke' ? '(f)' : '0'})`
        const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum State (On) (Off))
${type}
(fn root [(flag bool/T)] i32/T
  (let/* [(x (if flag (variant State On) (variant State Off))) (item ${build})]
    ${mutable ? '(do (set item first x) ' + use + ')' : use}))`
        const text = replay.replace('i32/T\n  (let/*', 'i32/T :effects [tick]\n  (let/*')
        const runs = [0, 1].map(input => {
          const matched = input === 1 && certain === 'On'
          const calls = Number(mode !== 'discard' && (matched ? yes : no) === 'read')
          return {input, calls, ticks: Number(matched), result: mode === 'discard' ? 0 : 3 + 4 * calls}
        })
        const witness = runs.find(run => run.calls)
        yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: '', replay}
      }
    }
  }
}

// A guaranteed later alternative can cover the arm while an earlier one can still supply its callback.
function* orderedAlternatives() {
  const cases = ['x11', 'x01', 'x00', '01x', '0x1', '1x1']
  const pattern = '(:or (Pack (On) f _ _ _ _) (Pack _ _ (On) f _ _) (Pack _ _ _ _ (On) f))'
  for (const tags of cases) for (const denied of [-1, 0, 1, 2, 3]) {
    const target = i => denied === i ? 'read' : 'local'
    const args = [...tags].map((tag, i) =>
      (tag === 'x' ? 'x' : tag === '1' ? '(variant State On)' : '(variant State Off)') + ' ' + target(i))
    for (const guard of ['', ' :when true', ' :when (do (tick) (>= n 2))']) {
      for (const mode of ['call', 'invoke', 'discard']) {
        const use = f => mode === 'call' ? '(' + f + ')' : f
        const select = '(match item (' + pattern + guard + ' ' + use('f') + ') (_ ' + use(target(3)) + '))'
        const body = mode === 'call' ? select
          : '(let chosen ' + select + ' (let alias chosen ' + (mode === 'invoke' ? '(alias)' : '0') + '))'
        const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum State (On) (Off))
(enum Message (Pack State (-> i32/T) State (-> i32/T) State (-> i32/T)))
(fn root [(n i32/T)] i32/T
  (let/* [(x (if (= (i32/& n 1) 1) (variant State On) (variant State Off)))
          (item (do (tick) (variant Message Pack ${args.join(' ')})))]
    ${body}))`
        const text = replay.replace('i32/T\n  (let/*', 'i32/T :effects [tick]\n  (let/*')
        const dynamic = guard.includes('tick')
        const runs = (dynamic ? [0, 1, 2, 3] : [0, 1]).map(input => {
          const first = tags.replace('x', String(input & 1)).indexOf('1')
          const selected = first < 0 || (dynamic && input < 2) ? 3 : first
          const calls = Number(mode !== 'discard' && selected === denied)
          return {input, calls, ticks: 1 + Number(dynamic && first >= 0), result: mode === 'discard' ? 0 : 3 + 4 * calls}
        })
        const witness = runs.find(run => run.calls)
        yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: '', replay}
      }
    }
  }
}

// A later certain arm can rule out a suffix without ruling out the earlier arm.
function* armPrefixes() {
  yield* prefixCases(['call', 'return', 'invoke', 'discard', 'early'])
}

// The middle arm returns while an earlier arm can still bind the callback.
function* splitArms() {
  yield* prefixCases(['late', 'capture', 'ignore'])
}

function* prefixCases(modes) {
  for (const first of ['pattern', 'guard', 'both']) for (const second of ['always', 'true', 'guard', 'miss']) {
    const initial = first === 'guard' ? '(variant State On)' : 'x'
    const known = second === 'miss' ? '(variant State Off)' : '(variant State On)'
    const left = first === 'pattern' ? '' : ' :when (do (tick) (= (i32/& n 2) 2))'
    const right = second === 'guard' ? ' :when (do (tick) (>= n 4))' : second === 'true' ? ' :when true' : ''
    for (const denied of [-1, 0, 1, 2]) for (const mode of modes) {
      const delayed = !['call', 'return'].includes(mode)
      const split = ['late', 'capture', 'ignore'].includes(mode)
      const discard = mode === 'discard' || mode === 'ignore'
      const use = i => {
        const name = i === denied ? 'read' : 'local'
        const value = delayed ? name : '(' + name + ')'
        const exits = split ? i === 1 : i === 0 && (mode === 'return' || mode === 'early')
        return exits ? '(return ' + value + ')' : value
      }
      const match = `(match (do (tick) (variant Pair Both ${initial} ${known}))
    ((Both (On) _)${left} ${use(0)})
    ((Both _ (On))${right} ${use(1)})
    (_ (do (tick) ${use(2)})))`
      const alias = mode === 'capture' ? '(lambda [] (alias))' : 'alias'
      const rest = '(let alias f ' + alias + ')'
      const result = delayed ? '(let f ' + match + ' ' + (split ? '(do (tick) ' + rest + ')' : rest) + ')' : match
      const call = delayed ? '(let saved (pick n) ' + (discard ? '0' : '(saved)') + ')' : '(pick n)'
      const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum State (On) (Off))
(enum Pair (Both State State))
(fn pick [(n i32/T)] ${delayed ? '(-> i32/T)' : 'i32/T'}
  (let x (if (= (i32/& n 1) 1) (variant State On) (variant State Off)) ${result}))
(fn root [(n i32/T)] i32/T ${call})`
      const text = replay.replace('(fn root [(n i32/T)] i32/T ', '$&:effects [tick] ')
      const runs = Array.from({length: 8}, (_, input) => {
        const matches = first === 'guard' || (input & 1) !== 0
        const yes = matches && (first === 'pattern' || (input & 2) !== 0)
        const middle = second !== 'miss' && (second !== 'guard' || input >= 4)
        const selected = yes ? 0 : middle ? 1 : 2
        const calls = Number(!discard && selected === denied)
        const ticks = 1 + Number(matches && first !== 'pattern') + Number(!yes && second === 'guard') +
          Number(selected === 2) + Number(split && selected !== 1)
        return {input, calls, ticks, result: discard ? 0 : 3 + 4 * calls}
      })
      const witness = runs.find(run => run.calls)
      yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: delayed ? '' : 'pick -> ', replay}
    }
  }
}

// Separate arms can cover every possible constructor of the subject.
function* coveredCases() {
  for (const shape of ['both', 'miss', 'nested', 'third']) for (const guard of ['none', 'true', 'maybe']) {
    const state = shape === 'miss' ? '(variant State Off)' : shape === 'nested' ? 'state' : '(variant State On)'
    const when = guard === 'maybe' ? ' :when (do (tick) (= (i32/& n 2) 2))' : guard === 'true' ? ' :when true' : ''
    for (const reversed of [false, true]) for (const denied of [-1, 0, 1, 2]) {
      const name = i => denied === i ? 'read' : 'local'
      const pair = `(if (= (i32/& n 1) 1) (variant Event Left ${state} ${name(0)}) (variant Event Right ${name(1)}))`
      const source = shape === 'third' ? `(if (>= n 8) (variant Event Other) ${pair})` : pair
      for (const mode of ['direct', 'invoke', 'exit', 'discard']) {
        const use = value => mode === 'direct' ? '(' + value + ')' : value
        const left = '((Left (On) f)' + when + ' ' + use('f') + ')'
        const right = '((Right g) ' + (mode === 'exit' ? '(return g)' : use('g')) + ')'
        const arms = reversed ? [right, left] : [left, right]
        const match = `(match item ${arms.join(' ')} (_ (do (tick) ${use(name(2))})))`
        const result = mode === 'exit' ? '(let h ' + match + ' (lambda [] (h)))' : match
        const call = mode === 'direct' ? '(pick n)' : '(let h (pick n) ' + (mode === 'discard' ? '0' : '(h)') + ')'
        const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum State (On) (Off))
(enum Event (Left State (-> i32/T)) (Right (-> i32/T)) (Other))
(fn pick [(n i32/T)] ${mode === 'direct' ? 'i32/T' : '(-> i32/T)'}
  (let/* [
    (state (if (>= n 4) (variant State On) (variant State Off)))
    (item (do (tick) ${source}))]
    ${result}))
(fn root [(n i32/T)] i32/T ${call})`
        const text = replay.replace('(fn root [(n i32/T)] i32/T ', '$&:effects [tick] ')
        const runs = Array.from({length: shape === 'third' ? 16 : 8}, (_, input) => {
          const other = shape === 'third' && input >= 8
          const right = !other && (input & 1) === 0
          const matches = !other && !right && shape !== 'miss' && (shape !== 'nested' || input >= 4)
          const selected = right ? 1 : matches && (guard !== 'maybe' || (input & 2) !== 0) ? 0 : 2
          const calls = Number(mode !== 'discard' && selected === denied)
          const ticks = 1 + Number(matches && guard === 'maybe') + Number(selected === 2)
          return {input, calls, ticks, result: mode === 'discard' ? 0 : 3 + 4 * calls}
        })
        const witness = runs.find(run => run.calls)
        yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: mode === 'direct' ? 'pick -> ' : '', replay}
      }
    }
  }
}

// Earlier arms can narrow both alternatives and aliases of the remaining subject.
function* remainingCases() {
  const extract = '(match rest ((Left _ f) f) ((Right g) g) (_ read))'
  const patterns = [
    ['(:or (Left _ f) (Right f))', 'f'],
    ['(:or (Right f) (Left _ f))', 'f'],
    ['(:as _ rest)', extract],
    ['(:as (:or (Left _ _) (Right _)) rest)', extract],
  ]
  for (const [pattern, selected] of patterns) for (const guard of ['', 'true', 'false', 'maybe']) {
    const when = guard === 'maybe' ? ' :when (do (tick) (>= n 2))' : guard ? ' :when ' + guard : ''
    for (const denied of [-1, 0, 1, 2]) for (const mode of ['direct', 'invoke', 'early', 'late', 'discard']) {
      const name = i => i === denied ? 'read' : 'local'
      const use = (i, value) => mode === 'direct' ? '(apply ' + value + ')' :
        (i === 0 ? mode === 'early' : mode === 'late') ? '(return ' + value + ')' : value
      const fallback = pattern === '(:as _ rest)' ? '' : mode === 'direct' ? ' (_ (read))' : ' (_ read)'
      const other = mode === 'direct' ? '(local)' : 'local'
      const match = `(match item ((Other) :when true ${other})
      ((Left (On) _)${when} ${use(0, name(0))}) (${pattern} ${use(1, selected)})${fallback})`
      const result = mode === 'direct' ? match : '(let h ' + match + ' (lambda [] (h)))'
      const call = mode === 'direct' ? '(pick n)' : '(let h (pick n) ' + (mode === 'discard' ? '0' : '(h)') + ')'
      const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum State (On) (Off))
(enum Event (Left State (-> i32/T)) (Right (-> i32/T)) (Other))
(fn pick [(n i32/T)] ${mode === 'direct' ? 'i32/T' : '(-> i32/T)'}
  (let item (do (tick) (if (>= n 4) (variant Event Other) (if (= (i32/& n 1) 1)
    (variant Event Left (variant _ On) ${name(1)}) (variant Event Right ${name(2)}))))
    ${result}))
(fn root [(n i32/T)] i32/T ${call})`
      const text = replay.replace('(fn root [(n i32/T)] i32/T ', '$&:effects [tick] ')
      const runs = Array.from({length: 5}, (_, input) => {
        const left = (input & 1) !== 0
        const first = left && guard !== 'false' && (guard !== 'maybe' || input >= 2)
        const calls = Number(input < 4 && mode !== 'discard' && (first ? 0 : left ? 1 : 2) === denied)
        const ticks = 1 + Number(left && guard === 'maybe')
        return {input, calls, ticks, result: mode === 'discard' ? 0 : 3 + 4 * calls}
      })
      const witness = runs.find(run => run.calls)
      yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: mode === 'direct' ? 'pick -> ' : '', replay}
    }
  }
}

function* catchAllGuards(guard = 'true', guardTicks = 0, passes = true) {
  for (const left of ['read', 'local']) for (const right of ['local', 'read']) {
    for (const fallback of ['local', 'read']) for (let mask = 0; mask < 8; mask++) {
      for (const setup of [false, true]) for (const invoke of [true, false]) {
        const arm = (bit, value) => mask & bit ? '(return ' + value + ')' : value
        const subject = setup ? '(do (tick) flag)' : 'flag'
        const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn helper [(flag bool/T)] (-> i32/T)
  (let h (match ${subject}
    (true ${arm(1, left)})
    (_ :when ${guard} ${arm(2, right)})
    (_ :when flag ${arm(4, fallback)})
    (_ ${fallback}))
    (lambda [] (h))))
(fn root [(flag bool/T)] i32/T (let h (helper flag) ${invoke ? '(h)' : '0'}))`
        const text = replay.replace('i32/T (let h (helper', 'i32/T :effects [tick] (let h (helper')
        const runs = [passes ? right : fallback, left].map((name, input) => {
          const calls = Number(invoke && name === 'read')
          return {input, calls, ticks: Number(setup) + (input ? 0 : guardTicks), result: invoke ? 3 + 4 * calls : 0}
        })
        const input = runs.findIndex(run => run.calls > 0)
        yield {text, replay, runs, input, expected: input >= 0, bound: ['tick'], via: ''}
      }
    }
  }
}

// Neither input value is known when checking the root.
function* unknownGuards() {
  yield* guardActions('flag', Boolean)
  yield* guardActions('false', () => false)
  yield* guardActions('(do (tick) flag)', Boolean, 1)
}

function* setupGuards() {
  yield* guardActions('(let x (tick) (do (tick) flag))', Boolean, 2)
  yield* guardActions('(let x (tick) (do (tick) true))', () => true, 2)
  yield* guardActions('(do (read) true)', () => true, 0, 1)
  yield* catchAllGuards('(do (tick) true)', 1)
}

function* rejectedGuards() {
  yield* guardActions('(do (read) false)', () => false, 0, 1)
  yield* guardActions('(let x (tick) (do (tick) false))', () => false, 2)
  yield* catchAllGuards('(do (tick) false)', 1, false)
}

function* guardActions(guard, selectLeft, guardTicks = 0, guardReads = 0) {
  for (const left of ['read', 'local']) for (const right of ['local', 'read']) {
    for (const setup of [false, true]) for (const mode of ['call', 'exit', 'invoke', 'discard']) {
      const subject = setup ? '(do (tick) flag)' : 'flag'
      const callback = mode === 'invoke' || mode === 'discard'
      const yes = callback ? left : mode === 'exit' ? '(return (' + left + '))' : '(' + left + ')'
      const no = callback ? right : '(' + right + ')'
      const match = '(match ' + subject + ' (_ :when ' + guard + ' ' + yes + ') (_ ' + no + '))'
      const body = mode === 'invoke' ? '(apply ' + match + ')' : mode === 'discard' ? '(let _ ' + match + ' 0)' : match
      const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn root [(flag bool/T)] i32/T ${body})`
      const runs = [0, 1].map(input => {
        const selected = selectLeft(input) ? left : right
        const call = mode !== 'discard' && selected === 'read'
        const calls = guardReads + Number(call)
        const ticks = Number(setup) + guardTicks
        return {input, calls, ticks, result: mode === 'discard' ? 0 : call ? 7 : 3}
      })
      const input = runs.findIndex(run => run.calls > 0)
      const text = replay.replace('i32/T ' + body, 'i32/T :effects [tick] ' + body)
      const report = resultReport(['root'], [], [input >= 0 && 'read', runs[0].ticks && 'tick'])
      yield {text, replay, runs, input, expected: input >= 0, bound: ['tick'], via: '', unbounded: replay, report}
    }
  }
}

function* literalGuards() {
  for (const action of ['direct', 'invoke', 'discard', 'dispatch']) yield* enumArmPrograms(action, 'guard')
  // A computed guard runs during construction only when its pattern matches.
  for (const tag of ['Stop', 'Left', 'Right']) for (const callback of ['local', 'read']) {
    const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(enum Pick (Stop (-> i32/T)) (Left (-> i32/T)) (Right (-> i32/T)))
(fn helper [(p Pick)] (-> i32/T)
  (let h (match p
    ((Stop f) :when (= (tick) 11) (return (lambda [] (f))))
    ((Stop _) local) ((Left f) f) ((Right f) f))
    (lambda [] (h))))
(fn root [] i32/T (apply (helper (variant Pick ${tag} ${callback}))))`
    const text = replay.replace('root [] i32/T', 'root [] i32/T :effects [read]')
    const calls = Number(callback === 'read')
    yield {text, replay, expected: tag === 'Stop', bound: ['read'], via: 'helper -> ', denied: ['tick'],
      runs: [{calls, ticks: Number(tag === 'Stop'), result: calls ? 7 : 3}]}
  }
}

function* recordArms() {
  for (const action of ['direct', 'invoke', 'discard', 'dispatch']) yield* enumArmPrograms(action, 'record')
}

function* enumArmPrograms(action, style = 'plain') {
  const record = style === 'record'
  const tasks = [null, 'local', 'read']
  const messages = [null, ...tasks.flatMap(a => tasks.map(b => [a, b]))]
  for (const kind of ['->', 'FnRef']) for (const rightFirst of [false, true]) {
    const task = name => {
      const target = kind === 'FnRef' ? '(ref/func ' + name + ')' : name
      return name ? '(variant _ Run ' + target + ')' : '(variant _ Stop)'
    }
    const makeRecord = (left, right) => '(new Inbox {right ' + task(right) + ' id 9 left ' + task(left) + '})'
    const patterns = record
      ? ['{right _ left (Run f)}', '{left _ right (Run f)}']
      : style === 'alias'
      ? ['(:as (Mail (Run (:as _ f)) _ _) msg)', '(Mail _ _ (:as (Run f) task))']
      : ['(Mail (Run f) _ _)', '(Mail _ _ (Run f))']
    if (rightFirst) patterns.reverse()
    const arms = record || style === 'alternative'
      ? ['((:or ' + patterns.join(' ') + ') (apply f))']
      : patterns.map((pattern, index) => {
          const guard = style === 'guard' ? ' :when ' + (index === 1) : ''
          return '(' + pattern + guard + ' (apply f))'
        })
    for (const message of messages) for (const setup of [false, true]) {
      const [left, right] = message ?? [null, null]
      const chosen = style === 'guard'
        ? (rightFirst ? left : right)
        : (rightFirst ? right ?? left : left ?? right)
      const inbox = record
        ? message ? makeRecord(left, right) : '(new Inbox (variant _ Stop) 9 (variant _ Stop))'
        : message ? '(variant _ Mail ' + task(left) + ' 9 ' + task(right) + ')' : '(variant _ Empty)'
      const arg = setup ? '(do (tick) ' + inbox + ')' : inbox
      const match = '(match msg ' + arms.join(' ') + ' (_ (tick)))'
      const call = '(helper ' + arg + ')'
      const discard = action === 'discard'
      let helper = '(fn helper [(msg Inbox)] i32/T ' + match + ')'
      let body = call
      if (action === 'dispatch') {
        helper = '(fn helper [] (-> Inbox i32/T) (lambda [(msg Inbox)] ' + match + '))'
        const safe = record ? makeRecord('local', 'local') : '(variant _ Mail ' + task('local') + ' 1 ' + task('local') + ')'
        // Surround the tested call with the same safe input in either traversal direction.
        body = '(let run (helper) (do (run ' + safe + ') (let answer (run ' + arg + ') (do (run ' + safe + ') answer))))'
      } else if (action !== 'direct') {
        helper = '(fn helper [(msg Inbox)] (-> i32/T) (lambda [] ' + match + '))'
        body = discard ? '(let _ ' + call + ' 0)' : '(apply ' + call + ')'
      }
      const replay = [
        '(import/fn read "env" "read" [] i32/T)',
        '(import/fn tick "env" "tick" [] i32/T)',
        '(enum Task (Run (' + kind + ' i32/T)) (Stop))',
        record ? '(struct Inbox [(left Task) (id i32/T) (right Task)])' : '(enum Inbox (Mail Task i32/T Task) (Empty))',
        '(fn local [] i32/T 3)',
        helper,
        '(fn root [] i32/T ' + body + ')',
      ].join('\n')
      const calls = Number(!discard && chosen === 'read')
      const ticks = Number(setup) + Number(!discard && !chosen)
      const result = discard ? 0 : !chosen ? 11 : calls ? 7 : 3
      const bound = setup ? ['read'] : []
      const text = replay.replace('root [] i32/T', 'root [] i32/T :effects [' + bound.join(' ') + ']')
      yield {text, replay, expected: !!(ticks || calls), bound, via: !setup && action === 'direct' ? 'helper -> ' : '',
        denied: [ticks ? 'tick' : 'read'], runs: [{calls, ticks, result}]}
    }
  }
}

// An outer Some alone never proves that the callback branch wins.
function* nestedFallbackRows() {
  for (const {input, marker, pattern, argument, mode, setup} of optionalResultPrograms()) {
    const call = '(helper' + argument + ')'
    for (const invoke of [true, false]) {
      const replay = [
        '(import std/option :as o) (import std/result :as r)',
        '(import/fn read "env" "read" [] i32/T)',
        '(import/fn tick "env" "tick" [] i32/T)',
        '(fn local [] i32/T 3)',
        '(fn helper [(task ' + input('') + ' ' + marker + ')] (-> i32/T)' +
          ' (lambda [] (match task (' + pattern + ' (apply f)) (_ (tick)))))',
        '(fn root [] i32/T ' + (invoke ? '(apply ' + call + ')' : '(let _ ' + call + ' 0)') + ')',
      ].join('\n')
      const calls = Number(invoke && mode === 'read')
      const fallback = invoke && mode !== 'read' && mode !== 'local'
      const ticks = Number(setup) + Number(fallback)
      const result = invoke && mode === 'local' ? 3 : calls * 7 + Number(fallback) * 11
      const text = replay.replace('root [] i32/T', 'root [] i32/T :effects []')
      yield {text, replay, expected: !!(ticks || calls), denied: [ticks ? 'tick' : 'read'], bound: [], via: '',
        runs: [{calls, ticks, result}]}
    }
  }
}

function* optionalRows() {
  yield* wrappedRows('o/T', ['', ' :optional', ' :default (variant _ None)'])
}

function* nullableRows() {
  yield* wrappedRows('Nullable', [''])
}

// Compare one shared row with two callback dependencies, including a deferred invocation.
function* wrappedRows(wrapper, modes) {
  const nullable = wrapper === 'Nullable'
  const pattern = nullable ? '(non-null g)' : '(Some g)'
  const fallback = nullable ? 'null' : '(None)'
  for (const kind of ['->', 'FnRef']) for (const mode of modes) {
    for (const first of targets) for (const hook of [null, ...targets]) {
      const value = kind === 'FnRef' ? `(ref/func ${hook})` : hook
      const present = nullable ? `(ref/nullable ${value})` : `(variant o/T Some ${value})`
      const absent = nullable ? `(ref/null (${kind} i32/T))` : '(variant o/T None)'
      const arg = mode && !hook ? '' : ` :hook ${!hook ? absent : mode === ' :optional' ? value : present}`
      const call = `(helper ${first}${arg})`
      for (const action of ['run', 'invoke', 'discard']) for (const named of [false, true]) {
        const deferred = action !== 'run'
        const row = named ? ' :effects [(row E)]' : ''
        const permissions = named ? '(row E)' : '(call first) (call hook)'
        const result = deferred ? `(-> i32/T :effects [${permissions}]) :effects []`
          : `i32/T :effects [tick ${permissions}]`
        const body = `(+ (first) (match hook (${pattern} (apply g)) (${fallback} ${deferred ? '0' : '(tick)'})))`
        const bound = deferred ? [] : ['tick']
        const entry = action === 'run' ? call : action === 'invoke' ? `(apply ${call})` : `(do ${call} 0)`
        const replay = `(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn helper [(first (-> i32/T${row})) (hook (${wrapper} (${kind} i32/T${row}))${mode})] ${result}
  ${deferred ? `(lambda [] ${body})` : body})
(fn root [] i32/T ${entry})`
        const text = replay.replace('root [] i32/T', `root [] i32/T :effects [${bound.join(' ')}]`)
        const calls = action === 'discard' ? 0 : Number(first === 'read') + Number(hook === 'read')
        const ticks = Number(!deferred && !hook)
        const path = deferred ? (calls ? ['root', 'read'] : null) : undefined
        const runs = [{calls, ticks, result: calls * 7 + ticks * 11}]
        yield {text, replay, unbounded: replay, bound, path, expected: calls > 0, runs, sameAsPrevious: named}
        if (named && !deferred) {
          const infer = code => code.replaceAll(row, '').replace(result, 'i32/T')
          const marked = `(${wrapper} (${kind} i32/T :effects [(row 1)]))`
          const queries = [['5 5', `(-> (-> i32/T :effects [(row 0)]) ${marked} i32/T :effects [tick (row 0) (row 1)])`]]
          yield {text: infer(text), replay: infer(replay), bound, expected: calls > 0, runs, queries, sameAsPrevious: true}
        }
      }
    }
  }
}

// Each invocation chooses one of two optional values, then forwards it to a consumer.
function* optional() {
  for (const declared of [true, false]) {
    yield* optionalCases(false, declared)
    yield* optionalCases(true, declared)
  }
}

function* optionalCases(native, declared) {
  const consumeBound = declared ? ' :effects [(call hook)]' : ''
  const chooseBound = declared ? ' :effects [(call a) (call b)]' : ''
  const call = native ? '(apply f)' : '(f)'
  const values = [null, ...targets]
  for (const left of values) for (const right of values) {
    for (const explicit of [false, true]) for (const invoke of [false, true]) {
      const argument = (label, target) => {
        const value = native && target ? `(ref/func ${target})` : target
        if (explicit) return ` :${label} (variant Hook ${value ? 'Some ' + value : 'None'})`
        return value ? ` :${label} ${value}` : ''
      }
      const presence = explicit ? '' : ' :optional'
      const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(type/alias Hook (option/T (${native ? 'FnRef' : '->'} i32/T)))
(fn local [] i32/T 0)
(fn consume [(hook Hook)] i32/T${consumeBound}
  (match hook ((Some f) ${invoke ? call : '0'}) ((None) 0)))
(fn choose [(n i32/T) (a Hook${presence}) (b Hook${presence})] i32/T${chooseBound}
  (let selected (if (= n 0) a b) (consume selected)))
(fn root [(n i32/T)] i32/T :effects []
  (choose n${argument('b', right)}${argument('a', left)}))`
      const input = [left, right].indexOf('read')
      const expected = invoke && input !== -1
      const reports = {
        consume: invoke ? '(effects\n  (callback "hook" (path "consume")))' : '(effects)',
        choose: invoke
          ? '(effects\n  (callback "a" (path "choose" "consume"))\n  (callback "b" (path "choose" "consume")))'
          : '(effects)',
      }
      const runs = [left, right].map((name, input) => {
        const calls = Number(invoke && name === 'read')
        return {input, calls, result: calls * 7}
      })
      const marked = slot => `(option/T (${native ? 'FnRef' : '->'} i32/T :effects [(row ${slot})]))`
      const queries = !declared && invoke ? [
        ['5 5', `(-> ${marked(0)} i32/T :effects [(row 0)])`],
        ['7 5', `(-> i32/T ${marked(1)} ${marked(2)} i32/T :effects [(row 1) (row 2)])`],
      ] : undefined
      yield {text, expected, input, reports, path: expected ? ['root', 'choose', 'consume', 'read'] : null,
        runs, queries, replay: text.replace(' :effects []', '')}
    }
  }
}

// Each operation on the outer type visits exactly one field with a custom implementation.
// The field accesses the host precisely when its bit is set in the access mask.
function* derived() {
  const operations = ['(equal/same x x)', '(hash/of x)', '(order/compare x x)']
  for (const shape of ['struct', 'enum']) {
    const record = shape === 'struct'
    const declaration = record ? 'struct Box [(item Key)]' : 'enum Box (Empty) (Full Key)'
    const construct = record ? 'new Box' : 'variant Box Full'
    for (let access = 0; access < 8; access++) {
      const body = bit => access & bit ? '(read)' : '0'
      for (let used = 1; used < 8; used++) {
        const calls = operations.filter((_, i) => used & (1 << i)).join(' ')
        const text = `(import std/equal)
(import std/hash)
(import std/order)
(import/fn read "env" "read" [] i32/T)
(struct Key [])
(fn same [(a Key) (b Key)] bool/T (do ${body(1)} true))
(fn code [(a Key)] i32/T ${body(2)})
(fn compare [(a Key) (b Key)] order/T (do ${body(4)} (variant order/T Equal)))
(impl equal/Eq Key (equal same))
(impl hash/Hash Key (hash code))
(impl order/Ord Key (compare compare))
(${declaration} :derive [equal/Eq hash/Hash order/Ord])
(fn root [] i32/T :effects []
  (let x (${construct} (new Key))
    (do ${calls} 0)))`
        yield {text, expected: (access & used) !== 0}
      }
    }
  }
}

// A written case or an optional field bypasses the factory for its element type.
function* defaults() {
  const modes = ['required', 'written', 'optional']
  function field(name, type, mode) {
    if (mode === 'optional') return `(${name} (option/T ${type}) :optional)`
    if (mode === 'written') return `(${name} ${type} :default (variant _ Off))`
    return `(${name} ${type})`
  }
  for (const a of modes) for (const b of modes) {
    for (let access = 0; access < 4; access++) {
      const text = `(import std/default :as d)
(import std/option)
(import/fn read "env" "read" [] i32/T)
(enum A (Off))
(enum B (Off))
(fn first [] A (do ${access & 1 ? '(read)' : '0'} (variant _ Off)))
(fn second [] B (do ${access & 2 ? '(read)' : '0'} (variant _ Off)))
(impl d/T A (value first))
(impl d/T B (value second))
(struct Config [${field('a', 'A', a)} ${field('b', 'B', b)}] :derive [d/T])
(struct (Box Item) [(item Item)] :derive [d/T])
(fn root [] i32/T :effects [] (do ((d/value (Box Config))) 0))`
      const expected = (a === 'required' && !!(access & 1)) || (b === 'required' && !!(access & 2))
      yield {text, expected}
    }
  }
}

// Either slot can choose the host on either branch, but only invoked slots matter.
function* choices() {
  const names = ['one', 'two', 'read']
  for (const a of names) for (const b of names) {
    for (const c of names) for (const d of names) {
      for (const used of [0, 1, 2, 3]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(fn one [] i32/T 1)
(fn two [] i32/T 2)
(fn invoke [(f (-> i32/T)) (g (-> i32/T))] i32/T
  (+ ${used & 1 ? '(f)' : '0'} ${used & 2 ? '(g)' : '0'}))
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    (left (if flag ${a} ${b}))
    (right (if flag ${c} ${d}))]
    (invoke :g right :f left)))`
        const expected = [[a, c], [b, d]].some(pair =>
          pair.some((name, slot) => (used & (1 << slot)) && name === 'read'))
        yield {text, expected}
      }
    }
  }
}

// The guard, its fallback and the other case have distinct executable witnesses.
function* matches() {
  const names = ['one', 'two', 'read']
  for (const a of names) for (const b of names) for (const c of names) {
    for (const guard of [false, true]) for (const invoke of [false, true]) {
      const text = `(import/fn read "env" "read" [] i32/T)
(enum Choice (Pick bool/T) (Other))
(fn one [] i32/T 1)
(fn two [] i32/T 2)
(fn enabled [(flag bool/T)] bool/T ${guard ? '(do (read) flag)' : 'flag'})
(fn invoke [(f (-> i32/T))] i32/T ${invoke ? '(f)' : '0'})
(fn root [(n i32/T)] i32/T :effects []
  (let/* [
    (choice (if (= n 2) (variant Choice Other) (variant Choice Pick (= n 0))))
    (selected (match choice
      ((Pick flag) :when (enabled flag) (let alias ${a} alias))
      ((Pick _) (do () ${b}))
      ((Other) ${c})))]
    (invoke selected)))`
      const input = [a, b, c].findIndex((target, n) =>
        (n !== 2 && guard) || (invoke && target === 'read'))
      yield {text, expected: input !== -1, input}
    }
  }
}

// The caller permits both imports but the callback slot may allow only one.
function* permissions() {
  yield* permissionCases(false)
}

function* native() {
  yield* permissionCases(true)
}

// Construction and replacement require the same proof, including for discarded records.
// Declare the alias after its use so discovery cannot depend on declaration order.
function* storageContracts(examples) {
  for (const example of examples) {
    yield example
    const text = example.text.replace(/^\((?:struct|enum) .+$/m, declaration => {
      const [callback] = declaration.match(/\((->|FnRef) i32\/T :effects \[[^\]]*\]\)/)
      const alias = '(type/alias (Hook A) ' + callback.replace('i32/T', 'A') + ')'
      const optional = '(o/T ' + callback + ')'
      if (declaration.includes(optional)) {
        return declaration.replace(optional, '(Maybe i32/T)') + '\n' + alias + '\n(type/alias (Maybe A) (o/T (Hook A)))'
      }
      return declaration.replace(callback, '(Hook i32/T)') + '\n' + alias
    })
    assert.notEqual(text, example.text)
    yield {...example, text, replay: example.expected ? example.replay : text, sameAsPrevious: true}
  }
}

// The read happens while choosing a callback and tick runs only on invocation.
function* storageSetup() {
  for (const shape of ['nested', 'result', 'direct']) {
    const hook = '(-> i32/T :effects [tick])'
    const closure = '(lambda [] (tick))'
    const [type, yes, no, invoke] = {
      nested: [`(o/T (o/T ${hook}))`, `(variant _ Some (variant _ Some ${closure}))`,
        '(variant _ None)', '(match value ((Some (Some f)) (f)) (_ 5))'],
      result: [`(r/T i32/T ${hook})`, `(variant _ Err ${closure})`,
        '(variant _ Ok 5)', '(match value ((Err f) (f)) ((Ok n) n))'],
      direct: [hook, closure, '(lambda [] 5)', '(value)'],
    }[shape]
    const choices = [
      `(match flag (_ :when (do (read) flag) ${yes}) (_ ${no}))`,
      `(match (do (read) flag) (true ${yes}) (false ${no}))`,
      `(if (do (read) flag) ${yes} ${no})`,
      `(do (read) (if flag ${yes} ${no}))`,
      `(let n (read) (if (and flag (= n 7)) ${yes} ${no}))`,
      `(select ${yes} ${no} (do (read) flag))`,
      `(if flag ${yes} ${no})`,
    ]
    for (const value of choices) for (const write of ['new', 'copy', 'set', 'variant', 'apply']) {
      const event = write === 'variant' || write === 'apply'
      const init = {
        new: `(new Box ${value})`,
        copy: `(with (new Box ${no}) {run ${value}})`,
        set: `(let b (new Box ${no}) (do (set b run ${value}) b))`,
        variant: `(variant Event Run ${value})`,
        apply: `(apply (variant/fn Event Run) ${value})`,
      }[write]
      const decl = event ? '(enum Event (Run Hook))' : `(struct Box [(${write === 'set' ? 'mut ' : ''}run Hook)])`
      const consume = event ? `(match item ((Run value) ${invoke}))` : `(let value (get item run) ${invoke})`
      for (const used of [false, true]) {
        const expected = value.includes('(read)')
        const bound = used ? ['tick'] : []
        const header = ` :effects [${bound.join(' ')}] `
        const text = `(import std/option :as o)
(import std/result :as r)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(type/alias Hook ${type})
${decl}
(fn root [(flag bool/T)] i32/T${header}(let item ${init} ${used ? consume : '0'}))`
        const unbounded = text.replace(header, ' ')
        const names = expected ? ['read', ...bound] : bound
        const report = '(effects' + names.map(name => `\n  (import/fn "env" "${name}" (path "root" "${name}"))`).join('') + ')'
        const runs = [0, 1].map(input => ({input, calls: Number(expected), ticks: used ? input : 0,
          result: !used ? 0 : input ? 11 : 5}))
        yield {text, expected, bound, via: '', report, runs, unbounded, replay: expected ? unbounded : text}
      }
    }
  }
}

function* resultStorageTypes() {
  for (const tag of ['Ok', 'Err']) for (const native of [false, true]) {
    const id = tag + (native ? 'Native' : 'Closure')
    const type = (item, clause) => {
      const hook = `(${native ? 'FnRef' : '->'} ${item}${clause})`
      return tag === 'Ok' ? `(r/T ${hook} i32/T)` : `(r/T i32/T ${hook})`
    }
    yield {id, tag, native, type, other: tag === 'Ok' ? 'Err' : 'Ok'}
  }
}

function* resultStorageLibrary() {
  yield '(import std/result :as r)'
  yield '(import std/option :as o)'
  yield '(import/fn read "env" "read" [] i32/T)'
  yield '(import/fn tick "env" "tick" [] i32/T)'
  yield '(type/alias Pair (r/T (-> i32/T :effects [read]) (FnRef i32/T :effects [tick])))'
  const plain = '(r/T (-> i32/T) (FnRef i32/T))'
  for (const [prefix, type] of [['Paired', 'Pair'], ['PlainPaired', plain],
    ['PairedOption', '(o/T (o/T Pair))'], ['PlainPairedOption', `(o/T (o/T ${plain}))`]]) {
    yield `(struct ${prefix}Box [(run ${type})])`
    yield `(struct ${prefix}Cell [(mut run ${type})])`
    yield `(enum ${prefix}Event (Run ${type}))`
  }
  for (const {id, type} of resultStorageTypes()) {
    for (const [prefix, field] of [['Inline', type('i32/T', ' :effects [read]')],
      ['Alias', `(Task${id} i32/T)`], ['Plain', type('i32/T', '')]]) {
      yield `(struct ${prefix}Box${id} [(run ${field})])`
      yield `(struct ${prefix}Cell${id} [(mut run ${field})])`
      yield `(enum ${prefix}Event${id} (Run ${field}))`
    }
    yield `(type/alias (Task${id} A) ${type('A', ' :effects [read]')})`
  }
}

// Store the same mixed callback pair through immutable, mutable and enum boundaries.
function* pairedStorage(wrapped = false) {
  const type = wrapped ? 'store/PairedOption' : 'store/Paired'
  const pattern = inner => wrapped ? `(Some (Some ${inner}))` : inner
  for (const write of ['set', 'new', 'with', 'variant', 'apply']) {
    const event = write === 'variant' || write === 'apply'
    for (const mode of ['both', 'ok', 'err', 'drop']) {
      const success = mode === 'both' || mode === 'ok'
      const failure = mode === 'both' || mode === 'err'
      for (const [yes, no, setup] of [['read', 'read', false], ['tick', 'tick', false],
        ['read', 'tick', true], ['read', 'tick', false]]) {
        const expected = yes === no
        const choice = `(if flag (variant _ Ok (lambda [] (store/${yes}))) (variant _ Err (ref/func store/${no})))`
        const task = wrapped ? `(variant _ Some (variant _ Some ${choice}))` : choice
        const value = setup ? `(do (store/tick) ${task})` : task
        const initial = wrapped ? '(variant _ None)' : '(variant _ Ok (lambda [] 0))'
        const init = {
          set: `(let b (new ${type}Cell ${initial}) (do (let alias b (set alias run ${value})) b))`,
          new: `(new ${type}Box ${value})`,
          with: `(with (new ${type}Box ${initial}) {run ${value}})`,
          variant: `(variant ${type}Event Run ${value})`,
          apply: `(apply (variant/fn ${type}Event Run) ${value})`,
        }[write]
        const stored = event ? '(match b ((Run task) task))' : '(get b run)'
        const ok = `(${pattern('(Ok f)')} ${success ? '(f)' : '0'})`
        const err = `(${pattern('(Err g)')} ${failure ? '(apply g)' : '0'})`
        const consume = mode === 'drop' ? '0' : `(match ${stored} ${ok} ${err}${wrapped ? ' (_ 0)' : ''})`
        const grants = [success && 'store/read', (failure || setup) && 'store/tick'].filter(Boolean)
        const effects = expected ? '' : ` :effects [${grants.join(' ')}]`
        const text = `(import store)
(import std/result :as r)
(fn root [(flag bool/T)] i32/T${effects} (let b ${init} ${consume}))`
        const runs = [0, 1].map(input => {
          const used = input ? success : failure
          const read = (input ? yes : no) === 'read'
          return {input, calls: Number(used && read), ticks: Number(setup) + Number(used && !read),
            result: !used ? 0 : read ? 7 : 11}
        })
        yield {text, expected, runs, input: Number(yes === 'tick'), denied: [yes],
          slot: event ? "callback payload 'Run[1]'" : "callback field 'run'",
          bound: [yes === 'tick' ? 'store/read' : 'store/tick'],
          replay: expected ? text.replaceAll('store/Paired', 'store/PlainPaired') : text}
      }
    }
  }
}

function* optionalResultStorage() {
  yield* pairedStorage(true)
}

function* resultFields() {
  yield* resultStorage('Box', ['new', 'with'])
}

function* resultWrites() {
  yield* resultStorage('Cell', ['set'])
}

function* resultPayloads() {
  yield* resultStorage('Event', ['variant', 'apply'])
}

// Read through an imported declaration and forward either case through early propagation.
function* resultStorage(container, writes) {
  for (const {id, tag, native, type, other} of resultStorageTypes()) {
    for (const write of writes) for (const mode of container === 'Event' ? ['pattern', 'drop'] : ['get', 'pattern', 'drop']) {
      for (const target of ['tick', 'store/read', 'local']) for (const alias of [false, true]) {
        const name = 'store/' + (alias ? 'Alias' : 'Inline') + container + id
        const callback = native ? `(ref/func ${target})` : `(lambda [] (${target}))`
        const data = `(variant _ ${other} 5)`
        const value = `(if flag (variant _ ${tag} ${callback}) ${data})`
        const init = {
          new: `(new ${name} ${value})`,
          with: `(with (new ${name} ${data}) {run ${value}})`,
          set: `(let b (new ${name} ${data}) (do (let alias b (set alias run ${value})) b))`,
          variant: `(variant ${name} Run ${value})`,
          apply: `(apply (variant/fn ${name} Run) ${value})`,
        }[write]
        const read = container === 'Event' ? '(match b ((Run task) task))'
          : mode === 'get' ? '(get b run)' : '(let {run task} b task)'
        const used = mode !== 'drop'
        const consume = used ? `(match (forward b) ((${tag} f) (apply f)) ((${other} n) n))` : '0'
        const expected = target === 'tick'
        const effects = expected ? 'store/read tick' : used ? 'store/read' : ''
        const text = `(import store)
(import std/result :as r)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn/private forward [(b ${name})] ${type('i32/T', ' :effects [store/read]')} :effects []
  (variant _ Ok (try/result ${read})))
(fn root [(flag bool/T)] i32/T :effects [${effects}] (let b ${init} ${consume}))`
        const runs = [0, 1].map(input => {
          const active = used && Boolean(input)
          return {input, calls: Number(active && target === 'store/read'), ticks: Number(active && expected),
            result: !used ? 0 : !active ? 5 : expected ? 11 : target === 'local' ? 42 : 7}
        })
        const replay = expected ? text.replaceAll(name, 'store/Plain' + container + id)
          .replace(' :effects [store/read]', '').replace(' :effects [store/read tick]', '') : text
        const example = {text, replay, expected, runs, input: 1, slot: 1, bound: ['store/read'], denied: ['tick']}
        yield example
        // Hold the nominal storage type fixed while varying the forwarding signature.
        const named = text.replace(type('i32/T', ' :effects [store/read]'), `(store/Task${id} i32/T)`)
        yield {...example, text: named, replay: expected ? replay : named, sameAsPrevious: true}
      }
    }
  }
}

function* fieldBounds() {
  yield* storageContracts(inlineFieldBounds())
}

function* inlineFieldBounds() {
  for (const bound of [[], ['read']]) for (const raw of [false, true]) {
    const clause = ` :effects [${bound.join(' ')}]`
    const ref = name => raw ? `(ref/func ${name})` : name
    for (const copy of [false, true]) for (const indirect of [false, true]) {
      for (const mode of ['get', 'pattern', 'discard']) for (const name of ['local', 'read', 'tick']) {
        const value = !indirect ? ref(name) : raw ? `(let g ${ref(name)} g)` : `(lambda [] (${name}))`
        const make = copy ? `(with (new Hooks ${ref('local')}) {run ${value}})` : `(new Hooks ${value})`
        const body = mode === 'get' ? '(apply (get h run))'
          : mode === 'pattern' ? '(let {run f} h (apply f))' : '0'
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(struct Hooks [(run (${raw ? 'FnRef' : '->'} i32/T${clause}))])
(fn root [] i32/T :effects [read tick] (let h ${make} ${body}))`
        const expected = name !== 'local' && !bound.includes(name)
        const used = mode !== 'discard'
        const runs = [{calls: Number(used && name === 'read'), ticks: Number(used && name === 'tick'),
          result: used ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}]
        yield {text, bound, denied: expected ? [name] : [], expected, runs,
          replay: expected ? text.replace(clause, '').replace(' :effects [read tick]', '') : text}
      }
    }
  }
}

// Named optional construction wraps a payload while positional construction and copies take an option.
function* optionalFields() {
  yield* storageContracts(inlineOptionalFields())
}

function* inlineOptionalFields() {
  for (const bound of [[], ['read']]) for (const raw of [false, true]) {
    const clause = ` :effects [${bound.join(' ')}]`
    for (const modifier of ['', ' :optional', ' :default (variant _ None)']) {
      for (const mode of ['named', 'positional', 'copy']) for (const used of [true, false]) {
        for (const name of ['local', 'read', 'tick', null]) {
          const value = raw ? `(ref/func ${name})` : `(lambda [] (${name}))`
          const option = name ? `(variant _ Some ${value})` : '(variant _ None)'
          const fields = !name && modifier ? '{}' : `{run ${modifier === ' :optional' ? value : option}}`
          const make = mode === 'named' ? `(new Hooks ${fields})` : mode === 'positional' ? `(new Hooks ${option})`
            : `(with (new Hooks (variant _ None)) {run ${option}})`
          const invoke = '(match (get h run) ((Some f) (apply f)) ((None) 0))'
          const text = `(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(struct Hooks [(run (o/T (${raw ? 'FnRef' : '->'} i32/T${clause}))${modifier})])
(fn root [] i32/T :effects [read tick] (let h ${make} ${used ? invoke : '0'}))`
          const expected = name !== null && name !== 'local' && !bound.includes(name)
          const runs = [{calls: Number(used && name === 'read'), ticks: Number(used && name === 'tick'),
            result: used && name ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}]
          yield {text, bound, denied: expected ? [name] : [], expected, runs,
            replay: expected ? text.replace(clause, '').replace(' :effects [read tick]', '') : text}
        }
      }
    }
  }
}

// Replace a known local callback through one reference and observe the record through another.
function* fieldWrites() {
  yield* storageContracts(inlineFieldWrites())
}

function* inlineFieldWrites() {
  for (const bound of [[], ['read']]) for (const raw of [false, true]) {
    const clause = ` :effects [${bound.join(' ')}]`
    const callback = `(${raw ? 'FnRef' : '->'} i32/T${clause})`
    for (const optional of [false, true]) for (const alias of [false, true]) {
      const type = optional ? `(option/T ${callback})` : callback
      const wrap = value => optional ? `(variant _ Some ${value})` : value
      const initial = wrap(raw ? '(ref/func local)' : 'local')
      for (const mode of ['get', 'pattern', 'discard']) for (const name of ['local', 'read', 'tick', null]) {
        if (!optional && !name) continue
        const rhs = name ? wrap(raw ? `(ref/func ${name})` : `(lambda [] (${name}))`) : '(variant _ None)'
        const read = mode === 'get' ? '(get h run)' : 'value'
        const invoke = optional ? `(match ${read} ((Some f) (apply f)) ((None) 0))` : `(apply ${read})`
        const used = mode !== 'discard'
        const body = !used ? '0' : mode === 'get' ? invoke : `(let {run value} h ${invoke})`
        const write = `(set ${alias ? 'other' : 'h'} run ${rhs})`
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(struct Hooks [(mut run ${type})])
(fn root [] i32/T :effects [read tick]
  (let h (new Hooks ${initial}) (do ${alias ? `(let other h ${write})` : write} ${body})))`
        const expected = name !== null && name !== 'local' && !bound.includes(name)
        const runs = [{calls: Number(used && name === 'read'), ticks: Number(used && name === 'tick'),
          result: used && name ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}]
        yield {text, bound, denied: expected ? [name] : [], expected, runs,
          replay: expected ? text.replace(clause, '').replace(' :effects [read tick]', '') : text}
      }
    }
  }
}

// A case can carry its callback in either slot and a discarded constructor still needs a proof.
function* payloadBounds() {
  yield* storageContracts(inlinePayloadBounds())
}

function* inlinePayloadBounds() {
  for (const bound of [[], ['read']]) for (const raw of [false, true]) {
    const clause = ` :effects [${bound.join(' ')}]`
    const callback = `(${raw ? 'FnRef' : '->'} i32/T${clause})`
    for (const slot of [1, 2]) for (const indirect of [false, true]) {
      const pair = (value, other) => slot === 1 ? `${value} ${other}` : `${other} ${value}`
      const construct = indirect ? 'apply (variant/fn Event Run)' : 'variant Event Run'
      for (const used of [true, false]) for (const optional of [false, true]) {
        const type = optional ? `(option/T ${callback})` : callback
        const invoke = optional ? '(match value ((Some f) (apply f)) ((None) 0))' : '(apply value)'
        for (const name of ['local', 'read', 'tick', null]) {
          if (!optional && !name) continue
          const target = raw ? `(ref/func ${name})` : `(lambda [] (${name}))`
          const value = !name ? '(variant _ None)' : optional ? `(variant _ Some ${target})` : target
          const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(enum Event (Run ${pair(type, 'i32/T')}) (Idle))
(fn/private use [(e Event)] i32/T
  (match e ((Run ${pair('value', '_')}) ${invoke}) ((Idle) 0)))
(fn root [] i32/T :effects [read tick]
  (let event (${construct} ${pair(value, '1')}) ${used ? '(use event)' : '0'}))`
          const expected = name !== null && name !== 'local' && !bound.includes(name)
          const runs = [{calls: Number(used && name === 'read'), ticks: Number(used && name === 'tick'),
            result: used && name ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}]
          yield {text, slot, bound, denied: expected ? [name] : [], expected, runs,
            replay: expected ? text.replace(clause, '').replace(' :effects [read tick]', '') : text}
        }
      }
    }
  }
}

// The same alias must protect calls before and after a generic specialization.
function* constructorAliases() {
  yield* storageContracts(inlineConstructorAliases())
}

function* inlineConstructorAliases() {
  for (const owner of ['Event', '(Event i32/T)']) for (const raw of [false, true]) {
    for (const optional of [false, true]) for (const apply of [false, true]) {
      const callback = `(${raw ? 'FnRef' : '->'} i32/T :effects [read])`
      const type = optional ? `(option/T ${callback})` : callback
      const invoke = optional ? '(match value ((Some f) (apply f)) ((None) 0))' : '(apply value)'
      const wrap = target => optional ? `(variant option/T Some ${target})` : target
      for (const used of [true, false]) for (const name of ['local', 'read', 'tick']) {
        const target = raw ? `(ref/func ${name})` : `(lambda [] (${name}))`
        const first = owner === 'Event' ? 'true' : '1'
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(enum (Event A) (Run A ${type}) (Idle))
(fn root [] i32/T :effects [read tick]
  (let/* [
    (make (variant/fn ${owner} Run))
    (alias make)
    (_ (make ${first} ${wrap(raw ? '(ref/func local)' : 'local')}))
    (event (${apply ? 'apply ' : ''}alias 2 ${wrap(target)}))]
    ${used ? `(match event ((Run _ value) ${invoke}) ((Idle) 0))` : '0'}))`
        const expected = name === 'tick'
        const runs = [{calls: Number(used && name === 'read'), ticks: Number(used && expected),
          result: used ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}]
        yield {text, expected, bound: ['read'], denied: ['tick'], runs,
          replay: expected ? text.replace(' :effects [read]', '').replace(' :effects [read tick]', '') : text}
      }
    }
  }
}

// Compare explicit types with a generic alias declared in the receiving library.
function* guardHelpers() {
  for (const kind of ['->', 'FnRef']) for (const mode of ['invoke', 'defer', 'ignore']) {
    const base = mode + (kind === 'FnRef' ? '-native' : '-closure')
    const alias = kind === 'FnRef' ? 'Native' : 'Hook'
    const signature = (name, type, checked) => {
      const call = '(match f ((Some (Some g)) (apply g)) (_ 0))'
      const output = mode === 'defer' ? (checked ? '(-> i32/T :effects [read]) :effects []' : '(-> i32/T)') : 'i32/T'
      const body = mode === 'ignore' ? '0' : mode === 'defer' ? `(lambda [] ${call})` : call
      return `(fn ${name} [(f (o/T ${type}) :optional)] ${output} ${body})`
    }
    yield {base, kind, mode, code: [
      signature(base, `(o/T (${kind} i32/T :effects [read]))`, true),
      signature(base + '-alias', `(${alias} i32/T)`, true),
      signature(base + '-unchecked', `(o/T (${kind} i32/T))`, false),
    ]}
  }
}

function* guardLibrary() {
  yield '(import std/option :as o)'
  yield '(import/fn read "env" "read" [] i32/T)'
  for (const {code} of guardHelpers()) yield* code
  yield '(type/alias (Hook A) (o/T (-> A :effects [read])))'
  yield '(type/alias (Native A) (o/T (FnRef A :effects [read])))'
}

function* resultGuards() {
  for (const tag of ['Ok', 'Err']) for (const kind of ['->', 'FnRef']) for (const used of [true, false]) {
    const base = [used ? 'invoke' : 'ignore', tag.toLowerCase(), kind === '->' ? 'closure' : 'native'].join('-')
    const alias = tag + (kind === '->' ? 'Closure' : 'Native')
    const other = tag === 'Ok' ? 'Err' : 'Ok'
    const wrap = item => tag === 'Ok' ? `(r/T ${item} i32/T)` : `(r/T i32/T ${item})`
    const body = used ? `(match f ((${tag} g) (apply g)) ((${other} n) n))` : '0'
    const helper = (suffix, type) => `(fn ${base}${suffix} [(f ${type})] i32/T ${body})`
    yield {base, tag, other, kind, used, code: [
      ...(used ? [`(type/alias (${alias} A) ${wrap(`(${kind} A :effects [read])`)})`] : []),
      helper('', wrap(`(${kind} i32/T :effects [read])`)),
      helper('-alias', `(${alias} i32/T)`),
      helper('-unchecked', wrap(`(${kind} i32/T)`)),
    ]}
  }
}

function* resultLibrary() {
  yield '(import std/result :as r)'
  yield '(import/fn read "env" "read" [] i32/T)'
  for (const {code} of resultGuards()) yield* code
}

function* resultBounds() {
  for (const {base, tag, other, kind, used} of resultGuards()) {
    for (const target of ['tick', 'task/read', 'local']) for (const mode of ['choice', 'present', 'absent']) {
      const callback = kind === 'FnRef' ? `(ref/func ${target})` : target
      const present = `(variant _ ${tag} ${callback})`
      const setup = mode === 'absent'
      const absent = `(variant _ ${other} ${setup ? '(' + target + ')' : '5'})`
      const value = mode === 'choice' ? `(if flag ${present} ${absent})` : mode === 'present' ? present : absent
      for (const alias of [false, true]) {
        const helper = 'task/' + base + (alias ? '-alias' : '')
        const text = `(import std/result :as r)
(import task)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn root [(flag bool/T)] i32/T :effects [task/read tick] (${helper} ${value}))`
        const expected = target === 'tick' && mode !== 'absent'
        const runs = [0, 1].map(input => {
          const active = mode === 'choice' ? Boolean(input) : mode === 'present'
          const ticks = Number((setup || used && active) && target === 'tick')
          const calls = Number((setup || used && active) && target === 'task/read')
          return {input, calls, ticks, result: !used ? 0 : !active && !setup ? 5 : ticks ? 11 : calls ? 7 : 42}
        })
        yield {text, expected, bound: ['task/read'], denied: ['tick'], runs, input: 1, sameAsPrevious: alias,
          replay: expected ? text.replace(helper, 'task/' + base + '-unchecked').replace(' :effects [task/read tick]', '') : text}
      }
    }
  }
}

function* nestedBounds() {
  for (const {base, kind, mode} of guardHelpers()) {
    for (const target of ['tick', 'guard/read', 'local', 'absent', 'omitted']) {
      const callback = kind === 'FnRef' ? `(ref/func ${target})` : target
      const value = target === 'absent' ? '(variant _ None)' : `(variant _ Some ${callback})`
      for (const indirect of [false, true]) for (const alias of [false, true]) {
        const omitted = target === 'omitted'
        const setup = !omitted && target !== 'tick'
        const arg = setup ? `(do (tick) ${value})` : value
        const helper = 'guard/' + base + (alias ? '-alias' : '')
        const call = indirect ? `(apply ${helper} ${omitted ? '(variant _ None)' : `(variant _ Some ${arg})`})`
          : `(${helper}${omitted ? '' : ' :f ' + arg})`
        const text = `(import std/option)
(import guard)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T :effects [guard/read tick] ${mode === 'defer' ? `(apply ${call})` : call})`
        const expected = target === 'tick'
        const used = mode !== 'ignore'
        const calls = Number(used && target === 'guard/read')
        const ticks = Number(setup) + Number(used && expected)
        const result = used && target === 'local' ? 42 : used && expected ? 11 : calls * 7
        yield {text, expected, bound: ['guard/read'], denied: ['tick'], runs: [{calls, ticks, result}],
          replay: expected ? text.replace(helper, 'guard/' + base + '-unchecked').replace(' :effects [guard/read tick]', '') : text,
          sameAsPrevious: alias}
      }
    }
  }
}

// Keep the alias in the replay when dropping a rejected bound.
function* wrappedBounds(example, wrapper, arrow, clause) {
  const {text, expected} = example
  const alias = `(type/alias (Hook A) (${arrow} A${clause}))`
  const hook = text.replace(`(${arrow} i32/T${clause})`, '(Hook i32/T)') + '\n' + alias
  const payload = `(${wrapper} (Hook i32/T))`
  const whole = hook.replace(payload, '(Maybe i32/T)') + `\n(type/alias (Maybe A) (${wrapper} (Hook A)))`
  assert.ok(hook.includes(payload) && whole.includes(`${example.slot ?? 'f'} (Maybe i32/T)`))
  for (const variant of [text, hook, whole]) {
    const replay = expected ? variant.replace(clause, '') : variant
    yield {...example, text: variant, unbounded: variant, replay, sameAsPrevious: variant !== text}
  }
}

function* optionalBounds() {
  for (const bound of [[], ['read']]) for (const raw of [false, true]) {
    const clause = ` :effects [${bound.join(' ')}]`
    const invoke = raw ? '(apply g)' : '(g)'
    for (const used of [true, false]) for (const mode of ['', ' :optional', ' :default (variant _ None)']) {
      for (const name of ['local', 'read', 'tick', null]) for (const indirect of [false, true]) {
        const value = raw ? `(ref/func ${name})` : name
        const option = name ? `(variant option/T Some ${value})` : '(variant option/T None)'
        const call = indirect ? `(apply helper ${option})` : mode && !name ? '(helper)'
          : `(helper :f ${mode === ' :optional' ? value : option})`
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn/private helper [(f (option/T (${raw ? 'FnRef' : '->'} i32/T${clause}))${mode})] i32/T
  ${used ? `(match f ((Some g) ${invoke}) ((None) 0))` : '0'})
(fn root [] i32/T :effects [read tick] ${call})`
        const expected = name !== null && name !== 'local' && !bound.includes(name)
        const runs = [{calls: Number(used && name === 'read'), ticks: Number(used && name === 'tick'),
          result: used && name ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0}]
        yield* wrappedBounds({text, bound, denied: expected ? [name] : [], expected, runs},
          'option/T', raw ? 'FnRef' : '->', clause)
      }
    }
  }
}

function* nullableBounds() {
  for (const bound of [[], ['read']]) for (const arrow of ['->', 'FnRef']) {
    const clause = ` :effects [${bound.join(' ')}]`
    const type = `(Nullable (${arrow} i32/T${clause}))`
    const absent = `(ref/null (${arrow} i32/T))`
    const ref = name => `(ref/nullable ${arrow === '->' ? name : `(ref/func ${name})`})`
    for (const site of ['invoke', 'ignore', 'field', 'write']) for (const name of ['local', 'read', 'tick', null]) {
      const fallback = name === 'tick' && bound.includes('read') ? 'read' : null
      const value = name ? `(if flag ${ref(name)} ${fallback ? ref(fallback) : absent})` : absent
      const used = site !== 'ignore'
      const field = site === 'field' || site === 'write'
      const invoke = `(match ${field ? '(get h run)' : 'f'} ((non-null g) (apply g)) (null 0))`
      const declaration = field ? `(struct Hooks [(${site === 'write' ? 'mut ' : ''}run ${type})])`
        : `(fn/private helper [(f ${type})] i32/T ${used ? invoke : '0'})`
      const body = site === 'write' ? `(let h (new Hooks ${absent}) (do (set h run ${value}) ${invoke}))`
        : field ? `(let h (new Hooks ${value}) ${invoke})` : `(helper ${value})`
      const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
${declaration}
(fn root [(flag bool/T)] i32/T ${body})`
      const expected = name !== null && name !== 'local' && !bound.includes(name)
      const runs = [fallback, name].map((choice, input) => {
        const target = used ? choice : null
        return {input, calls: Number(target === 'read'), ticks: Number(target === 'tick'),
          result: target === 'read' ? 7 : target === 'tick' ? 11 : target ? 42 : 0}
      })
      // A checked field exposes its bound while a call with a known argument can be more precise.
      const report = field ? resultReport(['root'], [], bound) : resultReport(['root', 'helper'], [], used ? [name] : [])
      const reports = field ? undefined : {helper: resultReport(['helper'], [], used ? bound : [])}
      const queries = field || expected ? undefined : [['4 13', `(-> ${type} i32/T)`]]
      const example = {text, expected, bound, denied: expected ? [name] : [], runs, input: 1,
        slot: field ? 'run' : 'f', report: expected ? undefined : report, reports, queries}
      yield* wrappedBounds(example, 'Nullable', arrow, clause)
    }
  }
}

function* permissionCases(raw) {
  const bounds = [['read'], ['tick'], ['tick', 'read']]
  if (raw) bounds.push([])
  for (const bound of bounds) {
    const clause = ` :effects [${bound.join(' ')}]`
    for (const used of [true, false]) for (const left of ['local', 'read', 'tick']) {
      for (const right of ['local', 'read', 'tick']) for (const indirect of [false, true]) {
        const ref = name => raw ? `(ref/func ${name})` : name
        const target = `(if flag ${ref(left)} ${ref(right)})`
        const argument = !indirect ? target : raw
          ? `(let g (select ${ref(left)} ${ref(right)} flag) g)`
          : `(let g ${target} (lambda [] (g)))`
        const invoke = raw ? '(apply f)' : '(f)'
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
(fn/private helper [(f (${raw ? 'FnRef' : '->'} i32/T${clause}))] i32/T ${used ? invoke : '0'})
(fn root [(flag bool/T)] i32/T :effects [read tick] (helper ${argument}))`
        const denied = [left, right].filter(name => name !== 'local' && !bound.includes(name))
        const expected = denied.length > 0
        const runs = [right, left].map((name, input) => ({
          input, calls: Number(used && name === 'read'), ticks: Number(used && name === 'tick'),
          result: used ? (name === 'local' ? 42 : name === 'read' ? 7 : 11) : 0,
        }))
        yield {text, bound, denied, expected, runs, input: Number(denied.includes(left)),
          replay: expected ? text.replace(clause, '') : text}
      }
    }
  }
}

// A permissive caller visits the same helper before the root with the tested bound.
function* allowances() {
  const names = ['read', 'write', 'tick']
  for (let used = 0; used < 8; used++) for (let allowed = 0; allowed < 8; allowed++) {
    const exact = names.filter((_, i) => used & (1 << i))
    const bound = names.filter((_, i) => allowed & (1 << i))
    const denied = names.filter((_, i) => (used & ~allowed) & (1 << i))
    const text = [
      ...names.map(name => `(import/fn ${name} "env" "${name}" [] i32/T)`),
      '(fn helper [] i32/T',
      '  (do ' + names.map((name, i) => used & (1 << i) ? `(${name})` : '0').join(' ') + '))',
      `(fn exact [] i32/T :effects [${exact.join(' ')}] (helper))`,
      `(fn wide [] i32/T :effects [${names.join(' ')}] (helper))`,
      `(fn root [] i32/T :effects [${bound.join(' ')}] (helper))`,
    ].join('\n')
    yield {text, expected: denied.length > 0, denied, bound}
  }
}

// Check a helper first with abstract slots and then with actual callbacks in reverse label order.
function* delegation() {
  const imports = ['read', 'tick']
  const names = ['local', ...imports]
  for (const f of names) for (const g of names) {
    for (let used = 0; used < 4; used++) for (let allowed = 0; allowed < 4; allowed++) {
      const bound = imports.filter((_, i) => allowed & (1 << i))
      const denied = [f, g].filter((name, i) =>
        (used & (1 << i)) && name !== 'local' && !bound.includes(name))
      const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn helper [(f (-> i32/T)) (g (-> i32/T))] i32/T :effects [(call f) (call g)]
  (+ ${used & 1 ? '(f)' : '0'} ${used & 2 ? '(g)' : '0'}))
(fn root [] i32/T :effects [${bound.join(' ')}] (helper :g ${g} :f ${f}))`
      yield {text, expected: denied.length > 0, denied, bound}
    }
  }
}

// Check the helper's grant independently of the caller's import bound.
function* distinctRows() {
  yield* casePermissions(false)
}

// Build the expected report from the calls that can occur in either execution.
function resultReport(path, tags, imports) {
  const steps = path.map(name => JSON.stringify(name)).join(' ')
  const rows = tags.map(tag => `(callback "task" (case "${tag}") (path ${steps}))`)
  for (const name of new Set(imports)) {
    if (name && name !== 'local') rows.push(`(import/fn "env" "${name}" (path ${steps} "${name}"))`)
  }
  return rows.length ? `(effects\n  ${rows.sort().join('\n  ')})` : '(effects)'
}

// The fixed case is an argument obligation even when the callee only uses the named row.
function wrapResult(head, depth, value) {
  return `(${head} `.repeat(depth) + value + ')'.repeat(depth)
}

function* mixedResultInputs() {
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const depth of [2, 1, 0]) for (const tag of ['Ok', 'Err']) for (const open of ['->', 'FnRef']) for (const fixed of ['->', 'FnRef']) {
    const option = (head, value) => wrapResult(head, depth, value)
    const other = tag === 'Ok' ? 'Err' : 'Ok'
    const wrap = (a, b) => option('option/T', tag === 'Ok' ? `(r/T ${a} ${b})` : `(r/T ${b} ${a})`)
    for (const grant of ['tick', '']) for (const relay of [false, true]) {
      const type = row => wrap(`(${open} i32/T :effects [${row}])`, `(${fixed} i32/T :effects [${grant}])`)
      const row = `(row 0 ${tag})`
      for (const mode of ['both', 'row', 'fixed', 'discard']) {
        const run = mode === 'both' || mode === 'row'
        const fallback = mode === 'both' || mode === 'fixed'
        const effects = [fallback && grant, run && row].filter(Boolean).join(' ')
        const arrow = `(-> ${type(row)} i32/T :effects [${effects}])`
        const arms = `(${option('Some', `(${tag} h)`)} ${run ? '(apply h)' : '0'}) (${option('Some', `(${other} g)`)} ${fallback ? '(apply g)' : '0'})`
        const body = mode === 'discard' ? '0' : `(match task ${arms}${depth ? ' (_ 0)' : ''})`
        const name = relay ? 'pass' : 'use'
        const helper = (name, code) => `(fn/private ${name} [(task ${type('(row E)')})] i32/T :effects [(row E) ${grant}] ${code})`
        for (const invalid of [true, false]) {
          const target = invalid ? 'read' : grant || 'local'
          const value = option('variant _ Some', `(if flag (variant _ ${tag} ${ref(open, 'read')}) (variant _ ${other} ${ref(fixed, target)}))`)
          const program = `(import std/result :as r)${depth ? ' (import std/option)' : ''}
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
${helper('use', body)}
${helper('pass', '(use task)')}
(fn local [] i32/T 42)
(fn root [(flag bool/T)] i32/T (${name} ${value}))`
          const runs = [0, 1].map(input => {
            const invoked = input ? run && 'read' : fallback && target
            return {input, calls: Number(invoked === 'read'), ticks: Number(invoked === 'tick'),
              result: !invoked ? 0 : invoked === 'read' ? 7 : invoked === 'tick' ? 11 : 42}
          })
          const tags = run ? [tag] : []
          const fixedCalls = fallback ? [target] : []
          const reports = {
            use: resultReport(['use'], tags, fixedCalls),
            pass: resultReport(['pass', 'use'], tags, fixedCalls),
          }
          const report = resultReport(relay ? ['root', 'pass', 'use'] : ['root', 'use'], [], [run && 'read', ...fixedCalls])
          if (invalid) {
            const replay = program.replaceAll(`:effects [${grant}]`, ':effects [read]').replaceAll(`[(row E) ${grant}]`, '[(row E) read]')
            yield {text: program, replay, runs, reports, report, unbounded: replay, expected: true, bound: grant ? [grant] : [], input: 0, slot: 'task'}
          } else {
            for (const expected of run ? [true, false] : [false]) {
              const bound = [fallback && grant, run && !expected && 'read'].filter(Boolean)
              const text = program.replace('bool/T)] i32/T ', `bool/T)] i32/T :effects [${bound.join(' ')}] `)
              yield {text, replay: program, runs, reports, report, unbounded: program, expected, bound, input: 1, via: relay ? 'pass -> use -> ' : 'use -> ',
                queries: [['4 13', arrow], ['5 13', arrow]]}
            }
          }
        }
      }
    }
  }
}

// Each branch has a different host target, even when one permission is fixed.
function* independentResults() {
  yield* resultDelegation(0)
}

function* optionalDelegation() {
  yield* resultDelegation(2)
  yield* resultDelegation(1)
}

function* resultDelegation(depth) {
  const wrap = (head, body) => wrapResult(head, depth, body)
  const flag = depth ? 'i32/T' : 'bool/T'
  const arrow = (kind, grant) => `(${kind} i32/T${grant ? ` :effects [${grant}]` : ''})`
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const left of ['->', 'FnRef']) for (const right of ['->', 'FnRef']) {
    for (const mode of ['call', 'row', 'fixed-ok', 'fixed-err']) {
      const fixedOk = mode === 'fixed-ok', fixedErr = mode === 'fixed-err'
      const f = arrow(left, mode === 'row' ? '(row A)' : '')
      const g = arrow(right, mode === 'row' ? '(row B)' : '')
      const ok = arrow(left, fixedOk ? 'read' : mode === 'row' ? '(row A)' : '(call f)')
      const err = arrow(right, fixedErr ? 'tick' : mode === 'row' ? '(row B)' : '(call g)')
      const markedF = arrow(left, fixedOk ? '' : '(row 0)')
      const markedG = arrow(right, fixedErr ? '' : '(row 1)')
      const result = wrap('o/T', `(r/T ${fixedOk ? ok : markedF} ${fixedErr ? err : markedG})`)
      const signature = `(-> ${markedF} ${markedG} ${flag} ${result} :effects [])`
      const params = `[(f ${f}) (g ${g}) (flag ${flag})] ${wrap('o/T', `(r/T ${ok} ${err})`)} :effects []`
      const success = fixedOk ? ref(left, 'read') : 'f'
      const failure = fixedErr ? ref(right, 'tick') : 'g'
      const yes = wrap('variant _ Some', `(variant _ Ok ${success})`)
      const no = wrap('variant _ Some', `(variant _ Err ${failure})`)
      let make = `(if ${depth ? '(= flag 1)' : 'flag'} (return ${yes}) ${no})`
      for (let i = 0; i < depth; i++) {
        make = `(if (= flag ${i + 2}) ${wrapResult('variant _ Some', i, '(variant _ None)')} ${make})`
      }
      const pass = depth === 0 ? '(variant _ Ok (try/result (make f g flag)))'
        : depth === 1 ? '(return (make f g flag))' : wrap('variant _ Some', wrap('try/option', '(make f g flag)'))
      const program = `(import std/result :as r)${depth ? ' (import std/option :as o)' : ''}
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn make ${params} ${make})
(fn pass ${params} ${pass})`
      for (const name of ['pass', 'make']) for (const use of ['err', 'ok', 'drop']) {
        const call = `(${name} ${ref(left, fixedOk ? 'tick' : 'read')} ${ref(right, fixedErr ? 'read' : 'tick')} flag)`
        const arms = ['Ok', 'Err'].map(tag => {
          const invoke = use === tag.toLowerCase()
          const pattern = wrap('Some', `(${tag} ${invoke ? 'h' : '_'})`)
          return `(${pattern} ${invoke ? '(apply h)' : '0'})`
        })
        if (depth) arms.push('(_ 0)')
        const body = use === 'drop' ? `(do ${call} 0)` : `(match ${call} ${arms.join(' ')})`
        const replay = `${program}
(fn root [(flag ${flag})] i32/T ${body})`
        const runs = Array.from({length: 2 + depth}, (_, input) => {
          const calls = Number(use === 'ok' && input === 1)
          const ticks = Number(use === 'err' && input === 0)
          return {input, calls, ticks, result: calls * 7 + ticks * 11}
        })
        const target = use === 'ok' ? 'read' : 'tick'
        const report = use === 'drop' ? '(effects)' : `(effects\n  (import/fn "env" "${target}" (path "root" "${target}")))`
        for (const expected of use === 'drop' ? [false] : [true, false]) {
          const bound = use === 'drop' ? [] : [expected ? (target === 'read' ? 'tick' : 'read') : target]
          const text = replay.replace(`(flag ${flag})] i32/T `, `(flag ${flag})] i32/T :effects [${bound.join(' ')}] `)
          yield {text, replay, expected, runs, input: Number(use === 'ok'), bound, denied: [target], via: '',
            unbounded: replay, report, queries: [['4 5', signature], ['5 5', signature]]}
        }
      }
    }
  }
}

// The written dependency follows the selected payload through a second result producer.
function* delegatedResults() {
  for (const tag of ['Ok', 'Err']) for (const kind of ['->', 'FnRef']) {
    const other = tag === 'Ok' ? 'Err' : 'Ok'
    const wrap = hook => tag === 'Ok' ? `(r/T ${hook} i32/T)` : `(r/T i32/T ${hook})`
    const marked = `(${kind} i32/T :effects [(row 0)])`
    const arrow = `(-> ${marked} bool/T ${wrap(marked)} :effects [])`
    for (const row of [false, true]) for (const relay of [true, false]) {
      const input = row ? `(${kind} i32/T :effects [(row E)])` : `(${kind} i32/T)`
      const output = wrap(`(${kind} i32/T :effects [${row ? '(row E)' : '(call f)'}])`)
      const helper = (name, body) => `(fn ${name} [(f ${input}) (flag bool/T)] ${output} :effects [] ${body})`
      const payload = kind === '->' ? '(lambda [] (f))' : 'f'
      const declarations = `(import std/result :as r)
(import/fn read "env" "read" [] i32/T)
${helper('make', `(if flag (return (variant _ ${tag} ${payload})) (variant _ ${other} 5))`)}
${helper('pass', '(variant _ Ok (try/result (make f flag)))')}
(fn local [] i32/T 42)`
      for (const target of ['read', 'local']) for (const used of [true, false]) {
        const ref = kind === '->' ? target : `(ref/func ${target})`
        const call = `(${relay ? 'pass' : 'make'} ${ref} flag)`
        const body = used ? `(match ${call} ((${tag} h) (apply h)) ((${other} n) n))` : `(do ${call} 0)`
        const replay = `${declarations}
(fn root [(flag bool/T)] i32/T ${body})`
        const runs = [0, 1].map(input => ({input, calls: Number(used && input && target === 'read'),
          result: !used ? 0 : !input ? 5 : target === 'read' ? 7 : 42}))
        const active = used && target === 'read'
        for (const expected of active ? [true, false] : [false]) {
          const bound = active && !expected ? ['read'] : []
          const text = replay.replace('bool/T)] i32/T ', `bool/T)] i32/T :effects [${bound.join(' ')}] `)
          yield {text, replay, unbounded: replay, expected, bound, runs, input: 1, via: '',
            path: active ? ['root', 'read'] : null, queries: [['3 5', arrow], ['4 5', arrow]]}
        }
      }
    }
  }
}

function* returnedCases() {
  yield* casePermissions(true)
}

// Direct case grants and named rows should agree on the inferred type and the entire Wasm module.
function* caseCalls() {
  // Exercise both option layers in the first forbidden call reached by the mutation.
  for (const depth of [2, 1, 0]) for (const delayed of [false, true]) {
    const named = casePermissions(delayed, depth)
    for (const direct of casePermissions(delayed, depth, true)) {
      yield direct
      yield {...named.next().value, sameAsPrevious: true}
    }
    assert.ok(named.next().done)
  }
}

function* casePermissions(delayed, depth = 0, direct = false) {
  const wrap = type => optionLayers(type, depth, child => `(o/T ${child})`)
  const present = pattern => optionLayers(pattern, depth, child => `(Some ${child})`)
  const mode = ['', ' :optional', ' :default (variant _ None)'][depth]
  const label = name => direct ? `(call task ${name === 'E' ? 'Ok' : 'Err'})` : `(row ${name})`
  const binder = name => direct ? '' : ` :effects [(row ${name})]`
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const yes of ['->', 'FnRef']) for (const no of ['->', 'FnRef']) for (const ok of [true, false]) {
    const active = ok ? 'E' : 'F'
    const type = wrap(`(r/T (${yes} i32/T :effects [(row 0 Ok)]) (${no} i32/T :effects [(row 0 Err)]))`)
    const arms = depth ? `(${present(ok ? '(Ok f)' : '(Err f)')} (apply f)) (_ 0)` :
      ok ? '((Ok f) (apply f)) ((Err _) 0)' : '((Ok _) 0) ((Err g) (apply g))'
    const input = Number(ok)
    const denied = [ok ? 'read' : 'tick']
    const runs = [0, 1].map(flag => ({
      input: flag, calls: Number(ok && flag === 1), ticks: Number(!ok && flag === 0),
      result: flag === input ? (ok ? 7 : 11) : 0,
    }))
    for (const rows of ['E', 'F', 'E F', 'F E']) {
      const permission = rows.split(' ').map(label).join(' ')
      // A returned contract promises an upper bound even when the body uses less.
      const both = delayed && rows.length > 1
      const grant = both ? '(row 0 Ok) (row 0 Err)' : `(row 0 ${ok ? 'Ok' : 'Err'})`
      const output = effects => delayed ? `(-> i32/T :effects [${effects}]) :effects []` : `i32/T :effects [${effects}]`
      const arrow = `(-> ${type} ${output(grant)})`
      const queries = [['4 5', arrow], [delayed ? '8 11' : '8 4', arrow]]
      const body = `(match task ${arms})`
      const choice = `(if flag (variant _ Ok ${ref(yes, 'read')}) (variant _ Err ${ref(no, 'tick')}))`
      const value = optionLayers(choice, depth === 1 ? 0 : depth, child => `(variant _ Some ${child})`)
      const call = `(helper ${depth ? ':task ' : ''}${value})`
      const task = wrap(`(r/T (${yes} i32/T${binder('E')}) (${no} i32/T${binder('F')}))`)
      const program = effects => `(import std/result :as r)${depth ? ' (import std/option :as o)' : ''}
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn helper [(task ${task}${mode})]
  ${output(effects)}
  ${delayed ? `(lambda [] ${body})` : body})
(fn root [(flag bool/T)] i32/T
  ${delayed ? `(apply ${call})` : call})`
      const text = program(permission)
      if (!rows.includes(active)) {
        const replay = program(label(active))
        yield {text, replay, runs, queries, input, expected: true, denied, slot: permission}
        continue
      }
      for (const expected of [false, true]) {
        const bound = expected ? (both ? [ok ? 'tick' : 'read'] : []) : (both ? ['read', 'tick'] : denied)
        const checked = text.replace('bool/T)] i32/T', `bool/T)] i32/T :effects [${bound.join(' ')}]`)
        yield {text: checked, replay: text, runs, queries, input, expected, bound, denied, slot: delayed ? 'returned' : 'direct'}
      }
    }
  }
}

// Compare an explicit shared binder with a whole-parameter permission on independent cases.
function* pairedRows() {
  const imports = ['read', 'tick']
  const names = ['local', ...imports]
  const kinds = ['->', 'FnRef']
  const row = ' :effects [(row 0)]'
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const yes of kinds) for (const no of kinds) for (const delayed of [false, true]) {
    const pair = (ok, err = ok) => `(r/T (${yes} i32/T${ok}) (${no} i32/T${err}))`
    const split = pair(' :effects [(row 0 Ok)]', ' :effects [(row 0 Err)]')
    for (const ok of names) for (const err of names) for (let mask = 0; mask < 4; mask++) {
      const bound = imports.filter((_, i) => mask & (1 << i))
      const denied = imports.filter(name => [ok, err].includes(name) && !bound.includes(name))
      const runs = [err, ok].map((name, input) => ({
        input, calls: Number(name === 'read'), ticks: Number(name === 'tick'),
        result: name === 'read' ? 7 : name === 'tick' ? 11 : 3,
      }))
      const body = '(match task ((Ok f) (apply f)) ((Err g) (apply g)))'
      const call = `(helper (if flag (variant _ Ok ${ref(yes, ok)}) (variant _ Err ${ref(no, err)})))`
      for (const named of [false, true]) {
        const mark = named ? ' :effects [(row E)]' : ''
        const permission = named ? mark : ' :effects [(call task)]'
        const result = delayed ? `(-> i32/T${row}) :effects []` : named ? `i32/T${row}` : 'i32/T :effects [(row 0 Ok) (row 0 Err)]'
        const type = `(-> ${named ? pair(row) : split} ${result})`
        const queries = [['5 5', type], [delayed ? '7 40' : '7 33', type]]
        const output = delayed ? `(-> i32/T${permission}) :effects []` : `i32/T${permission}`
        const replay = `(import std/result :as r)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn helper [(task ${pair(mark)})] ${output}
  ${delayed ? `(lambda [] ${body})` : body})
(fn root [(flag bool/T)] i32/T ${delayed ? `(apply ${call})` : call})`
        const text = replay.replace('root [(flag bool/T)] i32/T', `root [(flag bool/T)] i32/T :effects [${bound.join(' ')}]`)
        const reports = {helper: resultReport(['helper'], delayed ? [] : ['Ok', 'Err'], [])}
        const report = resultReport(delayed ? ['root'] : ['root', 'helper'], [], [ok, err])
        yield {text, replay, runs, queries, reports, report, unbounded: replay, bound, denied, expected: denied.length > 0,
          input: Number(denied.includes(ok)), slot: delayed ? 'returned' : 'direct', sameAsPrevious: named}
      }
    }
  }
}

// A shared row authorizes both inputs while the caller substitutes each actual separately.
function* namedResultRows() {
  yield* sharedResultRows('Ok', 'Err')
  yield* sharedResultRows('Err', 'Ok')
}

function* sharedResultRows(active, inactive) {
  const wrap = type => active === 'Ok' ? `(r/T ${type} i32/T)` : `(r/T i32/T ${type})`
  const imports = ['read', 'tick']
  const names = ['local', ...imports]
  const inputs = `${wrap('(-> i32/T :effects [(row 0)])')} (-> i32/T :effects [(row 1)])`
  const effects = ':effects [(row 0) (row 1)]'
  for (const delayed of [false, true]) for (const task of [null, ...names]) for (const direct of names) {
    const result = delayed ? `(-> i32/T ${effects}) :effects []` : `i32/T ${effects}`
    const queries = [['5 5', `(-> ${inputs} ${result})`]]
    const calls = [task, direct].filter(name => name === 'read').length
    const ticks = [task, direct].filter(name => name === 'tick').length
    const runs = [{calls, ticks, result: 7 * calls + 11 * ticks + (task ? 0 : 3)}]
    const body = `(+ (f) (match task ((${active} g) (g)) ((${inactive} n) n)))`
    const call = `(helper :f ${direct} :task (variant _ ${task ? active + ' ' + task : inactive + ' 3'}))`
    for (let mask = 0; mask < 4; mask++) {
      const bound = imports.filter((_, i) => mask & (1 << i))
      const denied = imports.filter(name => [task, direct].includes(name) && !bound.includes(name))
      for (const named of [false, true]) {
        const mark = named ? ' :effects [(row E)]' : ''
        const permission = named ? mark : ' :effects [(call task) (call f)]'
        const output = delayed ? `(-> i32/T${permission}) :effects []` : 'i32/T' + permission
        const replay = `(import std/result :as r)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn helper [(task ${wrap(`(-> i32/T${mark})`)}) (f (-> i32/T${mark}))]
  ${output} ${delayed ? `(lambda [] ${body})` : body})
(fn root [] i32/T ${delayed ? `(apply ${call})` : call})`
        const text = replay.replace('root [] i32/T', `root [] i32/T :effects [${bound.join(' ')}]`)
        yield {text, replay, queries, runs, expected: denied.length > 0, denied, bound, sameAsPrevious: named,
          slot: delayed ? 'returned' : 'direct'}
      }
    }
  }
}

// Compare a shared named row with inference on the same helper and actual arguments.
function* namedRows() {
  const imports = ['read', 'tick']
  const names = ['local', ...imports]
  const queries = [['4 5', '(-> (-> i32/T :effects [(row 0)]) (-> i32/T :effects [(row 1)]) i32/T :effects [(row 0) (row 1)])']]
  for (const f of names) for (const g of names) for (let mask = 0; mask < 4; mask++) {
    const bound = imports.filter((_, i) => mask & (1 << i))
    const denied = imports.filter(name => [f, g].includes(name) && !bound.includes(name))
    const calls = [f, g].filter(name => name === 'read').length
    const ticks = [f, g].filter(name => name === 'tick').length
    const runs = [{calls, ticks, result: 7 * calls + 11 * ticks}]
    for (const row of ['', ' :effects [(row E)]']) {
      const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn helper [(f (-> i32/T${row})) (g (-> i32/T${row}))] i32/T${row} (+ (g) (f)))
(fn root [] i32/T (helper :g ${g} :f ${f}))`
      const text = replay.replace('root [] i32/T', `root [] i32/T :effects [${bound.join(' ')}]`)
      yield {text, replay, queries, runs, expected: denied.length > 0, denied, bound, sameAsPrevious: !!row}
    }
  }
}

// The two calls share a helper declaration but must receive fresh substitutions.
function* substitutions() {
  const names = ['local', 'read', 'tick', 'wrapped']
  const imports = ['read', 'tick']
  for (const left of names) for (const right of names) for (let mask = 0; mask < 4; mask++) {
    const bound = imports.filter((_, i) => mask & (1 << i))
    const clause = ` :effects [${bound.join(' ')}]`
    const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn wrapped [] i32/T (read))
(fn helper [(f (-> i32/T))] i32/T (+ (tick) (f)))
(fn pass [(f (-> i32/T))] i32/T (helper f))
(fn root [] i32/T${clause}
  (let invoke pass (+ (invoke ${left}) (invoke ${right}))))`
    const pair = [left, right]
    const calls = pair.filter(name => name === 'read' || name === 'wrapped').length
    const ticks = 2 + pair.filter(name => name === 'tick').length
    const denied = imports.filter(name => !bound.includes(name) && (name === 'tick' || calls > 0))
    const reasons = denied.filter(name => name === 'tick' || pair.includes('read'))
      .map(name => `${name} -> env.${name}`)
    if (!reasons.length && denied.includes('read')) reasons.push('wrapped -> read -> env.read')
    yield {text, expected: denied.length > 0, denied, bound, replay: denied.length ? text.replace(clause, '') : text,
      reasons, runs: [{calls, ticks, result: 7 * calls + 11 * ticks}]}
  }
}

// Slot one is a scalar. The declared dependency and the actual invocation are independent.
function* slotRows() {
  const arrow = '(-> (-> i32/T) i32/T (-> i32/T) i32/T'
  for (const allowed of [3, 1, 2]) for (const used of [3, 1, 2, 0]) {
    const rows = [0, 2].filter((_, i) => allowed & (1 << i)).map(slot => `(row ${slot})`)
    const contract = ` :effects [${rows.slice().reverse().join(' ')}]`
    const type = `${arrow} :effects [${rows.join(' ')}])`
    const invalid = (used & ~allowed) !== 0
    const body = `(+ n (+ ${used & 1 ? '(f)' : '0'} ${used & 2 ? '(g)' : '0'}))`
    for (const left of ['read', 'tick']) for (const right of ['tick', 'read']) {
      const args = [left, right]
      const required = [...new Set(args.filter((_, i) => allowed & (1 << i)))]
      const invoked = args.filter((_, i) => used & (1 << i))
      const calls = invoked.filter(name => name === 'read').length
      const ticks = invoked.length - calls
      for (const inline of [false, true]) for (const omit of invalid ? [false] : [false, true]) {
        const bound = ` :effects [${(omit ? required.slice(0, -1) : required).join(' ')}]`
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn helper [(f (-> i32/T)) (n i32/T) (g (-> i32/T))] i32/T ${body})
(fn/private use [(k ${arrow}${contract}))] i32/T${bound} (k ${left} 3 ${right}))
(fn root [] i32/T (use ${inline ? `(lambda [f n g] ${body})` : 'helper'}))`
        const expected = invalid || omit
        const replay = invalid ? text.replace(contract, '').replace(bound, '') : omit ? text.replace(bound, '') : text
        yield {text, expected, replay, denied: omit ? required.slice(-1) : [],
          queries: invalid ? undefined : [['4 19', type]], runs: [{calls, ticks, result: 3 + 7 * calls + 11 * ticks}]}
      }
    }
  }
}

// A receiver must accept every helper its forwarding function can supply.
function* receiverRows() {
  const arrow = '(-> (-> i32/T) (-> i32/T) i32/T'
  const type = rows => `(-> ${arrow} :effects [${rows}]) i32/T)`
  const both = '(row 0) (row 1)'
  for (const slot of [0, 1]) for (const host of [0, 1]) for (const alias of [false, true]) {
    for (const apply of [false, true]) for (const offered of ['(row 0)', '(row 1)', both]) {
      for (const allow of [false, true]) {
        const required = `(row ${slot})`
        const run = type(required)
        const call = `(${apply ? 'apply ' : ''}run (lambda [x y] (${slot ? 'y' : 'x'})))`
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const program = (rows, limit) => `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k ${arrow} :effects [${alias ? both : rows}]))] i32/T (k ${host ? 'local read' : 'read local'}))
(fn/private pass [(run ${run})] i32/T
  ${call})
(fn root [] i32/T${limit} ${alias ? `(let (safe ${type(rows)}) use (pass safe))` : '(pass use)'})`
        const mismatch = !offered.includes(required)
        const calls = Number(slot === host)
        const expected = mismatch || (!!calls && !allow)
        const text = program(offered, bound)
        const unbounded = program(mismatch ? both : offered, '')
        yield {text, expected, slot: mismatch ? 'receiver' : 'root', unbounded,
          path: calls ? ['root', 'pass', 'use', 'read'] : null, queries: [['4 20', run]],
          replay: expected ? unbounded : text, calls, result: calls ? 7 : 3}
      }
    }
  }
}

// Evaluating a choice and invoking its result are separate sources of host access.
function* relayChoices() {
  const run = '(-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T)'
  for (const kind of ['if', 'select', 'match']) for (const bind of [false, true]) {
    for (const invoke of [true, false]) for (const source of ['body', 'condition', 'initializer', 'none']) {
      const yes = '(lambda [r] (r (lambda [x] (x))))'
      const body = '(s (lambda [y] (y)))'
      const lambda = `(lambda [s] ${source === 'body' ? `(+ (read) ${body})` : body})`
      const no = source === 'initializer' ? `(do (read) ${lambda})` : lambda
      const test = source === 'condition' ? '(do (read) (= n 1))' : '(= n 1)'
      const choice = kind === 'if' ? `(if ${test} ${yes} ${no})`
        : kind === 'select' ? `(select ${yes} ${no} ${test})` : `(match n (_ :when ${test} ${yes}) (_ ${no}))`
      const expr = bind ? `(let chosen ${choice} (relay chosen))` : `(relay ${choice})`
      const path = source === 'initializer' || source === 'condition' ? ['root', 'read']
        : invoke && source === 'body' ? ['root', 'relay', 'read'] : null
      for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k local))
(fn/private relay [(f (-> ${run} i32/T))] i32/T ${invoke ? '(f use)' : '0'})
(fn root [(n i32/T)] i32/T${bound} ${expr})`
        const runs = [0, 1].map(input => {
          const invoked = invoke && !input && source === 'body'
          const eager = source === 'condition' || (source === 'initializer' && (!input || kind === 'select'))
          return {input, calls: Number(invoked || eager), result: invoke ? (invoked ? 10 : 3) : 0}
        })
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, expected, path, unbounded, replay: expected ? unbounded : text, runs}
      }
    }
  }
}

// One forwarding closure receives a new callback environment on each invocation.
function* inlineRelays() {
  const run = '(-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T)'
  const sequences = [['offline', 'online'], ['online', 'offline'], ['offline', 'offline'], ['online', 'online'], []]
  for (const order of sequences) for (const captured of ['local', 'read']) {
    for (const kind of ['inline', 'local', 'named']) for (const allow of [false, true]) {
      const invoke = name => `(f ${name})`
      const body = order.length ? `(+ ${invoke(order[0])} ${invoke(order[1])})` : '0'
      const term = name => `(+ (${name}) (r (lambda [x] (x))))`
      const lambda = `(lambda [r] ${term('g')})`
      const entry = kind === 'named' ? '(relay pass)' : kind === 'inline' ? `(relay ${lambda})`
        : `(let h ${lambda} (let alias h (relay alias)))`
      const bound = allow ? ' :effects [read]' : ' :effects []'
      const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private offline [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k local))
(fn/private online [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k read))
(fn/private pass [(r ${run})] i32/T ${term(captured)})
(fn/private relay [(f (-> ${run} i32/T))] i32/T ${body})
(fn root [] i32/T${bound} (let g ${captured} ${entry}))`
      const calls = order.filter(name => name === 'online').length + (captured === 'read' ? order.length : 0)
      const path = calls ? ['root', 'relay', ...(kind === 'named' ? ['pass'] : []),
        ...(captured === 'read' ? [] : ['online']), 'read'] : null
      const expected = !!calls && !allow
      const unbounded = text.replace(bound, '')
      yield {text, expected, path, unbounded, replay: expected ? unbounded : text,
        calls, result: 7 * calls + 3 * (2 * order.length - calls)}
    }
  }
}

// The relay supplies a receiver to a forwarder, which supplies a helper to that receiver.
function* relayRows() {
  const rows = ['(row 0)', '(row 1)', '(row 0) (row 1)']
  const helper = allowed => `(-> (-> i32/T) (-> i32/T) i32/T :effects [${allowed}])`
  const run = allowed => `(-> ${helper(allowed)} i32/T)`
  const forward = allowed => `(-> ${run(allowed)} i32/T)`
  for (const slot of [0, 1]) for (const host of [0, 1]) for (const apply of [false, true]) {
    for (const middle of rows) for (const wide of [true, false]) for (const allow of [false, true]) {
      const required = rows[slot]
      const offered = wide ? rows[2] : required
      const program = (contract, limit) => `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k ${helper(offered)})] i32/T (k ${host ? 'local read' : 'read local'}))
(fn/private pass [(run ${run(required)})] i32/T (run (lambda [x y] (${slot ? 'y' : 'x'}))))
(fn/private relay [(f ${forward(contract)})] i32/T
  (${apply ? 'apply ' : ''}f use))
(fn root [] i32/T${limit} (relay pass))`
      const mismatch = !offered.includes(middle) ? 'receiver' : !middle.includes(required) ? 'forwarder' : null
      const calls = Number(host === slot)
      const expected = !!mismatch || (!!calls && !allow)
      const text = program(middle, allow ? ' :effects [read]' : ' :effects []')
      const checked = mismatch ? required : middle
      const unbounded = program(checked, '')
      yield {text, expected, slot: mismatch, unbounded, replay: expected ? unbounded : text,
        path: calls ? ['root', 'relay', 'pass', 'use', 'read'] : null, calls, result: calls ? 7 : 3,
        queries: [[apply ? '6 10' : '6 4', forward(checked)]]}
    }
  }
}

// Each input arrow reverses which side must accept the other side's fixed permission.
function* mixedForwardRows() {
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const tag of ['Ok', 'Err']) for (const open of ['->', 'FnRef']) for (const fixed of ['->', 'FnRef']) {
    const other = tag === 'Ok' ? 'Err' : 'Ok'
    const handler = (grant, display = false) => {
      const a = `(${open} i32/T${display ? '' : ' :effects [(row E)]'})`
      const b = `(${fixed} i32/T :effects [${grant ? 'tick' : ''}])`
      const pair = tag === 'Ok' ? `${a} ${b}` : `${b} ${a}`
      return `(-> (r/T ${pair}) i32/T :effects [tick (row ${display ? '0 ' + tag : 'E'})])`
    }
    const inferred = grant => `(-> (-> ${handler(grant, true)} bool/T i32/T :effects [(row 0)]) bool/T i32/T :effects [(row 0)])`
    for (const original of [true, false]) for (const middle of [true, false]) for (const last of [true, false]) {
      for (const allow of [false, true]) for (const named of [false, true]) {
        const mismatch = middle && !original ? 'alias' : last && !middle ? 'receiver' : null
        const program = (start, alias, limit) => {
          const receiver = (name, grant) => named ? name : `(-> ${handler(grant)} bool/T i32/T)`
          const fallback = last ? 'tick' : 'local'
          return `(import std/result :as r)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k ${named ? 'Handler' : handler(last)}) (flag bool/T)] i32/T
  (k (if flag (variant _ ${tag} ${ref(open, 'read')}) (variant _ ${other} ${ref(fixed, fallback)}))))
(fn/private pass [(run ${receiver('Original', start)}) (flag bool/T)] i32/T
  (run (lambda [t] (match t ((Ok f) (apply f)) ((Err g) (apply g)))) flag))
(fn root [(flag bool/T)] i32/T${limit}
  (let (forward (-> ${receiver('Middle', alias)} bool/T i32/T))
    pass
    (forward use flag)))
${named ? `(type/alias Handler ${handler(last)})
(type/alias Original (-> ${handler(start)} bool/T i32/T))
(type/alias Middle (-> ${handler(alias)} bool/T i32/T))` : ''}`
        }
        const bound = allow ? ['read', 'tick'] : ['tick']
        const text = program(original, middle, ` :effects [${bound.join(' ')}]`)
        const replay = program(mismatch || original, mismatch || middle, '')
        yield {text, replay, expected: !!mismatch || !allow, slot: mismatch, input: 1, bound,
          via: 'pass -> use -> ', sameAsPrevious: named,
          queries: [['10 9', inferred(mismatch || middle)], ['11 5', inferred(mismatch || original)]],
          runs: [{input: 1, calls: 1, ticks: 0, result: 7}, {input: 0, calls: 0, ticks: Number(last), result: last ? 11 : 3}]}
      }
    }
  }
}

// Each arrow reverses the inclusion check.
// The alias must cover the original helper and the actual receiver must in turn cover the alias.
function* forwardRows() {
  const rows = ['(row 0)', '(row 1)', '(row 0) (row 1)']
  const helper = allowed => `(-> (-> i32/T) (-> i32/T) i32/T :effects [${allowed}])`
  const receiver = allowed => `(-> ${helper(allowed)} i32/T)`
  const inferred = allowed => `(-> (-> ${helper(allowed)} i32/T :effects [(row 0)]) i32/T :effects [(row 0)])`
  for (const slot of [0, 1]) for (const host of [0, 1]) for (const alias of rows) {
    for (const actual of rows) for (const allow of [false, true]) {
      const original = rows[slot]
      const program = (middle, outer, limit) => `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k ${helper(outer)})] i32/T (k ${host ? 'local read' : 'read local'}))
(fn/private pass [(run ${receiver(original)})] i32/T (run (lambda [x y] (${slot ? 'y' : 'x'}))))
(fn root [] i32/T${limit}
  (let (forward (-> ${receiver(middle)} i32/T))
    pass
    (forward use)))`
      const mismatch = !alias.includes(original) ? 'alias' : !actual.includes(alias) ? 'receiver' : null
      const calls = Number(slot === host)
      const expected = !!mismatch || (!!calls && !allow)
      const text = program(alias, actual, allow ? ' :effects [read]' : ' :effects []')
      const middle = mismatch === 'alias' ? original : alias
      const unbounded = program(middle, mismatch ? rows[2] : actual, '')
      yield {text, expected, slot: mismatch, unbounded, replay: expected ? unbounded : text,
        path: calls ? ['root', 'pass', 'use', 'read'] : null, calls, result: calls ? 7 : 3,
        queries: [['6 9', inferred(middle)], ['7 5', inferred(original)], ['8 6', inferred(middle)]]}
    }
  }
}

// An alias chooses which callback the receiver may charge to the caller.
function* aliasRows() {
  for (const slot of [0, 1]) for (const host of [0, 1]) for (const local of [false, true]) {
    for (const declared of [true, false]) for (const allow of [false, true]) {
      const arrow = '(-> (-> i32/T) (-> i32/T) i32/T'
      const original = declared ? ' :effects [(row 0) (row 1)]' : ''
      const alias = `(-> ${arrow} :effects [(row ${slot})]) i32/T)`
      const lambda = `(lambda [(x (-> i32/T)) (y (-> i32/T))] (${slot ? 'y' : 'x'}))`
      const call = local ? `(let h ${lambda} (safe h))` : `(safe ${lambda})`
      const bound = allow ? ' :effects [read]' : ' :effects []'
      const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k ${arrow}${original}))] i32/T (k ${host ? 'local read' : 'read local'}))
(fn root [] i32/T${bound}
  (let (safe ${alias}) use ${call}))`
      const calls = Number(slot === host)
      const expected = !!calls && !allow
      const unbounded = text.replace(bound, '')
      yield {text, expected, path: calls ? ['root', 'use', 'read'] : null, unbounded,
        replay: expected ? unbounded : text, queries: [['5 9', alias]], calls, result: calls ? 7 : 3}
    }
  }
}

// A direct call uses the lambda body, while an abstract receiver budgets for its whole row.
function* mixedRows() {
  for (const direct of [false, true]) for (const receiver of [false, true]) {
    for (const uses of [1, 2, 0]) for (const alias of [false, true]) {
      const term = ['0', '(f)', '(+ (f) (f))'][uses]
      const call = `(${alias ? 'g' : 'h'} ${direct ? 'read' : 'local'})`
      const path = direct && uses ? ['root', 'read'] : receiver ? ['root', 'use', 'read'] : null
      for (const sum of [`(+ ${call} (use h))`, `(+ (use h) ${call})`]) for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k ${receiver ? 'read' : 'local'}))
(fn root [] i32/T${bound}
  (let h (lambda [(f (-> i32/T))] ${term}) ${alias ? `(let g h ${sum})` : sum}))`
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        const calls = uses * (Number(direct) + Number(receiver))
        yield {text, expected, path, unbounded, replay: expected ? unbounded : text,
          calls, result: 7 * calls + 3 * (2 * uses - calls)}
      }
    }
  }
}

// A packed value can cross the library boundary without carrying another callback.
function* packedRows() {
  for (const name of ['text', 'byte-array', 'immutable-byte-array', 'u16-array', 'immutable-u16-array']) {
    const type = name + '/T'
    const literal = n => name === 'text' ? (n === 7 ? '"🙂"' : '"dx"') : `(${name}/literal ${n})`
    const extract = name === 'text' ? 'text/code-unit-at' : name + '/get'
    yield* transformRows({
      type, initial: literal(3), change: `(do (read) ${literal(7)})`, extract: call => `(${extract} ${call} 0)`,
      result: (_, changed) => name === 'text' ? (changed ? 0xd83d : 100) : (changed ? 7 : 3),
    })
  }
}

// Keep vectors and tagged integers inside Wasm and test signed wraparound at both widths.
function* numericRows() {
  yield* transformRows({
    type: 'v128/T', param: '(n i32/T)', samples: [-9, 2147483647],
    initial: '(i32x4/replace-lane (i32x4/splat 11) 2 n)',
    change: '(i32x4/+ x (i32x4/splat (read)))', extract: call => `(i32x4/extract-lane ${call} 2)`,
    result: (n, changed) => (n + (changed ? 7 : 0)) | 0,
  })
  yield* transformRows({
    type: 'i31/T', param: '(n i32/T)', samples: [-9, 1073741823],
    initial: '(i31/from-i32 n)', change: '(i31/from-i32 (+ (i32/from-i31 x) (read)))',
    extract: call => `(i32/from-i31 ${call})`,
    result: (n, changed) => (n + (changed ? 7 : 0)) << 1 >> 1,
  })
}

// Read the original mutable array after the call so a copy cannot hide a missing write.
function* arrayRows() {
  const common = {
    param: '(n i32/T)', samples: [-11, 42],
    result: (n, changed, invoked) => n + (changed ? 7 : Number(invoked)),
  }
  yield* transformRows({
    ...common, type: '(array/T i32/T)', initial: 'xs',
    change: '(do (array/set x 0 (+ (array/get x 0) (read))) x)',
    local: '(do (array/set x 0 (+ (array/get x 0) 1)) x)',
    extract: call => `(let xs (array/literal i32/T n) (do ${call} (array/get xs 0)))`,
  })
  yield* transformRows({
    ...common, type: '(immutable-array/T i32/T)', initial: '(immutable-array/literal i32/T n)',
    change: '(immutable-array/literal i32/T (+ (array/get x 0) (read)))',
    local: '(immutable-array/literal i32/T (+ (array/get x 0) 1))',
    extract: call => `(array/get ${call} 0)`,
  })
  yield* transformRows({
    ...common, type: '(data/Batch i32/T)', inferred: '(array/T (immutable-array/T i32/T))', initial: 'xs',
    change: '(do (array/set x 0 (immutable-array/literal i32/T (+ (array/get (array/get x 0) 0) (read)))) x)',
    local: '(do (array/set x 0 (immutable-array/literal i32/T (+ (array/get (array/get x 0) 0) 1))) x)',
    extract: call => `(let xs (array/literal (immutable-array/T i32/T) (immutable-array/literal i32/T n)) (do ${call} (array/get (array/get xs 0) 0)))`,
  })
}

// The fixed callback and the delegated callback can appear in either input position.
// Each program uses the same helper twice with different concrete rows.
function* fixedHelperRows() {
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const slot of [0, 1]) for (const open of ['->', 'FnRef']) for (const fixed of ['->', 'FnRef']) {
    const pair = (a, b) => slot ? `${b} ${a}` : `${a} ${b}`
    for (const grant of ['tick', '']) for (const alias of [false, true]) {
      const closed = `(${fixed} i32/T :effects [${grant}])`
      const task = row => `(${open} i32/T${row ? ` :effects [(row ${row})]` : ''})`
      const effects = row => [grant, `(row ${row})`].filter(Boolean).join(' ')
      const helper = named => `(-> ${pair(task(named ? 'E' : ''), closed)} i32/T :effects [${effects(named ? 'E' : slot)}])`
      const type = `(-> ${helper(false)} ${task('1')} i32/T :effects [${effects('1')}])`
      const runs = [0, 1].map(input => ({input, calls: input, ticks: grant ? 1 + input : 0,
        result: 42 + input * 7 + (1 + input) * (grant ? 11 : 42)}))
      const report = resultReport(['root', 'use', 'both'], [], ['read', grant])
      for (const omit of grant ? ['helper', 'tick', 'read', ''] : ['read', '']) for (const named of [true, false]) {
        const k = helper(named)
        const replay = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
${alias ? `(type/alias Handler ${k})` : ''}
(fn/private both [${pair(`(a ${task('')})`, `(b (${fixed} i32/T))`)}] i32/T (+ (apply a) (apply b)))
(fn/private use [(k ${alias ? 'Handler' : k}) (f ${task('F')})] i32/T :effects [${effects('F')}] (k ${pair('f', ref(fixed, grant || 'local'))}))
(fn root [(flag bool/T)] i32/T (let h both (+ (use h ${ref(open, 'local')}) (if flag (use h ${ref(open, 'read')}) 0))))`
        const missing = omit === 'helper'
        const bound = missing ? [`(row ${slot})`] : [grant, 'read'].filter(name => name && name !== omit)
        const text = missing ? replay.replace(k, k.replace('[tick (row', '[(row'))
          : replay.replace('bool/T)] i32/T', `bool/T)] i32/T :effects [${bound.join(' ')}]`)
        yield {text, replay, unbounded: replay, report, runs, input: 1, expected: !!omit, bound,
          denied: [missing ? 'tick' : omit], via: missing ? 'both -> ' : 'use -> both -> ',
          queries: [['6 13', type]], sameAsPrevious: !named}
      }
    }
  }
}

// Compare the selected case at the helper boundary with the independent row on the caller.
function* mixedHelperRows() {
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const depth of [2, 1, 0]) for (const tag of ['Ok', 'Err']) for (const open of ['->', 'FnRef']) for (const fixed of ['->', 'FnRef']) {
    const option = (head, value) => wrapResult(head, depth, value)
    const other = tag === 'Ok' ? 'Err' : 'Ok'
    const pair = (a, b) => option('option/T', tag === 'Ok' ? `(r/T ${a} ${b})` : `(r/T ${b} ${a})`)
    const plain = pair(`(${open} i32/T)`, `(${fixed} i32/T)`)
    const body = `(match t (${option('Some', '(Ok f)')} (apply f)) (${option('Some', '(Err g)')} (apply g))${depth ? ' (_ 0)' : ''})`
    for (const grant of ['tick', '']) for (const inline of [false, true]) for (const alias of [false, true]) {
      const task = row => pair(`(${open} i32/T${row ? ` :effects [(row ${row})]` : ''})`, `(${fixed} i32/T :effects [${grant}])`)
      const effects = row => [grant, `(row ${row})`].filter(Boolean).join(' ')
      const handler = named => `(-> ${task(named ? 'E' : '')} i32/T :effects [${effects(named ? 'E' : '0 ' + tag)}])`
      const type = `(-> ${handler(false)} ${task('1 ' + tag)} i32/T :effects [${effects('1 ' + tag)}])`
      const target = inline ? `(lambda [t] ${body})` : 'invoke'
      const call = option('variant _ Some', `(if flag (variant _ ${tag} ${ref(open, 'read')}) (variant _ ${other} ${ref(fixed, grant || 'local')}))`)
      const runs = [{input: 0, calls: 0, ticks: Number(!!grant), result: grant ? 11 : 42}, {input: 1, calls: 1, ticks: 0, result: 7}]
      for (const expected of [true, false]) for (const named of [true, false]) {
        const replay = `(import std/result :as r)${depth ? ' (import std/option)' : ''}
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 42)
${alias ? `(type/alias Handler ${handler(named)})` : ''}
(fn/private invoke [(t ${plain})] i32/T ${body})
(fn/private use [(k ${alias ? 'Handler' : handler(named)}) (t ${task('X')})] i32/T :effects [${effects('X')}] (k t))
(fn root [(flag bool/T)] i32/T (use ${target} ${call}))`
        const bound = [grant, !expected && 'read'].filter(Boolean)
        const text = replay.replace('bool/T)] i32/T', `bool/T)] i32/T :effects [${bound.join(' ')}]`)
        yield {text, replay, runs, input: 1, expected, bound, via: inline ? 'use -> ' : 'use -> invoke -> ',
          queries: [['7 13', type]], sameAsPrevious: !named}
      }
    }
  }
}

function* caseHelperRows() {
  const kinds = ['->', 'FnRef']
  const ref = (kind, name) => kind === '->' ? name : `(ref/func ${name})`
  for (const depth of [2, 1, 0]) for (const yes of kinds) for (const no of kinds) for (const ok of [true, false]) {
    const option = value => wrapResult('option/T', depth, value)
    const task = option(`(result/T (${yes} i32/T) (${no} i32/T))`)
    const pair = (a, b) => option(`(result/T (${yes} i32/T :effects [(row ${a})]) (${no} i32/T :effects [(row ${b})]))`)
    const tag = ok ? 'Ok' : 'Err'
    const body = `(match t (${wrapResult('Some', depth, `(${tag} f)`)} (apply f)) (_ 0))`
    const input = Number(ok)
    const runs = [0, 1].map(flag => ({input: flag, calls: Number(flag === input), result: flag === input ? 7 : 0}))
    const normalized = `(-> ${task} i32/T :effects [(row 0 ${tag})])`
    const type = `(-> ${normalized} ${pair('1 Ok', '1 Err')} i32/T :effects [(row 1 ${tag})])`
    for (let absent = -1; absent < depth; absent++) {
      const branch = (kind, label) => label !== tag && absent >= 0
        ? wrapResult('variant _ Some', absent, '(variant _ None)')
        : wrapResult('variant _ Some', depth, `(variant _ ${label} ${ref(kind, label === tag ? 'read' : 'tick')})`)
      const call = `(if flag ${branch(yes, 'Ok')} ${branch(no, 'Err')})`
      for (const inline of [false, true]) for (const alias of [false, true]) for (const allow of [true, false]) {
        for (const named of [true, false]) {
          const contract = named ? `(-> ${pair('E', 'F')} i32/T :effects [(row ${ok ? 'E' : 'F'})])` : normalized
          const target = inline ? `(lambda [t] ${body})` : 'invoke'
          const argument = named ? pair('X', 'Y') : task
          const bound = named ? ` :effects [(row ${ok ? 'X' : 'Y'})]` : ''
          const replay = `(import std/result)${depth ? ' (import std/option)' : ''}
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
${alias ? `(type/alias Handler ${contract})` : ''}
(fn/private invoke [(t ${task})] i32/T ${body})
(fn/private use [(k ${alias ? 'Handler' : contract}) (t ${argument})] i32/T${bound} (k t))
(fn root [(flag bool/T)] i32/T (use ${target} ${call}))`
          const text = replay.replace('bool/T)] i32/T', `bool/T)] i32/T :effects [${allow ? 'read' : ''}]`)
          yield {text, replay, runs, input, expected: !allow, queries: [['6 13', type], ['7 33', type]], sameAsPrevious: !named}
        }
      }
    }
  }
}

function* resultHelperRows() {
  yield* callbackHelperRows('result')
  yield* callbackHelperRows('error')
}

function* optionalHelperRows() {
  yield* callbackHelperRows('option')
}

function* directHelperRows() {
  yield* callbackHelperRows('direct')
}

function* callbackHelperRows(wrapper) {
  yield* helperShape(wrapper, 'FnRef', '[i32/T i32/T]')
  yield* helperShape(wrapper, 'FnRef', '[]')
  yield* helperShape(wrapper, 'FnRef', 'i32/T')
  yield* helperShape(wrapper, '->', 'i32/T')
}

function* helperShape(wrapper, kind, output) {
  const optional = wrapper !== 'direct'
  const wrapped = wrapper === 'result' || wrapper === 'error'
  const active = wrapper === 'error' ? 'Err' : 'Ok'
  const inactive = wrapper === 'error' ? 'Ok' : 'Err'
  const wrap = type => wrapper === 'error' ? `(result/T i32/T ${type})`
    : wrapped ? `(result/T ${type} i32/T)` : optional ? `(option/T ${type})` : type
  const callback = wrap(`(${kind} ${output})`)
  const packed = output !== 'i32/T'
  const empty = output === '[]'
  const apply = optional ? '(apply g)' : '(apply f)'
  const result = empty ? `(do ${apply} 4)` : packed ? `(get ${apply} second)` : apply
  const body = wrapped ? `(match f ((${active} g) ${result}) ((${inactive} n) n))` : optional ? `(match f ((Some g) ${result}) ((None) 3))` : result
  const functions = empty ? `(fn/private local [] unit/T ())
(fn/private fetch [] unit/T (do (read) ()))` : packed ? `(fn/private local [] (pair/T i32/T i32/T) (pair/make 1 5))
(fn/private fetch [] (pair/T i32/T i32/T) (pair/make 2 (read)))` : '(fn/private local [] i32/T 5)'
  for (const named of [false, true]) for (const inline of [false, true]) {
    const row = named ? 'E' : '0'
    const input = named ? wrap(`(${kind} ${output} :effects [(row E)])`) : callback
    const helper = `(-> ${input} i32/T :effects [(row ${row})])`
    const target = inline ? `(lambda [f] ${body})` : 'invoke'
    for (const mode of optional ? ['some', 'none', 'choice'] : ['direct']) for (const host of [true, false]) {
      const name = host ? (packed ? 'fetch' : 'read') : 'local'
      const ref = packed ? `(ref/values ${name})` : kind === 'FnRef' ? `(ref/func ${name})` : name
      const some = `(variant _ ${wrapped ? active : 'Some'} ${ref})`
      const none = wrapped ? `(variant _ ${inactive} 3)` : '(variant _ None)'
      const value = !optional ? ref : mode === 'some' ? some : mode === 'none' ? none : `(if flag ${some} ${none})`
      for (const setup of [false, true]) for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const arg = setup ? `(do (read) ${value})` : value
        const text = `(import std/${wrapped ? 'result' : 'option'})
(import std/pair)
(import/fn read "env" "read" [] i32/T)
${functions}
(fn/private invoke [(f ${callback})] i32/T ${body})
(fn/private use [(k ${helper}) (f ${callback})] i32/T :effects [(call f)] (k f))
(fn root [(flag bool/T)] i32/T${bound} (use :f ${arg} :k ${target}))`
        const path = setup ? ['root', 'read'] : host && mode !== 'none'
          ? ['root', 'use', ...(inline ? [] : ['invoke']), ...(packed ? ['fetch'] : []), 'read'] : null
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        const runs = [0, 1].map(input => {
          const present = !optional || mode === 'some' || (mode === 'choice' && input === 1)
          return {input, calls: Number(setup) + Number(present && host), result: !present ? 3 : empty ? 4 : host ? 7 : 5}
        })
        const signature = `(-> ${wrap(`(${kind} ${output} :effects [(row 0)])`)} i32/T :effects [(row 0)])`
        const line = text.split('\n').findIndex(line => line.startsWith('(fn/private invoke ')) + 1
        const queries = inline ? [] : [[`${line} 13`, signature]]
        yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs, input: 1, queries}
      }
    }
  }
}

function* aggregateRows() {
  const common = {param: '(n i32/T)', samples: [-11, 42], inline: true,
    result: (n, changed, invoked) => n + (changed ? 7 : Number(invoked))}
  const point = '(data/Point i32/T)'
  const event = '(data/Event i32/T)'
  const make = x => `(new ${point} ${x})`
  const wrap = x => `(variant ${event} Move ${make(x)})`
  const unpack = e => `(match ${e} ((Move p) (get p x)))`
  yield* transformRows({
    ...common, type: point, initial: make('n'), extract: call => `(get ${call} x)`,
    change: make('(+ (get x x) (read))'), local: make('(+ (get x x) 1)'),
  })
  yield* transformRows({
    ...common, type: event, initial: wrap('n'), extract: unpack,
    change: wrap(`(+ ${unpack('x')} (read))`), local: wrap(`(+ ${unpack('x')} 1)`),
  })
}

function* transformRows({type, inferred = type, initial, change, extract, result, local = 'x', param = '', samples = [0], inline = false}) {
  const modes = inline ? ['direct', 'relay', 'lambda'] : ['direct', 'relay']
  for (const mode of modes) for (const invoke of [true, false]) {
    const relay = mode !== 'direct'
    const lambda = mode === 'lambda'
    const target = lambda ? `(lambda [y g] ${invoke ? '(g y)' : 'y'})` : invoke ? 'data/through' : 'data/skip'
    const mark = invoke ? ' :effects [(row 1)]' : ''
    const signature = `(-> ${inferred} (-> ${inferred} ${inferred}${mark}) ${inferred}${mark || ' :effects []'})`
    for (const host of [true, false]) for (const setup of [false, true]) for (const allow of [false, true]) {
      const bound = allow ? ' :effects [read]' : ' :effects []'
      const callback = host ? 'change' : 'local'
      const arg = setup ? `(do (read) ${callback})` : callback
      const call = `(${relay ? 'use ' : ''}${target} ${initial} ${arg})`
      const text = `(import data)
(import/fn read "env" "read" [] i32/T)
(fn/private change [(x ${type})] ${type} ${change})
(fn/private local [(x ${type})] ${type} ${local})
(fn/private use [(k (-> ${type} (-> ${type} ${type}) ${type} :effects [(row 1)])) (x ${type}) (f (-> ${type} ${type}))] ${type} :effects [(call f)] (k x f))
(fn root [${param}] i32/T${bound}
  ${extract(call)})`
      const changed = host && invoke
      // The receiver must allow the full declared row for an inline helper, even if it ignores g.
      const path = setup ? ['root', 'read'] : host && lambda ? ['root', 'use', 'change', 'read']
        : changed ? ['root', ...(relay ? ['use'] : []), target, 'change', 'read'] : null
      const expected = !!path && !allow
      const unbounded = text.replace(bound, '')
      const runs = samples.map(input => ({input, calls: Number(setup) + Number(changed), result: result(input, changed, invoke)}))
      const queries = lambda ? [] : [['7 ' + (text.split('\n')[6].indexOf(target) + 1), signature]]
      yield {text, path, expected, unbounded, replay: expected ? unbounded : text, queries, runs}
    }
  }
}

// Constructing a present option can run setup even when its payload is ignored.
function* unusedOptions() {
  for (const mode of ['optional', 'some', 'choice', 'default']) {
    const presence = mode === 'optional' ? ' :optional' : mode === 'default' ? ' :default (variant _ None)' : ''
    const absent = presence ? '(use)' : '(use (variant _ None))'
    for (const invoke of [true, false]) for (const kind of ['named', 'inline', 'saved']) {
      const literal = '(lambda [] (read))'
      const saved = kind === 'saved'
      const callback = kind === 'named' ? 'read' : saved ? 'saved' : literal
      const some = `(variant _ Some ${callback})`
      const value = mode === 'optional' ? callback : mode === 'choice' ? `(if flag ${some} (variant _ None))` : some
      for (const setup of [false, true]) for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const call = `(use :f ${setup ? `(do (read) ${value})` : value})`
        const body = saved ? `(let saved ${literal} ${call})` : call
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(fn/private use [(f (option/T (-> i32/T))${presence})] i32/T
  ${invoke ? '(match f ((Some g) (g)) ((None) 3))' : '3'})
(fn root [(flag bool/T)] i32/T${bound}
  (do ${absent} ${body}))`
        const runs = [0, 1].map(input => {
          const called = invoke && (mode !== 'choice' || input === 1)
          return {input, calls: Number(setup) + Number(called), result: called ? 7 : 3}
        })
        const path = setup ? ['root', 'read'] : invoke ? (kind === 'named' ? ['root', 'use', 'read'] : ['root', 'read']) : null
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs, input: 1}
      }
    }
  }
}

// A throw while evaluating an operand reaches the handler before the surrounding throw.
function* caughtCallbacks() {
  for (const capture of [false, true]) for (const nullable of [false, true]) {
    const handler = capture ? 'catch/ref retry [a _ b caught]' : 'catch retry [a _ b]'
    const type = nullable ? '(Nullable (FnRef i32/T))' : '(FnRef i32/T)'
    const ref = name => nullable ? `(ref/nullable (ref/func ${name}))` : `(ref/func ${name})`
    for (const helper of [false, true]) for (const slot of [0, 1]) {
      const name = slot ? 'b' : 'a'
      const invoke = nullable ? `(apply (ref/require-non-null ${name}))` : `(${name})`
      for (const target of ['local', 'read', 'interrupt']) {
        const unresolved = target === 'interrupt'
        const outer = target === 'read' ? 'read' : 'local'
        const other = outer === 'read' ? 'local' : 'read'
        const left = ref(slot ? other : outer)
        const right = ref(slot ? outer : other)
        const value = unresolved ? '(interrupt)' : '0'
        const body = `(try (throw retry ${helper ? 'x' : left} ${value} ${helper ? 'y' : right}) (${handler} ${invoke}))`
        const route = helper ? `(fn/private helper [(x ${type}) (y ${type})] i32/T ${body})\n` : ''
        const text = `(import/fn read "env" "read" [] i32/T)
(tag retry [${type} i32/T ${type}])
(fn/private local [] i32/T 3)
(fn/private interrupt [] i32/T (throw retry ${ref('read')} 0 ${ref('read')}))
${route}(fn root [] i32/T :effects [] ${helper ? `(helper ${left} ${right})` : body})`
        const expected = target !== 'local'
        const path = expected ? ['root', ...(helper ? ['helper'] : []), ...(unresolved ? [] : ['read'])] : null
        yield {text, expected, unresolved, path, calls: Number(expected), result: expected ? 7 : 3}
      }
    }
  }
}

// An initializer in a different field can replace the entire record received by the handler.
function* caughtRecords() {
  for (const capture of [false, true]) for (const nullable of [false, true]) {
    const type = nullable ? '(Nullable (FnRef i32/T))' : '(FnRef i32/T)'
    const ref = name => nullable ? `(ref/nullable (ref/func ${name}))` : `(ref/func ${name})`
    const handler = capture ? 'catch/ref' : 'catch'
    for (const mode of ['fresh', 'saved', 'helper']) for (const slot of ['first', 'second']) {
      for (const pattern of [false, true]) for (const target of ['local', 'read', 'mutable', 'interrupt']) {
        if (target === 'interrupt' && mode !== 'fresh') continue
        const mutable = target === 'mutable'
        const unresolved = mutable || target === 'interrupt'
        const field = name => `(${mutable && name === slot ? 'mut ' : ''}${name} ${type})`
        const selected = target === 'read' || mutable ? 'read' : 'local'
        const other = selected === 'read' ? 'local' : 'read'
        const value = name => ref(name === slot ? selected : other)
        const payload = `(new Envelope (new Pair ${value('first')} ${value('second')}) ${target === 'interrupt' ? '(interrupt)' : '0'})`
        const binding = pattern ? `{pair {${slot} act}}` : 'box'
        const get = pattern ? 'act' : `(get (get box pair) ${slot})`
        const invoke = `(apply ${nullable ? `(ref/require-non-null ${get})` : get})`
        const body = `(try (throw retry ${mode === 'fresh' ? payload : 'saved'})
  (${handler} retry [${binding}${capture ? ' caught' : ''}] ${invoke}))`
        const helper = mode === 'helper' ? `(fn/private helper [(saved Envelope)] i32/T ${body})\n` : ''
        const root = helper ? `(helper ${payload})` : mode === 'saved' ? `(let saved ${payload} ${body})` : body
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Pair [${field('first')} ${field('second')}])
(struct Envelope [(pair Pair) (mut count i32/T)])
(tag retry [Envelope])
(fn/private local [] i32/T 3)
(fn/private interrupt [] i32/T (throw retry (new Envelope (new Pair ${ref('read')} ${ref('read')}) 1)))
${helper}(fn root [] i32/T :effects [] ${root})`
        const expected = target !== 'local'
        const path = expected ? ['root', ...(helper ? ['helper'] : []), ...(unresolved ? [] : ['read'])] : null
        yield {text, expected, unresolved, path, calls: Number(expected), result: expected ? 7 : 3}
      }
    }
  }
}

// A nested argument can replace an entire exception payload before the outer throw.
function* caughtCases() {
  for (const capture of [false, true]) for (const wrapped of [false, true]) {
    const handler = capture ? 'catch/ref retry [value caught]' : 'catch retry [value]'
    const payload = item => wrapped ? `(new Envelope ${item})` : item
    const subject = wrapped ? '(get value item)' : 'value'
    for (const nullable of [false, true]) for (const returned of [false, true]) {
      const type = nullable ? '(Nullable (FnRef i32/T))' : '(FnRef i32/T)'
      const ref = name => nullable ? `(ref/nullable (ref/func ${name}))` : `(ref/func ${name})`
      const invoke = nullable ? '(apply (ref/require-non-null act))' : '(act)'
      for (const target of ['local', 'read', 'skip', 'interrupt']) {
        const unresolved = target === 'interrupt'
        const item = target === 'skip' ? '(variant Task Skip)'
          : `(variant Task Run ${ref(unresolved ? 'local' : target)} ${unresolved ? '(interrupt)' : '0'})`
        const choose = expr => `(match ${expr} ((Run act _) ${invoke}) ((Skip) 3))`
        const attempt = body => `(try (throw retry ${payload(item)}) (${handler} ${body}))`
        const expr = returned ? `(let value ${attempt('value')} ${choose(subject)})` : attempt(choose(subject))
        const text = `(import/fn read "env" "read" [] i32/T)
(enum Task (Run ${type} i32/T) (Skip))
(struct Envelope [(item Task)])
(tag retry [${wrapped ? 'Envelope' : 'Task'}])
(fn/private local [] i32/T 3)
(fn/private interrupt [] i32/T (throw retry ${payload(`(variant Task Run ${ref('read')} 1)`)}))
(fn root [] i32/T :effects [] ${expr})`
        const expected = unresolved || target === 'read'
        yield {text, expected, unresolved, path: unresolved ? ['root'] : expected ? ['root', 'read'] : null,
          calls: Number(expected), result: expected ? 7 : 3}
      }
    }
  }
}

// A named optional field wraps its initializer once and an omitted field supplies None.
function* caughtOptionFields() {
  for (const capture of [false, true]) for (const pattern of [false, true]) {
    const binding = pattern ? '{:work}' : 'job'
    const handler = capture ? `catch/ref retry [${binding} err]` : `catch retry [${binding}]`
    const subject = pattern ? 'work' : '(get job work)'
    for (const nullable of [false, true]) {
      const type = nullable ? '(Nullable (FnRef i32/T))' : '(FnRef i32/T)'
      const ref = name => nullable ? `(ref/nullable (ref/func ${name}))` : `(ref/func ${name})`
      const invoke = nullable ? '(apply (ref/require-non-null act))' : '(act)'
      for (const target of ['local', 'read', 'absent', 'interrupt']) {
        const unresolved = target === 'interrupt'
        const field = target === 'absent' ? '' : unresolved ? `work ${ref('local')} code (interrupt)` : `work ${ref(target)}`
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(struct Job [(work (option/T ${type}) :optional) (code (option/T i32/T) :optional)])
(tag retry [Job])
(fn/private local [] i32/T 3)
(fn/private interrupt [] i32/T (throw retry (new Job {work ${ref('read')}})))
(fn root [] i32/T :effects [] (try (throw retry (new Job {${field}}))
  (${handler} (match ${subject} ((Some act) ${invoke}) ((None) 3)))))`
        const expected = unresolved || target === 'read'
        yield {text, expected, unresolved, path: unresolved ? ['root'] : expected ? ['root', 'read'] : null,
          calls: Number(expected), result: expected ? 7 : 3}
      }
    }
  }
}

// A handler must account for every delivery of the selected payload position.
function* conditionalThrows() {
  const run = (input, name) => ({input, calls: Number(name === 'read'), result: name === 'read' ? 7 : 3})
  for (const shape of ['callback', 'record', 'case']) for (const capture of [false, true]) {
    const type = shape === 'callback' ? '(FnRef i32/T)' : shape === 'record' ? 'Job' : 'Task'
    const value = name => shape === 'callback' ? `(ref/func ${name})`
      : shape === 'record' ? `(new Job (ref/func ${name}))` : `(variant Task Run (ref/func ${name}))`
    const invoke = shape === 'callback' ? '(item)' : shape === 'record' ? '(apply (get item work))'
      : '(match item ((Run act) (act)) ((Skip) 3))'
    for (const slot of [0, 1]) for (const normal of [false, true]) {
      const other = name => name === 'read' ? 'local' : 'read'
      const send = name => `(throw retry ${value(slot ? other(name) : name)} ${value(slot ? name : other(name))})`
      const handler = capture ? 'catch/ref retry [a b caught]' : 'catch retry [a b]'
      for (const first of targets) for (const last of targets) {
        const body = `(if flag ${send(first)} ${normal ? value(last) : send(last)})`
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Job [(work (FnRef i32/T))])
(enum Task (Run (FnRef i32/T)) (Skip))
(tag retry [${type} ${type}])
(fn/private local [] i32/T 3)
(fn root [(flag bool/T)] i32/T :effects []
  (let item (try ${body} (${handler} ${slot ? 'b' : 'a'})) ${invoke}))`
        const expected = first === 'read' || last === 'read'
        yield {text, expected, path: expected ? ['root', 'read'] : null, input: Number(first === 'read'),
          runs: [run(1, first), run(0, last)]}
      }
    }
  }
}

// A call anywhere in the conditional can replace the visible payload.
function* interruptedThrows() {
  for (const capture of [false, true]) for (const nested of [false, true]) {
    const handler = capture ? 'catch/ref retry [{:work} _ caught]' : 'catch retry [{:work} _]'
    const send = arg => `(throw retry (new Job (ref/func local)) ${arg})`
    for (const position of ['predicate', 'operand', 'completion']) {
      const predicate = position === 'predicate'
      const other = position === 'completion' ? '(interrupt)' : send(position === 'operand' ? '(interrupt)' : '0')
      const branch = `(if ${predicate ? '(interrupt)' : 'flag'} ${send('0')} ${other})`
      const body = nested ? `(if flag ${send('0')} ${branch})` : branch
      const text = `(import/fn read "env" "read" [] i32/T)
(struct Job [(work (FnRef i32/T))])
(tag retry [Job i32/T])
(fn/private local [] i32/T 3)
(fn/private interrupt [] ${predicate ? 'bool/T' : 'i32/T'} (throw retry (new Job (ref/func read)) 0))
(fn root [(flag bool/T)] i32/T :effects []
  (try ${body} (${handler} (work))))`
      const always = predicate && !nested
      yield {text, expected: true, unresolved: true, path: ['root'], input: 0,
        runs: [{input: 0, result: 7, calls: 1}, {input: 1, result: always ? 7 : 3, calls: Number(always)}]}
    }
  }
}

// A guarded arm, an ordinary arm and the fallback can each contribute the selected callback.
function* matchedThrows() {
  for (const capture of [false, true]) for (const slot of [0, 1]) for (const normal of [false, true]) {
    const handler = capture ? 'catch/ref retry [a b caught]' : 'catch retry [a b]'
    const send = name => {
      const other = name === 'read' ? 'local' : 'read'
      return `(throw retry (ref/func ${slot ? other : name}) (ref/func ${slot ? name : other}))`
    }
    for (const first of targets) for (const second of targets) for (const last of targets) {
      const choices = [first, second, last]
      const input = choices.indexOf('read')
      const text = `(import/fn read "env" "read" [] i32/T)
(tag retry [(FnRef i32/T) (FnRef i32/T)])
(fn/private local [] i32/T 3)
(fn root [(n i32/T)] i32/T :effects []
  (let ready (= n 0)
    (let act (try (match n
      (_ :when ready ${send(first)})
      (1 ${send(second)})
      (_ ${normal ? `(ref/func ${last})` : send(last)}))
      (${handler} ${slot ? 'b' : 'a'}))
      (act))))`
      yield {text, expected: input >= 0, path: input >= 0 ? ['root', 'read'] : null, input,
        runs: choices.map((name, input) => ({input, calls: Number(name === 'read'), result: name === 'read' ? 7 : 3}))}
    }
  }
}

// An earlier throw can replace even a payload shared by all visible arms.
function* interruptedMatch(subject) {
  for (const capture of [false, true]) for (const nested of [false, true]) {
    const handler = capture ? 'catch/ref retry [act caught]' : 'catch retry [act]'
    const send = '(throw retry (ref/func local))'
    const part = '(interrupt flag)'
    const match = `(match ${subject ? part : 'flag'} (_ :when ${subject ? 'flag' : part} ${send}) (_ ${send}))`
    const body = nested ? `(if flag ${match} ${send})` : match
    const text = `(import/fn read "env" "read" [] i32/T)
(tag retry [(FnRef i32/T)])
(fn/private local [] i32/T 3)
(fn/private interrupt [(stop bool/T)] bool/T (if stop (throw retry (ref/func read)) false))
(fn root [(flag bool/T)] i32/T :effects [] (try ${body} (${handler} (act))))`
    yield {text, expected: true, unresolved: true, path: ['root'], input: 1,
      runs: [{input: 0, result: 3, calls: 0}, {input: 1, result: 7, calls: 1}]}
  }
}

function* throwingSubjects() { yield* interruptedMatch(true) }
function* throwingGuards() { yield* interruptedMatch(false) }

// A prefix can deliver a different callback before the final throw runs.
function* orderedThrows(bind) {
  for (const capture of [false, true]) for (const record of [false, true]) {
    const value = name => record ? `(new Job (ref/func ${name}))` : `(ref/func ${name})`
    const handler = `catch${capture ? '/ref' : ''} retry [${record ? '{work act}' : 'act'}${capture ? ' caught' : ''}]`
    for (const saved of [false, true]) for (const first of [...targets, 'interrupt']) for (const last of targets) {
      const unresolved = first === 'interrupt'
      const prefix = unresolved ? '(interrupt flag)' : `(if flag (throw retry ${value(first)}) ())`
      const dead = saved ? ` (throw retry ${value('read')})` : ''
      const body = bind ? `(let/* [(work ${value(last)}) (_ ${prefix}) (item work)] (throw retry item))`
        : `(do () ${prefix} (throw retry ${value(last)})${dead})`
      const caught = `(try ${body} (${handler} ${saved ? 'act' : '(act)'}))`
      const text = `(import/fn read "env" "read" [] i32/T)
(struct Job [(work (FnRef i32/T))])
(tag retry [${record ? 'Job' : '(FnRef i32/T)'}])
(fn/private local [] i32/T 3)
(fn/private interrupt [(stop bool/T)] unit/T (if stop (throw retry ${value('read')}) ()))
(fn root [(flag bool/T)] i32/T :effects [] ${saved ? `(let f ${caught} (f))` : caught})`
      const expected = first !== 'local' || last === 'read'
      yield {text, expected, unresolved, path: unresolved ? ['root'] : expected ? ['root', 'read'] : null,
        input: Number(first !== 'local'), runs: [last, first].map((name, input) =>
          ({input, calls: Number(name !== 'local'), result: name === 'local' ? 3 : 7}))}
    }
  }
}

function* bindingThrows() { yield* orderedThrows(true) }
function* sequenceThrows() { yield* orderedThrows(false) }

// A tagged handler can see several deliveries, but only from its own local declaration.
function* taggedThrows() {
  for (const equal of [false, true]) for (const capture of [false, true]) {
    const other = equal ? 'Job (FnRef i32/T)' : '(FnRef i32/T)'
    const first = name => `(throw left (new Job (ref/func ${name})) (ref/func read))`
    const second = name => `(throw right ${equal ? '(new Job (ref/func read)) ' : ''}(ref/func ${name}))`
    for (const saved of [false, true]) for (const reverse of [false, true]) {
      const arm = (tag, names) => `(${capture ? 'catch/ref' : 'catch'} ${tag} [${names}${capture ? ' e' : ''}] ${saved ? 'act' : '(act)'})`
      const handlers = [arm('left', '{work act} _'), arm('right', equal ? '_ act' : 'act')]
      if (reverse) handlers.reverse()
      for (const a of targets) for (const b of targets) for (const c of targets) {
        const body = `(match mode (0 ${first(a)}) (1 ${second(b)}) (_ ${first(c)}))`
        const caught = `(try ${body} ${handlers.join(' ')})`
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Job [(work (FnRef i32/T))])
(tag left [Job (FnRef i32/T)])
(tag right [${other}])
(fn/private local [] i32/T 3)
(fn root [(mode i32/T)] i32/T :effects [] ${saved ? `(let f ${caught} (f))` : caught})`
        const names = [a, b, c]
        const expected = names.includes('read')
        yield {text, expected, path: expected ? ['root', 'read'] : null, input: names.indexOf('read'),
          runs: names.map((name, input) => ({input, calls: Number(name === 'read'), result: name === 'read' ? 7 : 3}))}
      }
    }
  }
}

// A field read can hide an earlier throw in the receiver or an unselected initializer.
function* projectedThrows() {
  for (const nested of [false, true]) for (const saved of [false, true]) for (const capture of [false, true]) {
    for (const mode of ['direct', 'assigned', 'receiver', 'initializer']) for (const target of targets) {
      const assigned = mode === 'assigned'
      const source = nested ? '(get (new Box job) item)' : 'job'
      const other = mode === 'receiver' ? '(interrupt flag job)'
        : mode === 'initializer' ? '(new Job (ref/func local) (stop flag) 0)' : source
      const handler = capture ? 'catch/ref retry [act _ e]' : 'catch retry [act _]'
      const caught = `(try (throw retry (get ${source} work) (get ${other} id)) (${handler} ${saved ? 'act' : '(act)'}))`
      const text = `(import/fn read "env" "read" [] i32/T)
(struct Job [(${assigned ? 'mut ' : ''}work (FnRef i32/T)) (extra i32/T) (id i32/T)])
(struct Box [(item Job)])
(tag retry [(FnRef i32/T) i32/T])
(fn/private local [] i32/T 3)
(fn/private interrupt [(flag bool/T) (job Job)] Job (if flag (throw retry (ref/func read) 0) job))
(fn/private stop [(flag bool/T)] i32/T (if flag (throw retry (ref/func read) 0) 0))
(fn root [(flag bool/T)] i32/T :effects []
  (let job (new Job (ref/func ${target}) 0 3)
    (do ${assigned ? '(if flag (set job work (ref/func read)) ())' : '()'}
      ${saved ? `(let f ${caught} (f))` : caught})))`
      const unresolved = mode !== 'direct'
      const expected = unresolved || target === 'read'
      yield {text, expected, unresolved, path: unresolved ? ['root'] : expected ? ['root', 'read'] : null,
        input: 1, runs: [0, 1].map(input => {
          const called = target === 'read' || (input === 1 && unresolved)
          return {input, calls: Number(called), result: called ? 7 : 3}
        })}
    }
  }
}

// The chosen element and every earlier operand can contribute a different callback.
function* arrayDeliveries(modes) {
  for (const mode of modes) for (const slot of [0, 1]) {
    const changed = mode === 'mutable'
    const kind = changed ? 'array' : 'immutable-array'
    const second = {
      index: '(immutable-array/get (immutable-array/literal _ 1 2) (stop flag))',
      receiver: '(immutable-array/get (interrupt flag) 0)',
      element: '(immutable-array/get (immutable-array/literal _ 1 (stop flag)) 0)',
      count: '(immutable-array/get (immutable-array/repeat 1 (stop flag)) 0)',
    }[mode]
    for (const capture of [false, true]) for (const saved of [false, true]) for (const target of targets) {
      const names = slot ? ['read', target] : [target, 'read']
      const items = mode === 'repeat' ? `(immutable-array/repeat (ref/func ${target}) 2)`
        : `(${kind}/literal (FnRef i32/T) ${names.map(x => '(ref/func ' + x + ')').join(' ')})`
      const source = changed || mode === 'bound' ? 'xs' : items
      const handler = capture ? 'catch/ref retry [act _ e]' : 'catch retry [act _]'
      const caught = `(try (throw retry (${kind}/get ${source} ${slot}) ${second ?? '0'}) (${handler} ${saved ? 'act' : '(act)'}))`
      const invoke = saved ? `(let f ${caught} (f))` : caught
      const use = changed ? `(do (if flag (array/set xs ${slot} (ref/func read)) ()) ${invoke})` : invoke
      const text = `(import/fn read "env" "read" [] i32/T)
(tag retry [(FnRef i32/T) i32/T])
(fn/private local [] i32/T 3)
(fn/private stop [(flag bool/T)] i32/T (if flag (throw retry (ref/func read) 0) 1))
(fn/private interrupt [(flag bool/T)] (immutable-array/T i32/T)
  (if flag (throw retry (ref/func read) 0) (immutable-array/literal _ 1)))
(fn root [(flag bool/T)] i32/T :effects [] ${source === 'xs' ? `(let xs ${items} ${use})` : use})`
      const unresolved = changed || second !== undefined
      const expected = unresolved || target === 'read'
      yield {text, expected, unresolved, path: unresolved ? ['root'] : expected ? ['root', 'read'] : null,
        input: 1, runs: [target === 'read', expected].map((called, input) =>
          ({input, calls: Number(called), result: called ? 7 : 3}))}
    }
  }
}

function* indexedThrows() { yield* arrayDeliveries(['literal', 'bound', 'mutable', 'index', 'receiver']) }
function* initializedThrows() { yield* arrayDeliveries(['repeat', 'element', 'count']) }

// Either the protected expression or a completing handler can supply an aggregate.
function* tryAggregates() {
  const run = (input, name) => ({input, calls: Number(name === 'read'), result: name === 'read' ? 7 : 3})
  for (const shape of ['record', 'case', 'array']) for (const saved of [false, true]) {
    const ref = name => `(ref/func ${name})`
    const value = name => shape === 'record' ? `(new Job ${ref(name)})`
      : shape === 'case' ? `(variant Task Run ${ref(name)})` : `(immutable-array/literal (FnRef i32/T) ${ref(name)})`
    const invoke = item => shape === 'record' ? `(apply (get ${item} work))`
      : shape === 'case' ? `(match ${item} ((Run action) (action)) ((Skip) 3))` : `(apply (immutable-array/get ${item} 0))`
    for (const first of targets) for (const other of targets) {
      for (const clause of ['catch retry []', 'catch/ref retry [caught]', 'catch/all', 'rethrow']) {
        const branch = `(if flag ${value(first)} (throw retry))`
        const body = clause === 'rethrow' ? `(try ${branch} (catch/ref retry [err] (rethrow err)))` : branch
        const handler = clause === 'rethrow' ? 'catch retry []' : clause
        const expr = `(try ${body} (${handler} ${value(other)}))`
        const call = saved ? `(let result ${expr} ${invoke('result')})` : invoke(expr)
        const text = `(import/fn read "env" "read" [] i32/T)
(struct Job [(work (FnRef i32/T))])
(enum Task (Run (FnRef i32/T)) (Skip))
(tag retry [])
(fn/private local [] i32/T 3)
(fn root [(flag bool/T)] i32/T :effects [] ${call})`
        const expected = first === 'read' || other === 'read'
        yield {text, expected, path: expected ? ['root', 'read'] : null,
          input: Number(first === 'read'), runs: [run(1, first), run(0, other)]}
      }
    }
  }
}

// Compare the normal and exceptional values of a callback expression before invoking its result.
function* tryResults() {
  const base = `(import/fn read "env" "read" [] i32/T)
(fn/private local [] i32/T 3)`
  const run = (input, name) => ({input, calls: Number(name === 'read'), result: name === 'read' ? 7 : 3})
  for (const nullable of [false, true]) for (const saved of [false, true]) {
    const invoke = item => `(apply ${nullable ? `(ref/require-non-null ${item})` : item})`
    const call = item => saved ? `(let action ${item} ${invoke('action')})` : invoke(item)
    for (const native of [false, true]) {
      function value(name) {
        const item = native ? `(ref/func ${name})` : name
        return nullable ? `(ref/nullable ${item})` : item
      }
      for (const first of targets) for (const other of targets) {
        for (const clause of ['catch retry []', 'catch/ref retry [caught]', 'catch/all', 'rethrow']) {
          const branch = `(if flag ${value(first)} (throw retry))`
          const body = clause === 'rethrow' ? `(try ${branch} (catch/ref retry [err] (rethrow err)))` : branch
          const handler = clause === 'rethrow' ? 'catch retry []' : clause
          const expression = `(try ${body} (${handler} ${value(other)}))`
          const text = `${base}
(tag retry [])
(fn root [(flag bool/T)] i32/T :effects [] ${call(expression)})`
          const expected = first === 'read' || other === 'read'
          yield {text, expected, path: expected ? ['root', 'read'] : null,
            input: Number(first === 'read'), runs: [run(1, first), run(0, other)]}
        }
      }
    }
    const type = nullable ? '(Nullable (FnRef i32/T))' : '(FnRef i32/T)'
    const ref = name => nullable ? `(ref/nullable (ref/func ${name}))` : `(ref/func ${name})`
    for (const target of ['local', 'read', 'interrupt']) {
      const unresolved = target === 'interrupt'
      const arg = unresolved ? '(interrupt)' : '0'
      const expression = `(try (throw retry ${ref(unresolved ? 'local' : target)} ${arg}) (catch retry [f _] f))`
      const text = `${base}
(tag retry [${type} i32/T])
(fn/private interrupt [] i32/T (throw retry ${ref('read')} 0))
(fn root [] i32/T :effects [] ${call(expression)})`
      const expected = target !== 'local'
      yield {text, expected, unresolved, path: unresolved ? ['root'] : expected ? ['root', 'read'] : null,
        calls: Number(expected), result: expected ? 7 : 3}
    }
  }
}

// The two callback representations share the same presence and invocation rules.
function* nullableCalls() {
  for (const kind of ['->', 'FnRef']) {
    const wrap = name => `(ref/nullable ${kind === '->' ? name : `(ref/func ${name})`})`
    const absent = '(ref/null Item)'
    for (const site of ['require', 'match', 'factory', 'field', 'ignore']) {
      for (const target of ['read', 'local', null]) {
        if (!target && (site === 'require' || site === 'ignore')) continue
        const value = target ? wrap(target) : absent
        const chosen = site === 'factory' ? '(make)' : value
        const input = site === 'require' ? `(select ${chosen} ${wrap('local')} flag)` : `(if flag ${chosen} ${absent})`
        const invoke = site === 'require' ? '(apply (ref/require-non-null f))'
          : site === 'ignore' ? '3'
          : site === 'field' ? '(match (new Box f) ({item (non-null g)} (apply g)) ({item null} 3))'
          : '(match f ((non-null g) (apply g)) (null 3))'
        for (const setup of [false, true]) for (const allow of [false, true]) {
          const bound = allow ? ' :effects [read]' : ' :effects []'
          const text = `(import/fn read "env" "read" [] i32/T)
(type/alias Item (${kind} i32/T))
(struct Box [(item (Nullable Item))])
(fn/private local [] i32/T 5)
(fn/private make [] (Nullable Item) ${value})
(fn/private use [(f (Nullable Item))] i32/T ${invoke})
(fn root [(flag bool/T)] i32/T${bound} (use ${setup ? `(do (read) ${input})` : input}))`
          const runs = [0, 1].map(input => {
            const called = site === 'ignore' ? null : input ? target : site === 'require' ? 'local' : null
            return {input, calls: Number(setup) + Number(called === 'read'), result: called === 'read' ? 7 : called ? 5 : 3}
          })
          const path = setup ? ['root', 'read'] : runs[1].calls ? ['root', 'use', 'read'] : null
          const expected = !!path && !allow
          const unbounded = text.replace(bound, '')
          yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs, input: 1}
        }
      }
    }
  }
}

// Only the selected helper can invoke the callback, but constructing it always runs setup.
function* unusedData() {
  const point = '(data/Point i32/T)'
  const event = '(data/Event i32/T)'
  const make = x => `(new ${point} ${x})`
  for (const record of [true, false]) {
    const type = record ? point : event
    const wrap = x => record ? make(x) : `(variant ${event} Move ${make(x)})`
    const get = x => record ? `(get ${x} x)` : `(match ${x} ((Move p) (get p x)))`
    const helper = body => `(lambda [(p ${type}) (f (-> ${type} ${type}))] ${body})`
    const literal = `(lambda [(p ${type})] ${wrap(`(+ ${get('p')} (read))`)})`
    for (const kind of ['named', 'local', 'inline', 'choice']) for (const invoke of [true, false]) {
      const target = helper(invoke ? '(f p)' : 'p')
      const named = invoke ? 'data/through' : 'data/skip'
      for (const saved of [false, true]) for (const setup of [false, true]) for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const callback = saved ? 'saved' : literal
        const arg = setup ? `(do (read) ${callback})` : callback
        const input = wrap('35')
        const call = kind === 'named' ? `(${named} :f ${arg} :x ${input})`
          : kind === 'local' ? `(let h ${target} (h ${input} ${arg}))`
          : kind === 'inline' ? `(apply ${target} ${input} ${arg})`
          : `(apply (if flag ${target} ${helper('p')}) ${input} ${arg})`
        const body = saved ? `(let saved ${literal} ${call})` : call
        const text = `(import data)
(import/fn read "env" "read" [] i32/T)
(fn root [(flag bool/T)] i32/T${bound}
  ${get(body)})`
        const runs = [0, 1].map(input => {
          const called = invoke && (kind !== 'choice' || input === 1)
          return {input, calls: Number(setup) + Number(called), result: called ? 42 : 35}
        })
        const path = setup || invoke ? ['root', 'read'] : null
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs, input: 1}
      }
    }
  }
}

// All permutations have the same sum of callback locations.
function* captureCollisions() {
  const orders = ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']
  const call = order => `(pick ${[...order].join(' ')})`
  for (const first of orders) for (const second of orders) {
    for (const slot of [0, 1, 2]) {
      const text = `(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects []
  (let/* [
    (a (lambda [] 42))
    (b (lambda [] 23))
    (c read)
    (pick (lambda [(x (-> i32/T)) (y (-> i32/T)) (z (-> i32/T))] (${'xyz'[slot]})))]
    (do ${call(first)} ${call(second)})))`
      const calls = Number(first[slot] === 'c') + Number(second[slot] === 'c')
      const result = {a: 42, b: 23, c: 7}[second[slot]]
      yield {text, expected: calls > 0, path: calls ? ['root', 'read'] : null, runs: [{calls, result}]}
    }
  }
}

function* ignoredInputs() {
  yield* unusedSlots(false, ['if', 'select', 'match'])
}

function* namedInputs() {
  yield* unusedSlots(true, ['direct', 'alias', 'if', 'select', 'match'])
}

// Only one callback slot can read and only the first helper can use that slot.
function* unusedSlots(named, kinds) {
  for (const kind of kinds) for (const slot of [0, 1]) {
    for (const invoke of [true, false]) for (const boundLocal of [false, true]) {
      const params = '[(x (-> i32/T)) (y (-> i32/T))]'
      const host = slot ? '(y)' : '(x)'
      const pure = slot ? '(x)' : '(y)'
      const fixed = kind === 'direct' || kind === 'alias'
      const choice = fixed ? 'first' : kind === 'if' ? '(if flag first second)'
        : kind === 'match' ? '(match flag (true first) (false second))' : '(select first second flag)'
      for (const setup of [false, true]) for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const literal = '(lambda [] (read))'
        const callback = boundLocal ? 'saved' : literal
        const arg = setup ? `(do (read) ${callback})` : callback
        const [x, y] = slot ? ['(lambda [] 3)', arg] : [arg, '(lambda [] 3)']
        const send = kind === 'direct' ? `(first :y ${y} :x ${x})` : `(g ${x} ${y})`
        const call = boundLocal ? `(let saved ${literal} ${send})` : send
        const first = invoke ? host : pure
        const body = kind === 'direct' ? call : kind === 'alias' ? `(let g first ${call})`
          : `(let/* [
    ${named ? '' : `(first (lambda ${params} ${first}))\n    `}(second (lambda ${params} ${pure}))
    (g ${choice})]
    ${call})`
        const text = `(import/fn read "env" "read" [] i32/T)
${named ? `(fn/private first ${params} i32/T ${first})\n` : ''}(fn root [(flag bool/T)] i32/T${bound}
  ${body})`
        const runs = [0, 1].map(input => {
          const reads = invoke && (fixed || input === 1)
          return {input, calls: Number(setup) + Number(reads), result: reads ? 7 : 3}
        })
        const path = setup || invoke ? ['root', 'read'] : null
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs, input: 1}
      }
    }
  }
}

// A selected local receives the direct callback independently of the checked receiver.
function* directChoices() {
  for (const kind of ['if', 'match', 'select']) for (const uses of [2, 0]) {
    for (const direct of [true, false]) for (const receiver of [false, true]) {
      const other = '(lambda [(f (-> i32/T))] 0)'
      const choice = kind === 'if' ? `(if flag h ${other})`
        : kind === 'match' ? `(match flag (_ :when flag h) (_ ${other}))` : `(select h ${other} flag)`
      const call = `(let g ${choice} (let alias g (alias ${direct ? 'read' : 'local'})))`
      const path = direct && uses ? ['root', 'read'] : receiver ? ['root', 'use', 'read'] : null
      for (const sum of [`(+ (use h) ${call})`, `(+ ${call} (use h))`]) for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k ${receiver ? 'read' : 'local'}))
(fn root [(flag bool/T)] i32/T${bound}
  (let h (lambda [(f (-> i32/T))] ${uses ? '(+ (f) (f))' : '0'}) ${sum}))`
        const runs = [0, 1].map(input => {
          const calls = uses * (Number(receiver) + input * Number(direct))
          return {input, calls, result: 7 * calls + 3 * (uses * (1 + input) - calls)}
        })
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs, input: 1}
      }
    }
  }
}

// Choosing a helper evaluates its setup once and applies the receiver's row only to its body.
function* helperChoices() {
  for (const kind of ['if', 'select', 'match']) for (const bind of [false, true]) {
    for (const setup of ['none', 'condition', 'arm']) for (const host of [true, false]) {
      const test = setup === 'condition' ? '(do (read) flag)' : 'flag'
      const once = '(lambda [(f (-> i32/T))] (f))'
      const no = setup === 'arm' ? `(do (read) ${once})` : once
      const choice = kind === 'if' ? `(if ${test} twice ${no})`
        : kind === 'select' ? `(select twice ${no} ${test})` : `(match flag (_ :when ${test} twice) (_ ${no}))`
      const body = bind ? `(let chosen ${choice} (use chosen))` : `(use ${choice})`
      const path = setup !== 'none' ? ['root', 'read'] : host ? ['root', 'use', 'read'] : null
      for (const allow of [false, true]) {
        const bound = allow ? ' :effects [read]' : ' :effects []'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k ${host ? 'read' : 'local'}))
(fn root [(flag bool/T)] i32/T${bound}
  (let twice (lambda [(f (-> i32/T))] (+ (f) (f))) ${body}))`
        const runs = [0, 1].map(input => {
          const eager = setup === 'condition' || (setup === 'arm' && (!input || kind === 'select'))
          const uses = input + 1
          return {input, calls: Number(eager) + (host ? uses : 0), result: uses * (host ? 7 : 3)}
        })
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, path, expected, unbounded, replay: expected ? unbounded : text, runs}
      }
    }
  }
}

// Compare extraction and aliasing against two independent inline applications.
function* localRows() {
  for (const readAt of ['', 'first', 'second']) for (const uses of [1, 2]) {
    const helper = `(lambda [(f (-> i32/T))] ${uses === 1 ? '(f)' : '(+ (f) (f))'})`
    const call = (left, right) => `(+ (first ${left}) (second ${right}))`
    for (const eager of [false, true]) for (const allow of [false, true]) {
      const init = eager ? `(do (read) ${helper})` : helper
      const bound = allow ? ' :effects [read]' : ' :effects []'
      const path = eager ? ['root', 'read'] : readAt ? ['root', readAt, 'read'] : null
      const count = readAt ? uses : 0
      for (const body of [
        eager ? `(do (read) ${call(helper, helper)})` : call(helper, helper),
        `(let h ${init} ${call('h', 'h')})`,
        `(let h ${init} (let g h ${call('h', 'g')}))`,
        `(let h ${init} (let g h (let h g ${call('g', 'h')})))`,
      ]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 0)
(fn/private first [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k ${readAt === 'first' ? 'read' : 'local'}))
(fn/private second [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k ${readAt === 'second' ? 'read' : 'local'}))
(fn root [] i32/T${bound} ${body})`
        const expected = !!path && !allow
        const unbounded = text.replace(bound, '')
        yield {text, path, unbounded, expected, replay: expected ? unbounded : text,
          calls: count + Number(eager), result: 7 * count}
      }
    }
  }
}

// Invoke one captured closure twice with independently chosen callback sources.
function* lambdaRows() {
  for (const reads of [false, true]) for (const fixed of [false, true]) {
    for (const x of ['f', 'local', 'tick']) for (const y of ['f', 'local', 'tick']) {
      for (const capture of [false, true]) {
        const terms = [x, y].map(name => capture ? `(h ${name})` : `(${name})`)
        const contract = ` :effects [${fixed ? 'tick ' : ''}(row 0)]`
        const use = `(use (lambda [f] (+ ${terms.join(' ')})))`
        const root = capture ? `(let h (lambda [(x (-> i32/T))] (x)) ${use})` : use
        const calls = reads ? [x, y].filter(name => name === 'f').length : 0
        const ticks = [x, y].filter(name => name === 'tick').length
        const expected = ticks > 0 && !fixed
        const bound = capture ? '' : ` :effects [${[reads && 'read', fixed && 'tick'].filter(Boolean).join(' ')}]`
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn/private use [(k (-> (-> i32/T) i32/T${contract}))] i32/T (k ${reads ? 'read' : 'local'}))
(fn root [] i32/T${bound} ${root})`
        yield {text, expected, denied: ['tick'],
          replay: expected ? text.replace(contract, '').replace(bound, '') : text,
          runs: [{calls, ticks, result: 7 * calls + 11 * ticks}]}
      }
    }
  }
}

// The receiver must budget for the whole contract even if this helper ignores its input.
function* helperRows() {
  for (const fixed of [false, true]) for (const ticks of [0, 1]) {
    for (const uses of [0, 1, 2]) for (const reads of [false, true]) for (const alias of [false, true]) {
      const callback = reads ? 'read' : 'local'
      const contract = ` :effects [${fixed ? 'tick ' : ''}(row 0)]`
      const body = ['0', '(f)', '(+ (f) (f))'][uses]
      const call = alias ? `(let h k (h ${callback}))` : `(k ${callback})`
      for (const omit of reads && (!ticks || fixed) ? [false, true] : [false]) {
        const bound = ` :effects [${[fixed && 'tick', reads && !omit && 'read'].filter(Boolean).join(' ')}]`
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn helper [(f (-> i32/T))] i32/T (+ ${body} ${ticks ? '(tick)' : '0'}))
(fn/private use [(k (-> (-> i32/T) i32/T${contract}))] i32/T${bound} ${call})
(fn root [] i32/T (use helper))`
        const expected = omit || (ticks === 1 && !fixed)
        const calls = reads ? uses : 0
        const example = {text, expected, denied: [omit ? 'read' : 'tick'],
          replay: expected ? text.replace(contract, '').replace(bound, '') : text,
          runs: [{calls, ticks, result: 7 * calls + 11 * ticks}]}
        yield example
        const named = text.replace('(k (-> (-> i32/T)', '(k (-> (-> i32/T :effects [(row E)])').replace('(row 0)', '(row E)')
        yield {...example, text: named, replay: expected ? example.replay : named, sameAsPrevious: true}
        const alias = `(type/alias (Helper A) (-> (-> A :effects [(row E)]) A :effects [${fixed ? 'tick ' : ''}(row E)]))`
        const shared = text.replace(`(k (-> (-> i32/T) i32/T${contract}))`, '(k (Helper i32/T))') + '\n' + alias
        yield {...example, text: shared, replay: expected ? example.replay : shared, sameAsPrevious: true}
      }
    }
  }
}

// Identify free slots independently of both the callee order and the concrete root.
function* openRows() {
  const choices = ['x', 'y', 'read', 'local']
  for (const f of choices) for (const g of choices) for (let mask = 0; mask < 4; mask++) {
    const used = [f, g].filter((_, slot) => mask & (1 << slot))
    const slots = []
    const params = ['x', 'y'].map((name, slot) => {
      if (!used.includes(name)) return '(-> i32/T)'
      const variable = `(row ${slot})`
      slots.push(variable)
      return `(-> i32/T :effects [${variable}])`
    })
    const calls = used.filter(name => name === 'read').length
    const ticks = used.filter(name => name === 'x').length
    const labels = calls ? ['read', ...slots] : slots
    const suffix = ` :effects [${labels.join(' ')}]`
    const type = `(-> ${params.join(' ')} i32/T${suffix})`
    for (const allow of [false, true]) for (const call of [
      `(inner :g ${g} :f ${f})`, `(let alias inner (alias ${f} ${g}))`,
    ]) {
      const clause = ` :effects [(call x) (call y)${allow ? ' read' : ''}]`
      const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn inner [(f (-> i32/T)) (g (-> i32/T))] i32/T (+ ${mask & 1 ? '(f)' : '0'} ${mask & 2 ? '(g)' : '0'}))
(fn outer [(x (-> i32/T)) (y (-> i32/T))] i32/T${clause}
  ${call})
(fn root [] i32/T (outer tick local))`
      const expected = !allow && calls > 0
      yield {text, expected, type, replay: expected ? text.replace(clause, '') : text,
        runs: [{calls, ticks, result: 7 * calls + 11 * ticks}]}
    }
  }
}

// Account for evaluating a choice independently of the callback chosen at runtime.
function* rowChoices() {
  const names = ['x', 'y', 'read', 'local']
  for (const left of names) for (const right of names) {
    for (const invoke of [true, false]) for (const prepare of [false, true]) {
      const flag = prepare ? '(do (tick) flag)' : 'flag'
      const first = prepare ? `(do (tick) ${left})` : left
      for (const [strict, choice] of [
        [false, `(if ${flag} ${first} ${right})`],
        [true, `(select ${first} ${right} ${flag})`],
        [false, `(match ${flag} (true ${first}) (false ${right}))`],
      ]) {
        const clause = ' :effects [(call x) (call y) tick]'
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(fn inner [(f (-> i32/T))] i32/T ${invoke ? '(f)' : '0'})
(fn outer [(flag bool/T) (x (-> i32/T)) (y (-> i32/T))] i32/T${clause}
  (inner ${choice}))
(fn root [(flag bool/T)] i32/T (outer flag tick local))`
        const runs = [right, left].map((name, input) => {
          const calls = Number(invoke && name === 'read')
          const invoked = Number(invoke && name === 'x')
          const ticks = invoked + (prepare ? 1 + Number(strict || input) : 0)
          return {input, calls, ticks, result: 7 * calls + 11 * invoked}
        })
        const expected = runs.some(run => run.calls > 0)
        const slots = []
        const params = ['x', 'y'].map((name, i) => {
          if (!invoke || ![left, right].includes(name)) return '(-> i32/T)'
          const variable = `(row ${i + 1})`
          slots.push(variable)
          return `(-> i32/T :effects [${variable}])`
        })
        const labels = [...(expected ? ['read'] : []), ...(prepare ? ['tick'] : []), ...slots]
        const suffix = ` :effects [${labels.join(' ')}]`
        const type = `(-> bool/T ${params.join(' ')} i32/T${suffix})`
        yield {text, expected, type, runs, input: Number(left === 'read'),
          replay: expected ? text.replace(clause, '') : text}
      }
    }
  }
}

// The same lambda can capture different callbacks at successive calls.
function* inlineFactories() {
  const bodies = {
    direct: 'f',
    alias: '(let g f (let f local g))',
    shadow: '(let f local f)',
    choice: '(if (= flag 1) f local)',
    eager: '(do (f) local)',
    early: '(do (return f) local)',
  }
  for (const [mode, body] of Object.entries(bodies)) {
    for (const x of ['local', 'read']) for (const y of ['read', 'local']) {
      for (const use of ['direct', 'alias', 'discard']) {
        const call = name => {
          const make = `(wrap flag ${name})`
          if (use === 'discard') return `(let _ ${make} 0)`
          return use === 'direct' ? `(apply ${make})` : `(let f ${make} (f))`
        }
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private (produce A) [(make (-> A))] A (make))
(fn/private wrap [(flag i32/T) (f (-> i32/T))] (-> i32/T)
  (produce (lambda [] ${body})))
(fn root [(flag i32/T)] i32/T :effects []
  (+ (* 2 ${call(x)}) ${call(y)}))`
        const runs = [0, 1].map(input => {
          const invoke = use !== 'discard' && mode !== 'shadow' && (mode !== 'choice' || input === 1)
          const reads = name => name === 'read' && (mode === 'eager' || invoke)
          const value = name => use === 'discard' ? 0 : mode !== 'eager' && reads(name) ? 7 : 3
          return {input, calls: Number(reads(x)) + Number(reads(y)), result: 2 * value(x) + value(y)}
        })
        const unresolved = mode === 'early' && use !== 'discard'
        const expected = unresolved || runs.some(run => run.calls)
        const path = unresolved ? ['root'] : !expected ? null
          : mode === 'eager' ? ['root', 'wrap', 'read'] : ['root', 'read']
        yield {text, expected, runs, input: 1, path, unresolved}
      }
    }
  }
}

function* factoryInputs() {
  for (const x of ['host', 'safe']) for (const y of ['safe', 'host']) {
    for (const alias of [false, true]) for (const explicit of [false, true]) {
      for (const mode of ['call', 'alias', 'discard']) {
        const produce = explicit ? '(produce (-> i32/T))' : 'produce'
        const make = `(${produce} (if (= flag 1) ${x} ${y}))`
        const body = mode === 'discard' ? `(let _ ${make} 0)`
          : mode === 'alias' ? `(let f ${make} (f))` : `(apply ${make})`
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn host [] (-> i32/T) read)
(fn/private (produce A) [(make (-> A))] A
  ${alias ? '(let g make (g))' : '(make)'})
(fn root [(flag i32/T)] i32/T :effects [] ${body})`
        const runs = [y, x].map((name, input) => {
          const calls = Number(mode !== 'discard' && name === 'host')
          return {input, calls, result: mode === 'discard' ? 0 : calls ? 7 : 3}
        })
        const expected = runs.some(run => run.calls)
        yield {text, expected, runs, input: runs[1].calls ? 1 : 0, path: expected ? ['root', 'read'] : null}
      }
    }
  }
}

// The same arrow can have different host requirements at two sites in one proof.
// The same spelling denotes slot zero inside the helper and slot one outside it.
function* genericHelperRows() {
  const named = code => code.replace('(k (-> (-> A) A :effects [(row 0)])) (f (-> A))] A :effects [(call f)]',
    '(k (-> (-> A :effects [(row E)]) A :effects [(row E)])) (f (-> A :effects [(row E)]))] A :effects [(row E)]')
  for (const example of positionalHelperRows()) {
    yield example
    const text = named(example.text)
    assert.notEqual(text, example.text)
    yield {...example, text, replay: named(example.replay), unbounded: named(example.unbounded ?? example.replay), sameAsPrevious: true}
    const shared = code => code.replace('(k (-> (-> A) A :effects [(row 0)]))', '(k (Helper A))') +
      '\n(type/alias (Helper Item) (-> (-> Item :effects [(row E)]) Item :effects [(row E)]))'
    yield {...example, text: shared(example.text), replay: shared(example.replay),
      unbounded: shared(example.unbounded ?? example.replay), sameAsPrevious: true}
  }
}

function* positionalHelperRows() {
  const prefix = `(import/fn read "env" "read" [] i32/T)
(fn/private (invoke A) [(f (-> A))] A (f))
(fn local [] i32/T 3)
(fn yes [] bool/T true)
(fn/private (use A) [(k (-> (-> A) A :effects [(row 0)])) (f (-> A))] A :effects [(call f)] (k f))`
  const type = a => `(-> (-> (-> ${a}) ${a} :effects [(row 0)]) (-> ${a} :effects [(row 1)]) ${a} :effects [(row 1)])`
  for (const k of ['(lambda [f] (f))', 'invoke']) {
    for (const x of ['local', 'read']) for (const y of ['local', 'read']) {
      for (const allow of [false, true]) {
        const clause = allow ? ' :effects [read]' : ' :effects []'
        const text = `${prefix}
(fn root [] i32/T${clause}
  (+ (if (use invoke yes) 1 0)
    (+ (use ${k} ${x})
      ((use i32/T) ${k} ${y}))))`
        const queries = [['5 14', type('A')], ['7 11', type('bool/T')], ['8 9', type('i32/T')], ['9 9', type('i32/T')]]
        const calls = Number(x === 'read') + Number(y === 'read')
        const path = calls ? ['root', 'use', ...(k === 'invoke' ? ['invoke'] : []), 'read'] : null
        const expected = calls > 0 && !allow
        const unbounded = text.replace(clause, '')
        yield {text, expected, queries, unbounded, path, replay: expected ? unbounded : text, calls, result: 7 + 4 * calls}
      }
    }
    for (const use of ['use', '(use (-> i32/T))']) {
      const text = `${prefix}
(fn make [] (-> i32/T) read)
(fn root [] i32/T :effects [] (apply (${use} ${k} make)))`
      const replay = text.replace(' :effects []', '')
      yield {text, expected: true, replay, path: ['root', 'read'], calls: 1, result: 7}
    }
  }
}

// Returning the helper itself preserves its invocation row independently of its result.
function* helperResults() {
  const prefix = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn host [] (-> i32/T) read)
(fn eager [] (-> i32/T) (do (read) local))`
  for (const make of ['eager', 'safe', 'host']) for (const discard of [true, false]) {
    const call = `(apply ((keep (-> i32/T)) (lambda [g] (g))) ${make})`
    const text = `${prefix}
(fn/private (keep A) [(k (-> (-> A) A :effects [(row 0)]))] (-> (-> A) A) k)
(fn root [] i32/T :effects [] ${discard ? `(let _ ${call} 0)` : `(apply ${call})`})`
    const expected = make === 'eager' || (!discard && make === 'host')
    const path = make === 'eager' ? ['root', 'eager', 'read'] : expected ? ['root', 'read'] : null
    yield {text, expected, path, calls: Number(expected), result: discard ? 0 : make === 'host' ? 7 : 3}
  }
  for (const x of ['safe', 'host']) for (const y of ['safe', 'host']) {
    for (const capture of ['local', 'read']) for (const alias of [false, true]) {
      for (const body of ['(x)', '(y)', '(let g y (let y x (g)))', '(if (= flag 1) (y) saved)']) {
        const helper = `(lambda [x y] ${body})`
        const run = k => `(apply (use ${k} ${x} ${y}))`
        const text = `${prefix}
(fn/private (use A) [(k (-> (-> A) (-> A) A :effects [(row 0) (row 1)])) (x (-> A)) (y (-> A))] A
  :effects [(call x) (call y)] (k x y))
(fn root [(flag i32/T)] i32/T :effects []
  (let saved ${capture} ${alias ? `(let k ${helper} ${run('k')})` : run(helper)}))`
        const runs = [0, 1].map(input => {
          const calls = Number(body.startsWith('(if') && !input ? capture === 'read' : (body === '(x)' ? x : y) === 'host')
          return {input, calls, result: calls ? 7 : 3}
        })
        const expected = runs.some(run => run.calls)
        yield {text, expected, runs, path: expected ? ['root', 'read'] : null}
      }
    }
  }
}

function* genericRows() {
  const imports = ['read', 'tick']
  const types = ['i32/T', 'bool/T']
  const pairs = types.flatMap(a => types.map(b => [a, b]))
  for (const left of pairs) for (const right of pairs) {
    for (const f of ['local', 'tick']) for (const g of ['local', 'tick']) {
      for (let mask = 0; mask < 4; mask++) {
        const bound = imports.filter((_, i) => mask & (1 << i))
        const clause = ` :effects [${bound.join(' ')}]`
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 0)
(trait Source (value [] i32/T :static))
(impl Source i32/T (value local))
(impl Source bool/T (value read))
(fn (invoke A (B Source)) [(f (-> i32/T))] i32/T
  (+ (f) (method/static Source value B)))
(fn root [] i32/T${clause}
  (let alias invoke
    (+ ((alias ${left.join(' ')}) ${f})
      ((alias ${right.join(' ')}) ${g}))))`
        const row = pair => {
          const fixed = pair[1] === 'bool/T' ? 'read ' : ''
          return `(-> (-> i32/T :effects [(row 0)]) i32/T :effects [${fixed}(row 0)])`
        }
        const queries = [['7 6', '(-> (-> i32/T) i32/T)'], ['11 10', row(left)], ['12 9', row(right)]]
        const calls = [left, right].filter(pair => pair[1] === 'bool/T').length
        const ticks = [f, g].filter(callback => callback === 'tick').length
        const denied = imports.filter((name, i) => [calls, ticks][i] && !bound.includes(name))
        const expected = denied.length > 0
        yield {text, expected, queries, bound, denied, replay: expected ? text.replace(clause, '') : text,
          runs: [{calls, ticks, result: 7 * calls + 11 * ticks}]}
      }
    }
  }
}

// A result row is instantiated anew even when an alias is reused at two calls.
function* resultRows() {
  for (const body of ['f', '(let g f g)', '(lambda [] (f))', '(let g f (lambda [] (g)))',
    '(let h (lambda [] (f)) h)', '(let/* [(h (lambda [] (f))) (j h) (k j)] k)', '(do (return f) f)']) {
    for (const x of ['local', 'read']) for (const y of ['local', 'read']) {
      for (const alias of [false, true]) for (const discard of [false, true]) for (const allow of [false, true]) {
        const name = alias ? 'via' : 'keep'
        const first = `(${name} ${x})`
        const second = `((${name} i32/T) ${y})`
        const run = discard ? `(let _ ${first} (apply ${second}))` : `(+ (apply ${first}) (apply ${second}))`
        const clause = allow ? ' :effects [read]' : ' :effects []'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private (keep A) [(f (-> A))] (-> A :effects [(call f)]) :effects [] ${body})
(fn root [] i32/T${clause}
  ${alias ? `(let via keep ${run})` : run})`
        const calls = Number(!discard && x === 'read') + Number(y === 'read')
        const expected = calls > 0 && !allow
        const unbounded = text.replace('i32/T' + clause, 'i32/T')
        const queries = [['3 14', '(-> (-> A :effects [(row 0)]) (-> A :effects [(row 0)]) :effects [])']]
        const example = {text, expected, path: calls ? ['root', 'read'] : null, calls, result: (discard ? 3 : 6) + 4 * calls,
          unbounded, replay: expected ? unbounded : text, queries, reports: {keep: '(effects)'}}
        yield example
        const named = code => code.replace('(f (-> A))', '(f (-> A :effects [(row E)]))').replace('(call f)', '(row E)')
        yield {...example, text: named(text), replay: named(example.replay), unbounded: named(unbounded), sameAsPrevious: true}
        if (body !== '(do (return f) f)') {
          const infer = code => code.replace(' :effects [(call f)]) :effects []', ')')
          yield {...example, text: infer(text), replay: infer(example.replay), unbounded: infer(unbounded), sameAsPrevious: true}
        }
      }
    }
  }
}

// A failed operand runs the mapper and skips the remaining setup and all callback calls.
function* propagatedResults() {
  for (const option of [false, true]) for (const kind of ['->', 'FnRef']) for (const inline of [false, true]) {
    const type = `(${kind} i32/T)`
    const marked = `(${kind} i32/T :effects [(row 1)])`
    const wrap = (t, optional) => optional ? `(option/T ${t})` : `(result/T ${t} i32/T)`
    const result = wrap(type, option)
    const ok = kind === '->' ? '(lambda [] (f))' : 'f'
    const choice = `(if flag (variant ${result} ${option ? 'Some' : 'Ok'} ${ok}) (variant ${result} ${option ? 'None' : 'Err 5'}))`
    for (const mapped of [false, true]) for (const setup of [false, true]) for (const eager of [false, true]) {
      const optional = option && !mapped
      const handler = option ? ' :error (convert 5)' : ' :map-error convert'
      const unwrap = `(try/${option ? 'option' : 'result'} ${inline ? choice : '(make flag f)'}${mapped ? handler : ''})`
      const match = optional ? '(match value ((Some h) (apply h)) ((None) 5))' : '(match value ((Ok h) (apply h)) ((Err n) n))'
      const after = `${setup ? '(tick) ' : ''}${eager ? '(apply h) ' : ''}(variant _ ${optional ? 'Some' : 'Ok'} h)`
      const body = `(let h ${unwrap} ${setup || eager ? `(do ${after})` : after})`
      const effects = [mapped || setup ? 'tick' : '', eager ? '(row 1)' : ''].filter(Boolean).join(' ')
      const queries = [['6 5', `(-> bool/T ${marked} ${wrap(marked, optional)} :effects [${effects}])`]]
      for (const target of ['local', 'read']) for (const invoke of [false, true]) {
        const arg = kind === '->' ? target : `(ref/func ${target})`
        const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [(flag bool/T) (f ${type})] ${result} ${choice})
(fn relay [(flag bool/T) (f ${type})] ${wrap(type, optional)} ${setup ? `(do (tick) ${body})` : body})
(fn convert [(n i32/T)] i32/T (+ n (tick)))
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let value (relay flag ${arg}) ${invoke ? match : '0'}))`
        const runs = [0, 1].map(input => ({
          input,
          calls: input && target === 'read' ? Number(eager) + Number(invoke) : 0,
          ticks: Number(setup) + Number(input ? setup : mapped),
          result: !invoke ? 0 : input ? (target === 'read' ? 7 : 3) : mapped ? 16 : 5,
        }))
        yield {text, replay: text.replace(' :effects [tick]', ''), expected: runs[1].calls > 0,
          runs, queries, input: 1, slot: invoke ? 'direct' : 'relay'}
      }
    }
  }
}

// Inputs zero and one select different error targets. Input two bypasses the mapper.
function* inlineMappers() {
  yield* mapperCases(false)
}

// Forwarding the error callback does not change when its mapper calls it.
function* forwardedErrors() {
  yield* mapperCases(false, undefined, '(lambda [] (g))')
}

function* libraryMappers() {
  yield* mapperCases(true)
}

function* savedMappers() {
  yield* mapperCases(true, 'saved')
  yield* mapperCases(true, 'alias')
}

function* savedPropagation() {
  yield* mapperCases(false, 'saved')
  yield* mapperCases(false, 'alias')
}

function* mapperCases(library, binding, error = 'g') {
  for (const source of ['local', 'read']) for (const capture of ['local', 'read']) {
    for (const result of ['f', 'h', '(if (= n 0) f h)']) {
      for (const eager of [false, true]) for (const use of [true, false]) {
        const body = eager ? `(do (f) ${result})` : result
        const value = `(if (= n 2) (variant (result/T i32/T (-> i32/T)) Ok 1) (variant _ Err ${error}))`
        const mapper = binding ?? `(lambda [f] ${body})`
        const call = library ? `(result/map-error ${value} ${mapper})`
          : `(let x (try/result ${value} :map-error ${mapper}) (variant _ Ok x))`
        const make = binding ? `(let/* [
    (saved (lambda [(f (-> i32/T))] ${body}))${binding === 'alias' ? '\n    (alias saved)' : ''}]
    ${call})` : call
        const via = library ? ['result/map-error'] : []
        const replay = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn make [(n i32/T) (g (-> i32/T)) (h (-> i32/T))] (result/T i32/T (-> i32/T))
  ${make})
(fn root [(n i32/T)] i32/T
  (match (make n ${source} ${capture}) ((Ok x) x) ((Err h) ${use ? '(h)' : '0'})))`
        const text = replay.replace('root [(n i32/T)] i32/T', 'root [(n i32/T)] i32/T :effects []')
        const construction = eager && source === 'read'
        const runs = [0, 1].map(input => {
          const target = result === 'f' ? source : result === 'h' ? capture : input ? capture : source
          const invocation = use && target === 'read'
          return {input, calls: Number(construction) + Number(invocation), result: invocation ? 7 : use ? 3 : 0}
        })
        runs.push({input: 2, calls: 0, result: 1})
        const hit = runs.find(run => run.result === 7)
        const path = hit ? ['root', 'read'] : construction ? ['root', 'make', ...via, 'read'] : null
        const g = eager || result !== 'h' ? ' :effects [(row 1)]' : ''
        const h = result !== 'f' ? ' :effects [(row 2)]' : ''
        const invocation = result === 'f' ? '(row 1)' : result === 'h' ? '(row 2)' : '(row 1) (row 2)'
        const queries = [['4 5', `(-> i32/T (-> i32/T${g}) (-> i32/T${h}) (result/T i32/T (-> i32/T :effects [${invocation}])) :effects [${eager ? '(row 1)' : ''}])`]]
        const route = ['make', ...via].map(name => JSON.stringify(name)).join(' ')
        const reports = {make: eager ? `(effects\n  (callback "g" (path ${route})))` : '(effects)'}
        yield {text, replay, runs, path, reports, queries, expected: !!path, input: hit?.input ?? 0}
      }
    }
  }
}

// Both cases carry the same payload types but select different slots.
function* matchedInputs() {
  for (const native of [false, true]) for (const wrapped of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const result = name => wrapped ? `(new Hook ${name})` : name
    for (const first of [false, true]) for (const fallback of [false, true]) {
      const pair = read => `(new Pair ${ref(read ? 'read' : 'local')} ${ref(read ? 'local' : 'read')})`
      const payload = `${pair(first)} ${pair(!first)}`
      const a = `(variant Action A ${payload})`
      const b = `(variant Action B ${payload})`
      for (const saved of [false, true]) for (const [subject, yes, no] of [
        [b, !first, !first], [a, first, first], ['(variant Action Skip)', fallback, fallback],
        [`(if flag ${a} (variant Action Skip))`, first, fallback],
        [`(if flag ${a} ${b})`, first, !first]
      ]) {
        const choose = `(lambda [(x Action)]
      (match x
        ((A {left run} _) ${result('run')})
        ((B _ p) ${result('(get p left)')})
        (_ ${result(ref(fallback ? 'read' : 'local'))})))`
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(struct Pair [(left ${type}) (right ${type})])
(enum Action (A Pair Pair) (B Pair Pair) (Skip))
(struct Hook [(run ${type})])
(fn (visit A B) [(x A) (k (-> A B))] B (k x))
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    ${saved ? `(choose ${choose})\n    ` : ''}(value (visit ${subject} ${saved ? 'choose' : choose}))]
    (apply ${wrapped ? '(get value run)' : 'value'})))`
        const expected = yes || no
        const runs = [no, yes].map((calls, input) => ({input, calls: Number(calls), result: calls ? 7 : 3}))
        yield {text, expected, path: expected ? ['root', 'read'] : null, input: Number(yes), runs}
      }
    }
  }
}

// Read the same nested field before or after wrapping the selected value.
function* projectedInputs() {
  for (const native of [false, true]) for (const mutable of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const pair = (a, b) => `(new Pair ${ref(a)} ${ref(b)})`
    for (const first of [false, true]) for (const field of ['left', 'right']) {
      const original = first ? pair('read', 'local') : pair('local', 'read')
      const path = `(get (get x pair) ${field})`
      for (const [body, use] of [
        [path, 'value'],
        [`(new Hook ${path})`, '(get value run)'],
        ['(get x pair)', `(get value ${field})`]
      ]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(struct Pair [(left ${type}) (right ${type})])
(struct Box [(${mutable ? 'mut ' : ''}pair Pair)])
(struct Hook [(run ${type})])
(fn (visit A B) [(x A) (k (-> A B))] B (k x))
(fn root [] i32/T :effects []
  (let/* [
    (box (new Box ${original}))
    (alias box)
    (_ ${mutable ? `(set alias pair ${pair('read', 'read')})` : '()'})
    (value (visit box (lambda [x] ${body})))]
    (apply ${use})))`
        const expected = mutable || first === (field === 'left')
        yield {text, expected, unresolved: mutable, calls: Number(expected), result: expected ? 7 : 3,
          path: mutable ? ['root'] : expected ? ['root', 'read'] : null}
      }
    }
  }
}

// Both parameters have the same type and opposite callback targets.
function* aggregateInputs() {
  for (const native of [false, true]) for (const mutable of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    for (const tagged of [false, true]) for (const reversed of [false, true]) {
      const item = tagged ? 'Action' : 'Pair'
      const wrap = value => tagged ? `(variant Action Some ${value})` : value
      const pair = readLeft => `(new Pair ${ref(readLeft ? 'read' : 'local')} ${ref(readLeft ? 'local' : 'read')})`
      for (const first of [false, true]) for (const side of ['second', 'first']) for (const field of ['left', 'right']) {
        const selected = `(get box ${side})`
        const use = tagged ? `(match ${selected} ((Some p) (apply (get p ${field}))) ((Skip) 0))`
          : `(apply (get ${selected} ${field}))`
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(struct Pair [(${mutable ? 'mut ' : ''}left ${type}) (right ${type})])
(enum Action (Some Pair) (Skip))
(struct Box [(first ${item}) (second ${item})])
(fn (visit A B) [(x A) (y A) (k (-> A A B))] B (k x y))
(fn root [] i32/T :effects []
  (let/* [
    (a ${pair(first)})
    (b ${pair(!first)})
    (box (visit ${wrap('a')} ${wrap('b')} (lambda [p q] (new Box ${reversed ? 'q p' : 'p q'}))))]
    (do ${mutable ? `(set a left ${ref('read')}) (set b left ${ref('read')})` : '()'} ${use})))`
        const fromA = (side === 'first') !== reversed
        const unresolved = mutable && field === 'left'
        const expected = unresolved || (field === 'left') === (fromA ? first : !first)
        const path = unresolved ? ['root'] : expected ? ['root', 'read'] : null
        yield {text, expected, unresolved, path, calls: Number(expected), result: expected ? 7 : 3}
      }
    }
  }
}

// The two cases can contain different instances of the same record type.
function* nestedResults() {
  for (const native of [false, true]) for (const mutable of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    for (const source of ['local', 'read']) for (const saved of ['read', 'local']) {
      for (const shared of [false, true]) for (const use of ['second', 'first', 'fallback']) {
        const useField = use === 'fallback' ? '(apply (get box fallback))'
          : `(match (get box ${use}) ((Some pair) (apply (get pair run))) ((Skip) 0))`
        const second = shared ? 'first' : '(variant Action Some (new Hook saved))'
        const update = mutable ? `(set alias second (variant Action Some (new Hook ${ref('read')})))` : '()'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(struct Hook [(run ${type})])
(enum Action (Some Hook) (Skip))
(struct Box [(first Action) (${mutable ? 'mut ' : ''}second Action) (fallback ${type})])
(fn (visit A B) [(item A) (k (-> A B))] B (k item))
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    (saved ${ref(saved)})
    (box (visit ${ref(source)} (lambda [f]
      (let first (variant Action Some (new Hook f))
        (new Box first (if flag ${second} (variant Action Skip)) saved)))))
    (alias box)]
    (do ${update} ${useField})))`
        const unresolved = mutable && use === 'second'
        const target = use === 'first' || (shared && use === 'second') ? source : saved
        const expected = unresolved || target === 'read'
        const path = unresolved ? ['root'] : expected ? ['root', 'read'] : null
        const runs = [0, 1].map(input => {
          const skip = !input && !mutable && use === 'second'
          return {input, calls: Number(!skip && expected), result: skip ? 0 : expected ? 7 : 3}
        })
        yield {text, expected, unresolved, path, runs, input: 1}
      }
    }
  }
  // Each layer doubles the path count without doubling the number of records.
  const layers = Array.from({length: 26}, (_, i) => i + 1)
  const types = layers.map(i => `(struct Layer${i} [(left Layer${i-1}) (right Layer${i-1})])`)
  const bindings = layers.map(i => `      (x${i} (new Layer${i} x${i-1} x${i-1}))`)
  const leaf = layers.reduce(value => `(get ${value} left)`, 'box')
  for (const target of ['read', 'local']) {
    const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(struct Layer0 [(run (-> i32/T))])
${types.join('\n')}
(fn (visit A B) [(x A) (k (-> A B))] B (k x))
(fn root [] i32/T :effects []
  (let box (visit ${target} (lambda [f]
    (let/* [
      (x0 (new Layer0 f))
${bindings.join('\n')}]
      x${layers.length})))
    (apply (get ${leaf} run))))`
    const expected = target === 'read'
    yield {text, expected, path: expected ? ['root', 'read'] : null, calls: Number(expected), result: expected ? 7 : 3}
  }
}

// A write through an alias invalidates the initializer of the mutable field only.
function* recordUpdates() {
  for (const native of [false, true]) for (const fixed of ['local', 'read']) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    for (const initial of ['local', 'read']) for (const replacement of ['read', 'local']) {
      for (const use of ['current', 'fixed']) {
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(struct Pair [(mut current ${type}) (fixed ${type})])
(fn (visit A B) [(x A) (k (-> A B))] B (k x))
(fn root [] i32/T :effects []
  (let/* [
    (pair (visit ${ref(fixed)} (lambda [f] (new Pair ${ref(initial)} f))))
    (alias pair)]
    (do (set alias current ${ref(replacement)}) (apply (get pair ${use})))))`
        const unresolved = use === 'current'
        const host = (unresolved ? replacement : fixed) === 'read'
        const path = unresolved ? ['root'] : host ? ['root', 'read'] : null
        yield {text, expected: unresolved || host, unresolved, path, calls: Number(host), result: host ? 7 : 3}
      }
    }
  }
}

// Field identity survives a generic call, reversed initializer order and local aliases.
function* recordResults() {
  for (const native of [false, true]) for (const generic of [false, true]) {
    const type = native ? '(FnRef i32/T)' : '(-> i32/T)'
    const ref = name => native ? `(ref/func ${name})` : name
    const decl = generic ? '(struct (Pair A) [(left A) (right A)])'
      : `(struct Pair [(left ${type}) (right ${type})])`
    for (const source of ['read', 'local']) for (const capture of ['local', 'read']) {
      for (const reversed of [false, true]) for (const swap of [false, true]) {
        const [left, right] = swap ? ['saved', 'f'] : ['f', 'saved']
        const fields = reversed ? `{right ${right} left ${left}}` : `${left} ${right}`
        const lambda = `(lambda [(f ${type})] (new Pair ${fields}))`
        for (const alias of [false, true]) for (const use of ['left', 'right']) {
          const make = alias ? `(let build ${lambda} (visit ${ref(source)} build))`
            : `(visit ${ref(source)} ${lambda})`
          const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
${decl}
(fn (visit A B) [(item A) (k (-> A B))] B (k item))
(fn root [] i32/T :effects []
  (let/* [
    (saved ${ref(capture)})
    (pair ${make})]
    (apply (get pair ${use}))))`
          const expected = ((use === 'left') !== swap ? source : capture) === 'read'
          yield {text, expected, path: expected ? ['root', 'read'] : null,
            calls: Number(expected), result: expected ? 7 : 3}
        }
      }
    }
  }
}

// Reordering the callbacks must also reorder the effects of the two payload positions.
function* caseResults() {
  for (const generic of [false, true]) for (const source of ['read', 'local']) {
    for (const capture of ['local', 'read']) for (const swap of [false, true]) {
      for (const use of ['x', 'y', null]) {
        const decl = generic ? '(enum (Choice A) (Both A A) (Skip))'
          : '(enum Choice (Both (-> i32/T) (-> i32/T)) (Skip))'
        const pair = swap ? 'saved f' : 'f saved'
        const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
${decl}
(fn (visit A B) [(item A) (k (-> A B))] B (k item))
(fn root [(flag bool/T)] i32/T :effects []
  (let saved ${capture}
    (match (visit ${source} (lambda [f]
      (if flag (variant Choice Both ${pair}) (variant _ Skip))))
      ((Both x y) ${use ? `(${use})` : '0'})
      ((Skip) 1))))`
        const target = (use === 'x') !== swap ? source : capture
        const expected = !!use && target === 'read'
        const runs = [{input: 0, calls: 0, result: 1},
          {input: 1, calls: Number(expected), result: expected ? 7 : use ? 3 : 0}]
        yield {text, runs, path: expected ? ['root', 'read'] : null, expected, input: 1}
      }
    }
  }
}

// The two helpers run on opposite tags and return the lambda's entire result.
function* chainedResults() {
  for (const recover of [true, false]) {
    const helper = recover ? 'result/or-else' : 'result/and-then'
    const tag = recover ? 'Err' : 'Ok'
    const other = recover ? 'Ok' : 'Err'
    const type = recover ? '(result/T i32/T (-> i32/T))' : '(result/T (-> i32/T) i32/T)'
    const wrap = value => `(variant ${type} ${tag} ${value})`
    const done = `(variant ${type} ${other} 5)`
    for (const source of ['local', 'read']) for (const capture of ['local', 'read']) {
      for (const result of ['f', 'h', 'done', 'choice']) for (const saved of [false, true]) {
        for (const eager of [false, true]) for (const use of [true, false]) {
          const output = result === 'done' ? done : result === 'choice'
            ? `(if (= n 0) ${wrap('f')} ${done})` : wrap(result)
          const body = eager ? `(do (f) ${output})` : output
          const value = `(if (= n 2) (variant ${type} ${other} 1) ${wrap('g')})`
          const lambda = `(lambda [(f (-> i32/T))] ${body})`
          const call = `(${helper} ${value} ${saved ? 'alias' : lambda})`
          const make = saved ? `(let/* [
    (saved ${lambda})
    (alias saved)]
    ${call})` : call
          const replay = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn make [(n i32/T) (g (-> i32/T)) (h (-> i32/T))] ${type}
  ${make})
(fn root [(n i32/T)] i32/T
  (match (make n ${source} ${capture}) ((${other} x) x) ((${tag} h) ${use ? '(h)' : '0'})))`
          const text = replay.replace('root [(n i32/T)] i32/T', 'root [(n i32/T)] i32/T :effects []')
          const setup = eager && source === 'read'
          const runs = [0, 1].map(input => {
            const finished = result === 'done' || (result === 'choice' && input === 1)
            const invoke = !finished && use && (result === 'h' ? capture : source) === 'read'
            return {input, calls: Number(setup) + Number(invoke), result: finished ? 5 : invoke ? 7 : use ? 3 : 0}
          })
          runs.push({input: 2, calls: 0, result: 1})
          const hit = runs.find(run => run.result === 7)
          const path = hit ? ['root', 'read'] : setup ? ['root', 'make', helper, 'read'] : null
          const returned = result === 'done' ? 0 : result === 'h' ? 2 : 1
          const row = slot => slot ? ` :effects [(row ${slot})]` : ''
          const g = row(eager || returned === 1 ? 1 : 0)
          const h = row(returned === 2 ? 2 : 0)
          const outputType = type.replace('(-> i32/T)', `(-> i32/T${row(returned) || ' :effects []'})`)
          const effects = eager ? row(1) : ' :effects []'
          const queries = [['4 5', `(-> i32/T (-> i32/T${g}) (-> i32/T${h}) ${outputType}${effects})`]]
          yield {text, replay, runs, path, queries, expected: !!path}
        }
      }
    }
  }
}

// The mapper may invoke the original callback before returning a different target.
function* mappedResults() {
  for (const source of ['local', 'read']) for (const replacement of ['f', 'local', 'read']) {
    for (const eager of [false, true]) for (const use of [true, false]) for (const alias of [false, true]) {
      const body = eager ? `(do (f) ${replacement})` : replacement
      const text = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn convert [(f (-> i32/T))] (-> i32/T) ${body})
(fn make [(flag bool/T) (g (-> i32/T))] (result/T i32/T (-> i32/T))
  (let/* [
    ${alias ? '(mapper convert)' : ''}
    (n (try/result (if flag (variant (result/T i32/T (-> i32/T)) Ok 1) (variant _ Err g))
      :map-error ${alias ? 'mapper' : 'convert'}))]
    (variant _ Ok n)))
(fn root [(flag bool/T)] i32/T :effects []
  (match (make flag ${source}) ((Ok n) n) ((Err h) ${use ? '(h)' : '0'})))`
      const construction = eager && source === 'read'
      const invocation = use && (replacement === 'f' ? source : replacement) === 'read'
      const path = invocation ? ['root', 'read'] : construction ? ['root', 'make', 'convert', 'read'] : null
      const runs = [{input: 0, calls: Number(construction) + Number(invocation), result: invocation ? 7 : use ? 3 : 0},
        {input: 1, calls: 0, result: 1}]
      yield {text, runs, path, expected: !!path}
    }
  }
}

// Track each result arm separately, including when a helper forwards an argument.
function* splitResults() {
  yield* splitCases(false)
}

function* splitPropagation() {
  yield* splitCases(true)
}

// The success callback can run inside the factory, escape to the caller or do both.
function* intermediateResults() {
  const type = '(result/T (-> i32/T) (-> i32/T))'
  const arrow = name => `(-> i32/T :effects [${name === 'read' ? 'read' : ''}])`
  for (const ok of targets) for (const err of targets) {
    for (const mode of ['discard', 'invoke', 'forward', 'both', 'Ok', 'Err']) {
      const eager = mode === 'invoke' || mode === 'both'
      const forward = mode === 'forward' || mode === 'both'
      const inline = mode === 'Ok' || mode === 'Err'
      for (const wrapOk of [false, true]) for (const wrapErr of [false, true]) {
        const yes = wrapOk ? `(lambda [] (${ok}))` : ok
        const no = wrapErr ? `(lambda [] (${err}))` : err
        const output = `(variant _ Ok ${forward ? 'f' : 'local'})`
        const operand = `(try/result (if flag (variant ${type} Ok ${yes}) (variant _ Err ${no})))`
        const body = inline ? `(variant _ ${mode} ${operand})`
          : `(let f ${operand} ${eager ? `(do (f) ${output})` : output})`
        const setup = eager && ok === 'read'
        const success = forward || mode === 'Ok' ? ok : 'local'
        const failure = mode === 'Err' && ok === 'read' ? 'read' : err
        const row = `(result/T ${arrow(success)} ${arrow(failure)})`
        const signature = `(-> bool/T ${row} :effects [${setup ? 'read' : ''}])`
        for (const use of ['discard', 'Ok', 'Err', 'both']) {
          const called = tag => tag === use || use === 'both'
          const text = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn make [(flag bool/T)] ${type}
  ${body})
(fn root [(flag bool/T)] i32/T :effects []
  (match (make flag) ((Ok h) ${called('Ok') ? '(h)' : '0'}) ((Err h) ${called('Err') ? '(h)' : '0'})))`
          const runs = [err, inline ? ok : success].map((target, input) => {
            const used = called(input && mode !== 'Err' ? 'Ok' : 'Err')
            const calls = Number(input && setup) + Number(used && target === 'read')
            return {input, calls, result: used ? (target === 'read' ? 7 : 3) : 0}
          })
          const hit = runs.find(run => run.calls)
          const direct = (called('Err') && failure === 'read') || (called('Ok') && success === 'read')
          const path = direct ? ['root', 'read'] : setup ? ['root', 'make', 'read'] : null
          yield {text, runs, expected: !!hit, input: hit?.input, path,
            queries: [['4 5', signature]], replay: text.replace(' :effects []', '')}
        }
      }
    }
  }
}

function* optionalSplit() {
  yield* splitCases(false, 2)
  yield* splitCases(false, 1)
}

// The factory and its caller can independently invoke a payload of the same saved pair.
function* savedSplit() {
  for (const depth of [0, 2]) for (const kind of ['->', 'FnRef']) {
    const wrap = (head, value) => wrapResult(head, depth, value)
    const type = wrap('option/T', `(result/T (${kind} i32/T) (-> i32/T))`)
    const relay = kind === 'FnRef' ? 'x' : '(lambda [] (x))'
    const typed = (layers, value) => wrapResult('variant _ Some', layers, value).replace('variant _', 'variant ' + type)
    const first = typed(depth, `(variant _ Ok ${relay})`)
    const bad = wrap('variant _ Some', '(variant _ Err (lambda [] (y)))')
    const slots = `(${kind} i32/T :effects [(row 1)]) (-> i32/T :effects [(row 2)])`
    const output = wrap('option/T', `(result/T ${slots})`)
    for (const ok of targets) for (const err of targets) for (const early of [true, false]) {
      let init = `(if (= n 1) ${first} ${bad})`
      for (let i = 0; i < depth; i++) {
        const none = typed(i, '(variant _ None)')
        init = `(if (= n ${i + 2}) ${none} ${init})`
      }
      const arg = kind === 'FnRef' ? `(ref/func ${ok})` : ok
      const matches = (source, use) => {
        const arms = ['Ok', 'Err'].map(tag => {
          const call = tag === 'Ok' && kind === 'FnRef' ? '(apply f)' : '(f)'
          return `(${wrap('Some', '(' + tag + ' f)')} ${use === tag || use === 'both' ? call : '0'})`
        })
        if (depth) arms.push('(_ 0)')
        return `(match ${source} ${arms.join(' ')})`
      }
      for (const before of ['Ok', 'Err', 'none']) for (const after of ['discard', 'Ok', 'Err', 'both']) {
        const finish = early ? '(do (if (= n 1) (return saved) ()) (tick) saved)' : '(if (= n 1) saved alias)'
        const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [(n i32/T) (x (${kind} i32/T)) (y (-> i32/T))] ${type}
  (let/* [(saved (do (tick) ${init})) (alias saved) (saved alias)]
    (do ${matches('alias', before)} ${finish})))
(fn root [(n i32/T)] i32/T :effects [tick]
  ${matches(`(make n ${arg} ${err})`, after)})`
        const eager = before === 'none' ? '' : ` (row ${before === 'Ok' ? 1 : 2})`
        const signature = `(-> i32/T ${slots} ${output} :effects [tick${eager}])`
        const runs = [err, ok].map((target, input) => {
          const tag = input ? 'Ok' : 'Err'
          const used = tag === after || after === 'both'
          const calls = target === 'read' ? Number(before === tag) + Number(used) : 0
          return {input, calls, ticks: early && !input ? 2 : 1, result: used ? (target === 'read' ? 7 : 3) : 0}
        })
        for (let i = 0; i < depth; i++) runs.push({input: i + 2, calls: 0, ticks: early ? 2 : 1, result: 0})
        const witness = runs.find(run => run.calls)
        // Prefer the shorter diagnostic path if the caller also invokes a forbidden target.
        const direct = runs.some(run => run.calls && run.result === 7)
        yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: direct ? '' : 'make -> ',
          queries: [['5 5', signature]], replay: text.replace(' :effects [tick]', '')}
      }
    }
  }
}

// Each try/option removes one outer layer and skips the remaining setup on absence.
function* forwardedOptions() {
  for (const kind of ['->', 'FnRef']) for (const ok of targets) for (const err of targets) {
    const sig = `[(n i32/T) (x (${kind} i32/T)) (y (-> i32/T))]`
    const pair = `(result/T (${kind} i32/T) (-> i32/T))`
    const slots = `(${kind} i32/T :effects [(row 1)]) (-> i32/T :effects [(row 2)])`
    const output = `(option/T (result/T ${slots}))`
    const argument = kind === 'FnRef' ? `(ref/func ${ok})` : ok
    const good = kind === 'FnRef' ? 'x' : '(lambda [] (x))'
    const choice = `(if (= n 1) (variant _ Ok ${good}) (variant _ Err (lambda [] (y))))`
    for (const [depth, unwrap] of [[1, 1], [2, 1], [2, 2]]) for (const absent of [true, false]) {
      let body = wrapResult('variant _ Some', depth, choice)
      if (absent) for (let i = 0; i < depth; i++) {
        const none = wrapResult('variant _ Some', i, '(variant _ None)')
        body = `(if (= n ${i + 2}) ${none} ${body})`
      }
      for (const saved of [false, true]) {
        const value = wrapResult('try/option', unwrap, saved ? 'alias' : '(raw n x y)')
        const wrap = result => depth === unwrap ? `(variant _ Some ${result})` : result
        const relay = saved
          ? `(let/* [(via raw) (a (via n x y)) (alias a) (b ${value}) (last b)] (do (tick) ${wrap('last')}))`
          : wrap(value)
        for (const use of ['Ok', 'Err', 'both', 'discard', 'None']) {
          const used = tag => tag === use || (use === 'both' && tag !== 'None')
          const yes = kind === 'FnRef' ? '(apply f)' : '(f)'
          const arms = use === 'None' && saved ? '((None) (read)) (_ 0)'
            : `((Some (Ok f)) ${used('Ok') ? yes : '0'}) ((Some (Err f)) ${used('Err') ? '(f)' : '0'}) ((None) ${used('None') ? '(read)' : '0'})`
          const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn raw ${sig} ${wrapResult('option/T', depth, pair)}
  (do (tick) ${body}))
(fn make ${sig} (option/T ${pair})
  ${relay})
(fn root [(n i32/T)] i32/T :effects [tick]
  (match (make n ${argument} ${err}) ${arms}))`
          const runs = [err, ok].map((target, input) => {
            const called = used(input ? 'Ok' : 'Err')
            const calls = Number(called && target === 'read')
            return {input, calls, ticks: 1 + Number(saved), result: called ? (calls ? 7 : 3) : 0}
          })
          if (absent) for (let i = 0; i < depth; i++) {
            const calls = Number(used('None'))
            runs.push({input: 2 + i, calls, ticks: 1 + Number(saved && i >= unwrap), result: calls * 7})
          }
          const witness = runs.find(run => run.calls)
          const type = `(-> i32/T ${slots} ${output} :effects [tick])`
          yield {text, runs, expected: !!witness, input: witness?.input, bound: ['tick'], via: '',
            queries: [['7 5', type]], replay: text.replace(' :effects [tick]', '')}
        }
      }
    }
  }
}

function* nativeSplit() {
  for (const [success, failure] of [['FnRef', 'FnRef'], ['FnRef', '->'], ['->', 'FnRef']]) {
    yield* splitCases(false, 0, success, failure)
    yield* splitCases(false, 2, success, failure)
    yield* splitCases(true, 0, success, failure)
  }
}

function* splitCases(propagate, depth = 0, okKind = '->', errKind = '->') {
  const native = okKind === 'FnRef' || errKind === 'FnRef'
  const reference = (kind, target) => kind === 'FnRef' ? `(ref/func ${target})` : target
  const payload = (kind, value) => kind === 'FnRef' ? value : `(lambda [] (${value}))`
  const wrap = (head, value) => wrapResult(head, depth, value)
  const some = value => wrap('variant _ Some', value)
  const pattern = tag => wrap('Some', `(${tag} f)`)
  const param = depth ? '(n i32/T)' : '(flag bool/T)'
  for (const ok of targets) for (const err of targets) {
    for (const forward of [false, true]) for (const setup of [false, true]) {
      for (const use of ['Ok', 'Err', 'both', 'discard']) {
        const params = forward ? ` (x (${okKind} i32/T)) (y (${errKind} i32/T))` : ''
        const good = reference(okKind, ok), bad = reference(errKind, err)
        const args = forward ? ` ${good} ${bad}` : ''
        const reason = payload(errKind, forward ? 'y' : bad)
        const success = some(`(variant _ Ok ${payload(okKind, forward ? 'x' : good)})`)
        const failure = some(`(variant _ Err ${reason})`)
        const eager = expr => setup ? `(do (tick) ${expr})` : expr
        const early = tag => eager(`(return ${tag})`)
        const operand = `(if flag (variant (result/T i32/T (${errKind} i32/T)) Ok 1) ${failure})`
        const option = '(if flag (variant (option/T i32/T) Some 1) (variant _ None))'
        const choices = propagate ? [
          [`(do (try/result ${eager(operand)}) ${success})`, null],
          [`(let _ (try/result ${operand} :map-error (lambda [f] f)) ${eager(success)})`, 1],
          [`(do (try/option ${option} :error ${eager(reason)}) ${success})`, 0]
        ] : [
          [eager(`(if flag ${success} ${failure})`), null],
          [`(do (if flag () ${early(failure)}) ${success})`, 0]
        ]
        // The closure-only models also cover binding exits, match exits and bare function names.
        if (!native && !propagate) choices.push(
          [`(let _ (if flag ${early(success)} ()) ${failure})`, 1],
          [`(do (match flag (true ()) (false ${early(failure)})) ${success})`, 0],
          [eager(`(if flag ${some(`(variant _ Ok ${forward ? 'x' : ok})`)} ${some(`(variant _ Err ${forward ? 'y' : err})`)})`), null]
        )
        const called = tag => tag === use || use === 'both'
        const action = tag => {
          const kind = tag === 'Ok' ? okKind : errKind
          return !called(tag) ? '0' : kind === 'FnRef' ? '(apply f)' : '(f)'
        }
        for (const [choice, branch] of choices) {
          let body = depth ? `(let flag (= n 1) ${choice})` : choice
          for (let i = 0; i < depth; i++) {
            const absent = wrapResult('variant _ Some', i, '(variant _ None)')
            body = `(if (= n ${i + 2}) ${eager(absent)} ${body})`
          }
          const arms = ['Ok', 'Err'].map(tag => `(${pattern(tag)} ${action(tag)})`)
          if (depth) arms.push('(_ 0)')
          const text = `(import std/result)${propagate || depth ? ' (import std/option)' : ''}
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [${param}${params}] ${wrap('option/T', `(result/T (${okKind} i32/T) (${errKind} i32/T))`)}
  ${body})
(fn root [${param}] i32/T :effects [tick]
  (match (make ${depth ? 'n' : 'flag'}${args}) ${arms.join(' ')}))`
          const runs = [err, ok].map((target, input) => {
            const used = called(input ? 'Ok' : 'Err')
            const calls = Number(used && target === 'read')
            return {input, calls, ticks: Number(setup && (branch === null || input === branch)), result: used ? (calls ? 7 : 3) : 0}
          })
          const row = (kind, target, slot) => `(${kind} i32/T :effects [${forward ? `(row ${slot})` : target === 'read' ? 'read' : ''}])`
          const results = `${row(okKind, ok, 1)} ${row(errKind, err, 2)}`
          const result = wrap('option/T', `(result/T ${results})`)
          const type = `(-> ${depth ? 'i32/T' : 'bool/T'}${forward ? ' ' + results : ''} ${result} :effects [${setup ? 'tick' : ''}])`
          for (let i = 0; i < depth; i++) runs.push({input: i + 2, calls: 0, ticks: Number(setup), result: 0})
          const witness = runs.find(run => run.calls)
          yield {text, runs, expected: !!witness, input: witness?.input,
            queries: [['5 5', type]], replay: text.replace(' :effects [tick]', '')}
        }
      }
    }
  }
}

// A failure inside the operand bypasses its remaining setup and the outer mapper.
function* nestedPropagation() {
  const data = '(result/T i32/T (-> i32/T))'
  const pair = '(result/T (-> i32/T) (-> i32/T))'
  const arrow = reads => `(-> i32/T :effects [${reads ? 'read' : ''}])`
  for (const first of targets) for (const second of targets) for (const ok of targets) {
    for (const option of [false, true]) for (const callback of [false, true]) for (const mapped of [false, true]) {
      const inner = option
        ? `(try/option (if (= n 0) (variant _ None) (variant (option/T i32/T) Some 1)) :error (lambda [] (${first})))`
        : `(try/result (if (= n 0) (variant _ Err (lambda [] (${first}))) (variant ${data} Ok 1)))`
      const success = `(lambda [] (${ok}))`
      const outer = `(if (= n 1) (variant _ Err (lambda [] (${second}))) (variant ${callback ? pair : data} Ok ${callback ? success : '1'}))`
      const mapper = mapped ? ' :map-error (lambda [_] local)' : ''
      const failure = mapped ? 'local' : second
      const row = `(result/T ${arrow(ok === 'read')} ${arrow(first === 'read' || failure === 'read')})`
      for (const use of ['Ok', 'Err', 'both', 'discard']) {
        const called = tag => tag === use || use === 'both'
        const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [(n i32/T)] ${pair}
  (let f (try/result (do ${inner} (tick) ${outer})${mapper})
    (variant _ Ok ${callback ? 'f' : success})))
(fn root [(n i32/T)] i32/T :effects [tick]
  (match (make n) ((Ok f) ${called('Ok') ? '(f)' : '0'}) ((Err f) ${called('Err') ? '(f)' : '0'})))`
        const runs = [first, failure, ok].map((target, input) => {
          const used = called(input === 2 ? 'Ok' : 'Err')
          const calls = Number(used && target === 'read')
          return {input, calls, ticks: Number(input !== 0), result: used ? (calls ? 7 : 3) : 0}
        })
        const hit = runs.find(run => run.calls)
        yield {text, runs, expected: !!hit, input: hit?.input, replay: text.replace(' :effects [tick]', ''),
          queries: [['5 5', `(-> i32/T ${row} :effects [tick])`]]}
      }
    }
  }
}

// A propagated data error selects a caller arm even when only success carries a callback.
function* dataFailures(partial = false) {
  const task = '(-> i32/T :effects [(row 1)])'
  for (const form of ['result', 'mapped', 'option']) {
    const option = form === 'option'
    const type = option ? '(option/T i32/T)' : '(result/T i32/T i32/T)'
    const propagate = option ? '(try/option v :error 5)' : form === 'mapped'
      ? '(try/result v :map-error (lambda [n] (+ n 1)))' : '(try/result v)'
    const ok = option ? '(variant _ Some 1)' : '(variant _ Ok 1)'
    const err = option ? '(variant _ None)' : '(variant _ Err 4)'
    const choices = partial ? [['v', [0, 1]]] : [[err, [0]], [ok, [1]], [`(if flag ${ok} ${err})`, [0, 1]]]
    for (const [arg, inputs] of choices) for (const use of ['arm', 'guard', 'discard', 'success', 'callback']) {
      const callback = use === 'discard' || use === 'callback' ? 'read' : 'local'
      const call = `(make ${arg} ${callback})`
      const source = partial ? `(match (if flag (variant Input Other (get (new Box ${ok}) value)) (variant _ Missing ${err}))
    ((:or (Missing v) (Other v)) ${call}))` : call
      const success = use === 'discard' ? '0' : use === 'success' ? '(read)' : '(h)'
      const failure = use === 'arm' ? '((Err _) (read))' : use === 'guard' ? '((Err _) :when (= (read) 7) 7) (_ 0)' : '((Err e) e)'
      const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn make [(v ${type}) (f (-> i32/T))] (result/T (-> i32/T) i32/T)
  (do ${propagate} (variant _ Ok f)))${partial ? `
(enum Input (Missing ${type}) (Other ${type}))
(struct Box [(mut value ${type})])` : ''}
(fn root [(flag bool/T)] i32/T :effects []
  (match ${source} ((Ok h) ${success}) ${failure}))`
      const runs = inputs.map(input => {
        const hit = input ? use === 'success' || use === 'callback' : use === 'arm' || use === 'guard'
        if (hit) return {input, calls: 1, result: 7}
        if (input) return {input, calls: 0, result: use === 'discard' ? 0 : 3}
        return {input, calls: 0, result: form === 'result' ? 4 : 5}
      })
      const expected = runs.some(run => run.calls)
      const queries = [['4 5', `(-> ${type} ${task} (result/T ${task} i32/T) :effects [])`]]
      yield {text, replay: text.replace(' :effects []', ''), queries, runs, expected, input: runs.find(run => run.calls)?.input,
        path: expected ? ['root', 'read'] : null, reports: {make: '(effects)'}}
    }
  }
}

// A mutable field can supply a success even when the only known alternative is a failure.
function* partialFailures() {
  yield* dataFailures(true)
}

// Each missing option supplies an error payload that can select a nested caller pattern.
function* dataFallbacks() {
  const first = '(try/option (if (= n 0) (variant (option/T i32/T) None) (variant _ Some 1)) :error (new Issue (variant _ Some a)))'
  for (const later of [
    '(try/option (if (= n 1) (variant (option/T i32/T) None) (variant _ Some 1)) :error (new Issue (variant _ Some b)))',
    '(try/result (if (= n 1) (variant (result/T i32/T Status) Err b) (variant _ Ok 1)) :map-error (lambda [e] (new Issue (variant _ Some e))))',
  ]) yield* fallbackCases(first + '\n    ' + later)
}

// An inner failure propagates directly and an inner success supplies the outer failure.
function* nestedDataFallbacks() {
  const a = '(new Issue (variant _ Some a))'
  const b = '(new Issue (variant _ Some b))'
  for (const inner of [
    `(try/result (if (= n 0) (variant (result/T Issue Issue) Err ${a}) (variant _ Ok ${b})))`,
    `(try/result (if (= n 0) (variant (result/T Issue Status) Err a) (variant _ Ok ${b})) :map-error (lambda [s] (new Issue (variant _ Some s))))`,
    `(try/option (if (= n 0) (variant (option/T Issue) None) (variant _ Some ${b})) :error ${a})`,
  ]) yield* fallbackCases(`(try/option (if (= n 2) (variant (option/T i32/T) Some 1) (variant _ None)) :error ${inner})`)
}

function* fallbackCases(steps) {
  for (const native of [false, true]) {
    const callback = native ? 'FnRef' : '->'
    const ref = target => native ? `(ref/func ${target})` : target
    const marked = `(${callback} i32/T :effects [(row 3)])`
    for (const a of ['Closed', 'Open']) for (const b of ['Closed', 'Open']) for (const guard of [false, true]) {
      const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(enum Status (Closed) (Open))
(struct Issue [(cause (option/T Status))])
(fn local [] i32/T 3)
(fn make [(n i32/T) (a Status) (b Status) (f (${callback} i32/T))] (result/T (${callback} i32/T) Issue)
  (do ${steps} (variant _ Ok f)))
(fn root [(n i32/T)] i32/T :effects []
  (let/* [
    (a (variant Status ${a}))
    (b (variant Status ${b}))
    (_ (make n b a ${ref('read')}))
    (value (make n a b ${ref('local')}))]
    (match value ((Ok h) (apply h)) ((Err {cause (Some (Open))}) ${guard ? ':when (= (read) 7) 7' : '(read)'}) (_ 0))))`
      const runs = [a, b, null].map((status, input) => {
        const calls = Number(status === 'Open')
        return {input, calls, result: status === null ? 3 : calls ? 7 : 0}
      })
      const hit = runs.find(run => run.calls)
      const queries = [['6 5', `(-> i32/T Status Status ${marked} (result/T ${marked} Issue) :effects [])`]]
      yield {text, runs, expected: !!hit, input: hit?.input, path: hit ? ['root', 'read'] : null,
        replay: text.replace(' :effects []', ''), queries, reports: {make: '(effects)'}}
    }
  }
}

// Each early failure can independently produce the callback invoked by the caller.
// An intermediate success carrying read never escapes through the final Ok.
function* failureResults() {
  for (const first of ['local', 'read']) for (const second of ['local', 'read']) {
    for (const last of ['Ok', 'Err']) for (const use of ['Ok', 'Err', 'discard']) {
      const invoke = tag => tag === use ? '(h)' : '0'
      const text = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn make [(n i32/T) (f (-> i32/T)) (g (-> i32/T))] (result/T (-> i32/T) (-> i32/T))
  (let/* [
    (alias f)
    (_ (try/result (if (= n 0) (variant _ Err alias) (variant (result/T (-> i32/T) (-> i32/T)) Ok read))))
    (_ (try/result (if (= n 1) (variant _ Err g) (variant (result/T i32/T (-> i32/T)) Ok 1))))]
    (variant _ ${last} local)))
(fn root [(n i32/T)] i32/T :effects []
  (match (make n ${first} ${second}) ((Ok h) ${invoke('Ok')}) ((Err h) ${invoke('Err')})))`
      const runs = [first, second, 'local'].map((target, input) => {
        const used = use === (input === 2 ? last : 'Err')
        const calls = Number(used && target === 'read')
        return {input, calls, result: calls ? 7 : used ? 3 : 0}
      })
      const hit = runs.find(run => run.calls)
      yield {text, runs, expected: !!hit, input: hit?.input ?? 0, path: hit ? ['root', 'read'] : null}
    }
  }
}

// An early error can carry a callable in one specialization and only data in another.
function* genericResults() {
  const callback = '(-> i32/T)'
  const marked = '(-> i32/T :effects [(row 2)])'
  for (const wrapped of [false, true]) for (const reverse of [false, true]) {
    const error = t => wrapped ? `(Error ${t})` : t
    const signature = (t, scalar) => `(-> bool/T ${t} ${marked} (result/T ${scalar ? marked : callback} ${error(t)}) :effects [${scalar ? '' : '(row 2)'}])`
    const failure = wrapped ? '(variant _ Status v)' : 'v'
    const pattern = wrapped ? '(Status e)' : 'e'
    const inputs = [['i32/T', '5'], ['bool/T', 'true']]
    if (!wrapped) inputs.push(['(Error i32/T)', '(variant Error Status 5)'])
    for (const [type, value] of inputs) {
      for (const target of ['local', 'read']) for (const mode of ['error', 'run', 'discard']) {
        const a = `(a (make flag ${value} ${target}))`
        const b = '(b (make flag read local))'
        const use = mode === 'error' ? `(match b ((Ok h) (h)) ((Err ${pattern}) (e)))`
          : mode === 'run' ? '(match a ((Ok h) (h)) ((Err _) 0))' : '0'
        const replay = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn (make A) [(flag bool/T) (v A) (f ${callback})] (result/T ${callback} ${error('A')})
  (let _ (try/result (if flag (variant (result/T i32/T ${error('A')}) Ok 0) (variant _ Err ${failure})))
    (variant _ Ok (lambda [] (f)))))
(fn root [(flag bool/T)] i32/T
  (let/* [
    ${reverse ? b : a}
    ${reverse ? a : b}]
    ${use}))
(enum (Error A) (Status A))`
        const text = replay.replace('root [(flag bool/T)] i32/T', 'root [(flag bool/T)] i32/T :effects []')
        const queries = [['4 6', signature('A', false)], [reverse ? '10 9' : '9 9', signature(type, true)],
          [reverse ? '9 9' : '10 9', signature(callback, false)]]
        const failureCall = mode === 'error'
        const host = mode === 'run' && target === 'read'
        const path = failureCall || host ? ['root', 'read'] : null
        const runs = [{input: 0, calls: Number(failureCall), result: failureCall ? 7 : 0},
          {input: 1, calls: Number(host), result: mode === 'discard' ? 0 : host ? 7 : 3}]
        // Checking the discarded scalar result after the callable error needs a fresh specialization.
        const cacheProbe = !wrapped && reverse && type === 'i32/T' && target === 'read' && mode === 'discard'
        yield {text, replay, queries, runs, path, expected: failureCall || host, input: Number(host), cacheProbe}
      }
    }
  }
}

// Both error types are specialized enums. Mapping an error must preserve the successful callback.
function* enumResults() {
  const code = '(+ (tick) (match e ((Missing) 0) ((Status n) n)))'
  const forms = [
    [false, '(enum Failure (Failed i32/T))', '(match e ((Missing) 0) ((Status n) n))', `(variant _ Failed ${code})`],
    [true, '(enum Failure (Failed i32/T))', '(match e ((Failed n) n))', `(variant _ Failed ${code})`],
    [true, '(struct Failure [(code i32/T)])', '(get e code)', `(new Failure ${code})`],
    [true, '(struct Failure [(cause (Error i32/T))])', '(match (get e cause) ((Missing) 0) ((Status n) n))',
      `(new Failure (variant _ Status ${code}))`],
  ]
  for (const kind of ['->', 'FnRef']) for (const [mapped, declaration, failure, convert] of forms) {
    const type = `(${kind} i32/T)`
    const marked = `(${kind} i32/T :effects [(row 1)])`
    const arg = name => kind === '->' ? name : `(ref/func ${name})`
    const ok = kind === '->' ? '(lambda [] (f))' : 'f'
    const error = mapped ? 'Failure' : '(Error i32/T)'
    for (const missing of [false, true]) for (const setup of [false, true]) for (const early of [false, true]) {
      const err = missing ? '(variant _ Missing)' : `(variant _ Status ${setup ? '(tick)' : '5'})`
      const no = `(variant _ Err ${err})`
      const effects = setup && !missing ? 'tick' : ''
      const signature = (e, imports) => `(-> bool/T ${marked} (result/T ${marked} ${e}) :effects [${imports}])`
      const queries = [['7 5', signature('(Error i32/T)', effects)], ['9 5', signature(error, mapped ? 'tick' : effects)]]
      for (const target of ['local', 'read']) for (const invoke of [false, true]) {
        const use = invoke ? `(match value ((Ok h) (apply h)) ((Err e) ${failure}))` : '0'
        const text = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(enum (Error A) (Missing) (Status A))
${declaration}
(fn local [] i32/T 3)
(fn make [(flag bool/T) (f ${type})] (result/T ${type} (Error i32/T))
  (if flag (variant _ Ok ${ok}) ${early ? `(return ${no})` : no}))
(fn relay [(flag bool/T) (f ${type})] (result/T ${type} ${error})
  (let h (try/result (make flag f)${mapped ? ' :map-error convert' : ''}) (variant _ Ok h)))
(fn convert [(e (Error i32/T))] Failure
  ${convert})
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let/* [
    (_ (relay flag ${arg('read')}))
    (value (relay flag ${arg(target)}))]
    ${use}))`
        const calls = Number(invoke && target === 'read')
        const ticks = 2 * (Number(mapped) + Number(!missing && setup))
        const result = (missing ? 0 : setup ? 11 : 5) + (mapped ? 11 : 0)
        const runs = [{input: 0, calls: 0, ticks, result: invoke ? result : 0},
          {input: 1, calls, result: invoke ? 3 + 4 * calls : 0}]
        yield {text, replay: text.replace(' :effects [tick]', ''), expected: calls > 0, runs, queries, input: 1}
      }
    }
  }
}

// Identical payload types select different callback slots depending on the tag.
function* capturedEnums() {
  yield* enumClosures(false)
}

function* enumParameters() {
  yield* enumClosures(true)
}

function* enumClosures(dispatch) {
  for (const kind of ['->', 'FnRef']) for (const generic of [false, true]) {
    const callback = `(${kind} i32/T)`
    const task = generic ? `(Task ${callback})` : 'Task'
    const payload = generic ? 'A' : callback
    const ref = name => kind === '->' ? name : `(ref/func ${name})`
    const parameter = dispatch ? `(task ${task})` : ''
    const result = dispatch ? `(-> ${task} i32/T)` : '(-> i32/T)'
    const queries = [['5 5', `(-> ${task} ${result} :effects [])`]]
    for (const a of ['local', 'read']) for (const b of ['local', 'read']) {
      const left = `(variant _ Left ${ref(a)} ${ref(b)})`
      const right = `(variant _ Right ${ref(a)} ${ref(b)})`
      const skip = '(variant _ Stopped 5)'
      for (const [value, selected] of [
        [left, [a, a]], [right, [b, b]], [`(if flag ${left} ${right})`, [b, a]], [`(if flag ${left} ${skip})`, [null, a]],
      ]) for (const setup of [false, true]) for (const invoke of [false, true]) {
        const initial = dispatch ? right : value
        const arg = setup ? `(do (tick) ${initial})` : initial
        // Surround the selected case with stopped calls so either traversal order needs distinct visits.
        const call = dispatch ? `(do (run ${skip}) (let answer (run ${value}) (do (run ${skip}) answer)))` : '(run)'
        const choice = `(match task
      ((Left f _) (apply f))
      ((Right _ f) (let task f (apply task)))
      ((Stopped code) code))`
        const program = body => `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(enum ${generic ? '(Task A)' : 'Task'} (Left ${payload} ${payload}) (Right ${payload} ${payload}) (Stopped i32/T))
(fn local [] i32/T 3)
(fn save [(task ${task})] ${result}
  (lambda [${parameter}]
    ${body}))
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let run (save ${arg}) ${invoke ? call : '0'}))`
        const runs = selected.map((name, input) => ({input, ticks: Number(setup),
          calls: Number(invoke && name === 'read'), result: !invoke ? 0 : name === 'read' ? 7 : name ? 3 : 5}))
        for (const copied of [false, true]) {
          const text = program(copied ? `(let/* [(saved task) (task saved)] ${choice})` : choice)
          yield {text, replay: text.replace(' :effects [tick]', ''), queries, runs, sameAsPrevious: copied,
            input: Number(runs[1].calls), expected: runs.some(run => run.calls > 0)}
        }
      }
    }
  }
}

// Encode each pull as one digit and track the exact arguments crossing the host boundary.
function pullScenario(first, second, pulls, readInputs) {
  let result = 0, body = '0'
  const indices = {a: 0, b: 0}
  for (const key of pulls) {
    const index = indices[key]++
    const host = (key === 'a' ? first : second) === 'read'
    if (index < 2 && host) readInputs.push(index)
    result = result * 10 + (index >= 2 ? 9 : host ? 7 : index + 1)
    body = `(+ (* ${body} 10) (match (iter/next ${key}) ((Some n) n) ((None) 9)))`
  }
  return {body, run: {calls: readInputs.length, result, readInputs}}
}

// A returned case stores its closures while every other argument runs immediately.
function* delayedPayloads() {
  for (const helper of [false, true]) for (const list of [false, true]) for (const inline of [false, true]) {
    const type = list ? '(list/T (-> i32/T))' : 'Tasks'
    const decl = list ? '(import std/list)' : `(enum Tasks (Pair (-> i32/T) i32/T (-> i32/T)))
(fn pack [(b (-> i32/T)) (n i32/T) (a (-> i32/T))] Tasks (let saved a (variant _ Pair saved n b)))`
    const argument = name => inline ? `(lambda [n] (${name} n))` : name
    for (const first of ['local', 'read']) for (const second of list ? ['local'] : ['local', 'read']) {
      for (const setup of [false, true]) for (const calls of list ? ['', 'a', 'aa'] : ['', 'a', 'b', 'ab']) {
        const init = setup ? '(read 9)' : '0'
        const make = list ? `(${helper ? 'list/prepend' : 'variant _ Link'} (lambda [] (f 3)) (do ${init} (list/empty)))`
          : helper ? `(pack (lambda [] (g 5)) ${init} (lambda [] (f 3)))`
          : `(variant _ Pair (lambda [] (f 3)) ${init} (lambda [] (g 5)))`
        const jobs = `(delay ${argument(first)} ${argument(second)})`
        const sum = [...calls].reduce((acc, name) => `(+ ${acc} (${name}))`, '0')
        const body = !calls ? `(do ${jobs} 0)` : list ? `(match ${jobs} ((Empty) 0) ((Link a _) ${sum}))`
          : `(match ${jobs} ((Pair a _ b) ${sum}))`
        const text = `${decl}
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn delay [(f (-> i32/T i32/T)) (g (-> i32/T i32/T))] ${type} ${make})
(fn root [] i32/T :effects [] ${body})`
        const inputs = setup ? [9] : []
        let result = 0
        for (const name of calls) {
          const [target, n] = name === 'a' ? [first, 3] : [second, 5]
          if (target === 'read') inputs.push(n)
          result += target === 'read' ? 7 : n + 1
        }
        const path = inputs.length > Number(setup) ? ['root', 'read'] : setup ? ['root', 'delay', 'read'] : null
        yield {text, expected: !!path, path, runs: [{result, calls: inputs.length, readInputs: inputs}]}
      }
    }
  }
}

// Read two stored callbacks in either order through the list accessors.
function* listTails() {
  for (const first of ['local', 'read']) for (const second of ['local', 'read']) {
    for (const calls of ['a', 'b', 'ab', 'ba', 'abb']) {
      const get = key => `(match (list/head ${key === 'a' ? 'tasks' : '(list/tail tasks)'}) ((None) 0) ((Some f) (f)))`
      const sum = [...calls].reduce((acc, key) => `(+ ${acc} ${get(key)})`, '0')
      const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn delay [(f (-> i32/T i32/T)) (g (-> i32/T i32/T))] (list/T (-> i32/T))
  (list/prepend (lambda [] (f 3)) (list/prepend (lambda [] (g 5)) (list/empty))))
(fn root [] i32/T :effects [] (let tasks (delay ${first} ${second}) ${sum}))`
      const readInputs = []
      let result = 0
      for (const key of calls) {
        const [target, n] = key === 'a' ? [first, 3] : [second, 5]
        if (target === 'read') readInputs.push(n)
        result += target === 'read' ? 7 : n + 1
      }
      const path = readInputs.length ? ['root', 'read'] : null
      yield {text, expected: !!path, path, runs: [{result, calls: readInputs.length, readInputs}]}
    }
  }
  // Both branches call the same factory with different callback arguments.
  for (const length of [3, 5, 12, 32]) for (const position of [0, Math.floor(length / 2), length - 1]) {
    for (const first of ['local', 'read']) for (const second of ['local', 'read']) {
      let tasks = '(list/empty)'
      for (let i = length - 1; i >= 0; i--) {
        const name = i === position ? 'f' : 'g'
        tasks = `(list/prepend (lambda [] (${name} ${i})) ${tasks})`
      }
      let access = 'tasks'
      for (let i = 0; i < position; i++) access = `(list/tail ${access})`
      const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn delay [(f (-> i32/T i32/T)) (g (-> i32/T i32/T))] (list/T (-> i32/T)) ${tasks})
(fn root [(flag bool/T)] i32/T :effects []
  (let tasks (if flag (delay ${first} read) (delay ${second} local))
    (match (list/head ${access}) ((None) 0) ((Some f) (f)))))`
      const runs = [second, first].map((name, input) => name === 'read'
        ? {input, calls: 1, readInputs: [position], result: 7}
        : {input, calls: 0, readInputs: [], result: position + 1})
      const path = runs.some(run => run.calls) ? ['root', 'read'] : null
      yield {text, expected: !!path, path, runs, input: Number(second !== 'read')}
    }
  }
}

function callbackList(order) {
  const values = [...order].map((name, i) => ({target: name === 'r' ? 'read' : 'local', n: i + 2}))
  const tasks = values.reduceRight((tail, {target, n}) =>
    `(list/prepend (lambda [] (${target} ${n})) ${tail})`, '((list/empty (-> i32/T)))')
  return {values, tasks}
}

// Compare the folded accumulator with a separately indexed sequence of inputs.
function* listReverse() {
  for (const order of ['', 'l', 'r', 'lr', 'rl', 'llr', 'rlr', 'rrrr']) {
    const {values, tasks} = callbackList(order)
    for (const resultList of ['(list/reverse (make))', '(list/fold (make) ((list/empty (-> i32/T))) push)']) {
      let access = resultList
      for (let depth = 0; depth <= values.length; depth++) {
        const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn make [] (list/T (-> i32/T)) ${tasks})
(fn push [(rest (list/T (-> i32/T))) (item (-> i32/T))] (list/T (-> i32/T)) (list/prepend item rest))
(fn root [] i32/T :effects []
  (match (list/head ${access}) ((None) 0) ((Some f) (f))))`
        const item = values[values.length - depth - 1]
        const expected = item?.target === 'read'
        const path = expected ? ['root', 'read'] : null
        const result = !item ? 0 : expected ? 7 : item.n + 1
        yield {text, expected, path, runs: [{result, calls: Number(expected), readInputs: expected ? [item.n] : []}]}
        access = `(list/tail ${access})`
      }
    }
  }
}

// Slice the model independently and read every surviving position plus one past the end.
function* listSlices() {
  for (const order of ['rl', 'lr', '', 'r', 'lrl', 'rlr']) {
    const {values, tasks} = callbackList(order)
    for (const count of [1, 0, -1, 2, 3, 2147483647]) {
      const split = Math.max(count, 0)
      for (const [mode, items] of [['take', values.slice(0, split)], ['drop', values.slice(split)]]) {
        let access = `(list/${mode} xs n)`
        for (const item of [...items, null]) {
          const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn root [] i32/T :effects []
  (let/* [
    (xs ${tasks})
    (n ${count})]
    (match (list/head ${access}) ((None) 0) ((Some f) (f)))))`
          const expected = item?.target === 'read'
          const result = !item ? 0 : expected ? 7 : item.n + 1
          const path = expected ? ['root', 'read'] : null
          yield {text, expected, path, runs: [{result, calls: Number(expected), readInputs: expected ? [item.n] : []}]}
          access = `(list/tail ${access})`
        }
      }
    }
  }
  // An unknown count can reach the host, while setup runs even for an empty slice.
  const {tasks, values} = callbackList('rl')
  for (const mode of ['take', 'drop']) {
    for (const setup of [false, true]) {
      const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn root [(n i32/T)] i32/T :effects []
  (let xs ${setup ? `(do (read 99) ${tasks})` : tasks}
    (match (list/head (list/${mode} xs n)) ((None) 0) ((Some f) (f)))))`
      const runs = [-1, 0, 1, 2, 3].map(input => {
        const split = Math.max(0, input)
        const item = mode === 'take' ? values.slice(0, split)[0] : values[split]
        const readInputs = setup ? [99] : []
        if (item?.target === 'read') readInputs.push(item.n)
        const result = !item ? 0 : item.target === 'read' ? 7 : item.n + 1
        return {input, result, calls: readInputs.length, readInputs}
      })
      yield {text, expected: true, path: ['root', 'read'], runs}
    }
  }
}

// Flatten the input independently and compare each position with the corresponding append chain.
function* listConcat() {
  const empty = '((list/empty (-> i32/T)))'
  const none = '((list/empty (list/T (-> i32/T))))'
  for (const groups of [['r', 'l'], [], [''], ['rl'], ['l', 'r'], ['rl', 'lr'], ['', 'rl', '', 'lr', ''], ['lr', 'lr']]) {
    const unique = [...new Set(groups)]
    const names = groups.map(group => 'g' + unique.indexOf(group))
    const bindings = unique.map((group, i) => `(g${i} ${callbackList(group).tasks})`).join(' ')
    const values = groups.flatMap(group => callbackList(group).values)
    const nested = names.reduceRight((tail, name) => `(list/prepend ${name} ${tail})`, none)
    const appended = names.reduceRight((tail, name) => `(list/append ${name} ${tail})`, empty)
    const reversed = names.reduce((tail, name) => `(list/prepend ${name} ${tail})`, none)
    const folded = `(list/fold ${reversed} ${empty} (lambda [tail group] (list/append :right tail :left group)))`
    for (const expr of [folded, `(list/concat ${nested})`, appended]) {
      let access = 'joined'
      for (const item of [...values, null]) {
        const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn root [] i32/T :effects []
  (let/* [${bindings} (joined ${expr})]
    (match (list/head ${access}) ((None) 0) ((Some f) (f)))))`
        const expected = item?.target === 'read'
        const result = !item ? 0 : expected ? 7 : item.n + 1
        const path = expected ? ['root', 'read'] : null
        yield {text, expected, path, runs: [{result, calls: Number(expected), readInputs: expected ? [item.n] : []}]}
        access = `(list/tail ${access})`
      }
    }
  }
}

// Compare every surviving position with the original order or the empty sequence.
function* listFilter() {
  const header = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))`
  for (const order of ['rl', 'lr', '', 'r', 'l', 'rlr', 'lrl']) {
    const {values, tasks} = callbackList(order)
    for (const keep of [true, false]) {
      for (const predicate of [`(lambda [f] ${keep})`, 'keep']) {
        let access = `(list/filter xs ${predicate})`
        for (const original of [...values, null]) {
          const text = `${header}
(fn keep [(f (-> i32/T))] bool/T ${keep})
(fn root [] i32/T :effects []
  (let xs ${tasks}
    (match (list/head ${access}) ((None) 0) ((Some f) (f)))))`
          const item = keep ? original : null
          const expected = item?.target === 'read'
          const result = !item ? 0 : expected ? 7 : item.n + 1
          const path = expected ? ['root', 'read'] : null
          yield {text, expected, path, runs: [{result, calls: Number(expected), readInputs: expected ? [item.n] : []}]}
          access = `(list/tail ${access})`
        }
      }
    }
  }
  // A rejected element can still be invoked by the predicate or during construction.
  const {tasks} = callbackList('rlr')
  for (const body of ['(do (f) false)', '(do (read 9) false)', 'false']) {
    for (const predicate of [`(lambda [f] ${body})`, 'keep']) {
      const setup = body === 'false'
      const text = `${header}
(fn keep [(f (-> i32/T))] bool/T ${body})
(fn root [] i32/T :effects []
  (let xs ${setup ? `(do (read 99) ${tasks})` : tasks}
    (match (list/head (list/filter xs ${predicate})) ((None) 0) ((Some f) (f)))))`
      const path = setup ? ['root', 'read']
        : ['root', 'list/filter', 'list/filter-into', ...(predicate === 'keep' ? ['keep'] : []), 'read']
      const readInputs = setup ? [99] : body.includes('(f)') ? [2, 4] : [9, 9, 9]
      yield {text, expected: true, path, runs: [{result: 0, calls: readInputs.length, readInputs}]}
    }
  }
  for (const alternative of ['other', '(lambda [f] false)']) {
    const text = `${header}
(fn reject [(f (-> i32/T))] bool/T false)
(fn other [(f (-> i32/T))] bool/T (let n 1 false))
(fn root [(flag bool/T)] i32/T :effects []
  (let xs (list/filter ${tasks} (if flag reject ${alternative}))
    (match (list/head xs) ((None) 0) ((Some f) (f)))))`
    yield {text, expected: false, path: null, runs: [0, 1].map(input => ({input, result: 0, calls: 0}))}
  }
  for (const predicate of ['(lambda [f] flag)', '(lambda [f] (do (if flag (return true) ()) false))',
    '(if flag (lambda [f] true) (lambda [f] false))']) {
    const text = `${header}
(fn root [(flag bool/T)] i32/T :effects []
  (let xs ${tasks}
    (match (list/head (list/filter xs ${predicate})) ((None) 0) ((Some f) (f)))))`
    yield {text, expected: true, path: ['root', 'read'], input: 1, runs: [
      {input: 0, result: 0, calls: 0, readInputs: []},
      {input: 1, result: 7, calls: 1, readInputs: [2]},
    ]}
  }
}

// The checker covers possible calls while the runtime stops at the first decisive item.
function* listPredicates() {
  for (const mode of ['any', 'all', 'filter']) {
    for (const order of ['', 'l', 'r', 'lr', 'rl', 'llr', 'rlr', 'rrrr']) {
      const {values, tasks} = callbackList(order)
      const call = `(list/${mode} (make) (lambda [f] (> (f) limit)))`
      const body = mode === 'filter' ? `(list/length ${call})` : `(if ${call} 1 0)`
      const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn make [] (list/T (-> i32/T)) ${tasks})
(fn root [(limit i32/T)] i32/T :effects [] ${body})`
      const runs = [0, 4, 9].map(input => {
        const readInputs = []
        const test = ({target, n}) => {
          if (target === 'read') readInputs.push(n)
          return (target === 'read' ? 7 : n + 1) > input
        }
        const result = mode === 'filter' ? values.filter(test).length
          : Number(mode === 'any' ? values.some(test) : values.every(test))
        return {input, result, calls: readInputs.length, readInputs}
      })
      const helper = mode === 'filter' ? 'list/filter-into' : 'list/find'
      const path = order.includes('r') ? ['root', ...(mode === 'all' ? ['list/all', 'list/any'] : ['list/' + mode]),
        ...Array(order.indexOf('r') + 1).fill(helper), 'read'] : null
      yield {text, expected: !!path, path, runs, input: mode === 'any' ? 9 : 0}
    }
  }
}

// The predicate may call a callback even when the caller ignores the selected value.
function* listSearch() {
  for (const mode of ['result', 'both', 'predicate', 'neither']) {
    for (const order of ['', 'l', 'r', 'lr', 'rl', 'llr', 'rlr', 'rrrr']) {
      const {values, tasks} = callbackList(order)
      const test = mode === 'both' || mode === 'predicate'
      const invoke = mode === 'both' || mode === 'result'
      const predicate = test ? '(> (f) limit)' : '(do (set cursor pos (+ (get cursor pos) 1)) (= (get cursor pos) limit))'
      const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn make [] (list/T (-> i32/T)) ${tasks})
(struct Cursor [(mut pos i32/T)])
(fn root [(limit i32/T)] i32/T :effects []
  (let cursor (new Cursor -1)
    (match (list/find (make) (lambda [f] ${predicate})) ((None) 0) ((Some f) ${invoke ? '(f)' : '1'}))))`
      const runs = (test ? [0, 4, 9] : [0, 1, 2, 3, 4]).map(input => {
        const readInputs = []
        const call = ({target, n}) => {
          if (target === 'local') return n + 1
          readInputs.push(n)
          return 7
        }
        const selected = test ? values.find(value => call(value) > input) : values[input]
        const result = !selected ? 0 : invoke ? call(selected) : 1
        return {input, result, calls: readInputs.length, readInputs}
      })
      const path = !order.includes('r') || mode === 'neither' ? null : invoke ? ['root', 'read']
        : ['root', ...Array(order.indexOf('r') + 1).fill('list/find'), 'read']
      yield {text, expected: !!path, path, runs, input: test ? 9 : order.indexOf('r')}
    }
  }
}

// A recursive step receives each concrete callback exactly once, in list order.
function* listFolds() {
  for (const mode of ['map', 'inline', 'saved', 'named', 'ignore', 'each']) {
    for (const order of ['', 'l', 'r', 'lr', 'rl', 'llr', 'rlr', 'rrrr']) {
      const {values, tasks} = callbackList(order)
      const step = mode === 'named' ? 'invoke' : mode === 'saved' ? 'step'
        : mode === 'ignore' ? '(lambda [s f] (+ s 1))' : '(lambda [s f] (+ s (f)))'
      const fold = mode === 'map' ? '(list/fold (list/map (make) (lambda [f] (f))) 0 (lambda [n v] (+ (* n 10) v)))'
        : mode === 'each' ? '(do (list/for-each (make) (lambda [f] (do (f) ()))) 0)' : `(list/fold (make) 0 ${step})`
      const body = mode === 'saved' ? `(let step (lambda [(s i32/T) (f (-> i32/T))] (+ s (f))) ${fold})` : fold
      const text = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn invoke [(s i32/T) (f (-> i32/T))] i32/T (+ s (f)))
(fn make [] (list/T (-> i32/T)) ${tasks})
(fn root [] i32/T :effects [] ${body})`
      const readInputs = mode === 'ignore' ? [] : values.filter(v => v.target === 'read').map(v => v.n)
      const result = mode === 'each' ? 0 : mode === 'ignore' ? order.length : values.reduce((s, v) => s * (mode === 'map' ? 10 : 1) + (v.target === 'read' ? 7 : v.n + 1), 0)
      const path = readInputs.length ? ['root', ...(mode === 'map' ? ['list/map'] : []), ...Array(order.indexOf('r') + 1).fill(mode === 'each' ? 'list/for-each' : 'list/fold'),
        ...(mode === 'named' ? ['invoke'] : []), 'read'] : null
      yield {text, expected: !!path, path, runs: [{result, calls: readInputs.length, readInputs}]}
    }
  }
}

function* lazyPulls() {
  for (const first of ['local', 'read']) for (const second of ['local', 'read']) {
    for (const inline of [false, true]) for (const setup of [false, true]) for (const pulls of ['', 'a', 'b', 'aba', 'aaabbb']) {
      const stream = name => `(iter/map (iter/range 0 2) ${inline ? `(lambda [x] (${name} x))` : name})`
      const left = setup ? `(do (read 9) ${stream(first)})` : stream(first)
      const {body, run} = pullScenario(first, second, pulls, setup ? [9] : [])
      const text = `(import std/iter)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(n i32/T)] i32/T (+ n 1))
(fn root [] i32/T :effects []
  (let/* [
    (a ${left})
    (b ${stream(second)})]
    ${body}))`
      const path = setup ? ['root', 'read'] : run.calls ? ['root', 'iter/next', 'option/map', 'read'] : null
      yield {text, expected: run.calls > 0, path, runs: [run]}
    }
  }
}

// A second closure captures the step and passes it to map or unfold.
function* nestedPulls() {
  for (const zip of [false, true]) for (const mode of ['named', 'inline', 'saved']) {
    const lambda = '(lambda [(acc i32/T) (item i32/T)] (source acc item))'
    const step = mode === 'named' ? 'source' : mode === 'inline' ? lambda : 'alias'
    for (const setup of [false, true]) for (const first of ['local', 'read']) for (const second of ['local', 'read']) {
      const initial = setup ? '(read 4 0)' : '5'
      const make = zip ? `(iter/zip-with (iter/range ${initial} 8) (iter/range 0 2) ${step})`
        : `(iter/scan (iter/range 0 2) ${initial} ${step})`
      const build = mode === 'saved' ? `(let/* [
    (f ${lambda})
    (alias f)]
    ${make})` : make
      for (const pulls of ['', 'a', 'b', 'aba', 'abaabb']) {
        const steps = setup ? [[4, 0], [4, 0]] : []
        const cursor = {a: 0, b: 0}, acc = {a: 5, b: 5}
        let result = 0, body = '0'
        for (const key of pulls) {
          const item = cursor[key]++
          if (item < 2) {
            const host = (key === 'a' ? first : second) === 'read'
            const left = zip ? 5 + item : acc[key]
            if (host) steps.push([left, item])
            acc[key] = left + item + (host ? 1 : 2)
          }
          result = result * 16 + (item < 2 ? acc[key] : 0)
          body = `(+ (* ${body} 16) (match (iter/next ${key}) ((Some n) n) ((None) 0)))`
        }
        const text = `(import std/iter)
(import/fn read "env" "read" [i32/T i32/T] i32/T)
(fn local [(a i32/T) (b i32/T)] i32/T (+ (+ a b) 2))
(fn build [(source (-> i32/T i32/T i32/T))] (iter/T i32/T)
  ${build})
(fn root [] i32/T :effects []
  (let/* [
    (a (build ${first}))
    (b (build ${second}))]
    ${body}))`
        const calls = steps.length
        const via = zip ? [] : ['option/map']
        // The zip pull wins a tie with setup, so check the factory independently as well.
        const path = setup && (!zip || calls === 2) ? ['root', 'build', 'read']
          : calls ? ['root', 'iter/next', ...via, 'read'] : null
        const reports = {build: setup ? '(effects\n  (import/fn "env" "read" (path "build" "read")))' : '(effects)'}
        yield {text, expected: calls > 0, path, reports, runs: [{calls, result, steps}]}
      }
    }
  }
}

function* savedPulls() {
  for (const first of ['local', 'read']) for (const second of ['local', 'read']) {
    for (const mode of ['saved', 'alias', 'setup', 'invoke', 'shared', 'recursive', 'relay', 'eagerRelay']) {
      const recursive = mode === 'recursive'
      const transform = `(lambda [(x i32/T)] ${recursive ? '(step source true x)' : '(source x)'})`
      const initializer = mode === 'setup' ? `(do (read 9) ${transform})` : transform
      const extra = mode === 'invoke' ? '(start (f 8))'
        : mode === 'shared' ? '(unused (iter/map (iter/range 1 2) f))' : ''
      for (const pulls of ['', 'a', 'b', 'aba', 'aaabbb']) {
        const setup = mode === 'setup' ? [9, 9]
          : mode === 'invoke' ? [first, second].filter(name => name === 'read').map(() => 8) : []
        const relay = mode === 'relay' || mode === 'eagerRelay'
        if (mode === 'eagerRelay') setup.push(6, 6)
        const eager = setup.length
        const {body, run} = pullScenario(first, second, pulls, setup)
        const text = `(import std/iter)
(import/fn read "env" "read" [i32/T] i32/T)
(fn local [(x i32/T)] i32/T (+ x 1))
(fn step [(source (-> i32/T i32/T)) (again bool/T) (x i32/T)] i32/T
  (if again (step source false x) (source x)))
(fn (forward A B) [(f (-> A B)) (xs (iter/T A))] (iter/T B)
  (let saved f (iter/map xs saved)))
(fn relay [(xs (iter/T i32/T)) (f (-> i32/T i32/T))] (iter/T i32/T)
  (do ${mode === 'eagerRelay' ? '(read 6)' : '0'} (forward :xs xs :f f)))
(fn build [(source (-> i32/T i32/T)) (other (-> i32/T i32/T))] (iter/T i32/T)
  (let/* [
    (f ${initializer})
    ${extra}
    (alias f)]
    (let source other
      (${relay ? 'relay' : 'iter/map'} (iter/range 0 2) ${mode === 'saved' ? 'f' : 'alias'}))))
(fn root [] i32/T :effects []
  (let/* [
    (a (build ${first} ${second}))
    (b (build ${second} ${first}))]
    ${body}))`
        const via = recursive ? ['step'] : []
        // The pull and the relay have equal path lengths, with the pull queued first.
        const path = mode === 'eagerRelay' && run.calls === eager ? ['root', 'build', 'relay', 'read']
          : eager && mode !== 'eagerRelay' ? ['root', 'build', 'read']
          : run.calls ? ['root', 'iter/next', 'option/map', ...via, 'read'] : null
        yield {text, expected: run.calls > 0, path, runs: [run]}
      }
    }
  }
}

// A data argument can rule out invocation without suppressing setup of either argument.
function* caseMappers() {
  for (const name of ['result/map', 'result/map-error', 'option/map']) {
    const optional = name === 'option/map'
    const type = optional ? '(option/T i32/T)' : '(result/T i32/T i32/T)'
    const yes = optional ? 'Some 3' : name === 'result/map' ? 'Ok 3' : 'Err 3'
    const no = optional ? 'None' : name === 'result/map' ? 'Err 5' : 'Ok 5'
    const active = `(variant ${type} ${yes})`
    const inactive = `(variant ${type} ${no})`
    const arms = optional ? '((Some n) n) ((None) 5)' : '((Ok n) n) ((Err n) n)'
    const queries = [
      ['3 5', `(-> ${type} (-> i32/T i32/T :effects [(row 1)]) ${type} :effects [(row 1)])`],
      ['4 5', `(-> (-> i32/T i32/T) ${type} :effects [])`],
      ['5 5', `(-> (-> i32/T i32/T :effects [(row 0)]) ${type} :effects [(row 0)])`],
    ]
    for (const style of ['direct', 'wrapper', 'inline', 'wrapped', 'twice']) for (const mode of ['active', 'inactive', 'choice']) {
      const inline = style === 'inline' || style === 'wrapped' || style === 'twice'
      const wrapped = style === 'wrapper' || style === 'wrapped'
      for (const host of [false, true]) for (const setup of ['none', 'value', 'callback']) {
        if (inline && setup === 'callback') continue
        const value = mode === 'active' ? active : mode === 'inactive' ? inactive : `(if flag ${active} ${inactive})`
        const mapper = host ? 'read' : 'local'
        const callback = inline ? '(lambda [n] (captured n))' : mapper
        const target = wrapped ? 'wrap' : name
        const arg = setup === 'value' ? `(do (read 0) ${value})` : value
        const fn = setup === 'callback' ? `(do (read 0) ${callback})` : callback
        const call = style === 'twice' ? `(relay ${arg} ${fn} true)` : `(${target} ${arg} ${fn})`
        const body = inline ? `(let captured ${mapper} ${call})` : call
        const text = `(import std/${optional ? 'option' : 'result'})
(import/fn read "env" "read" [i32/T] i32/T)
(fn wrap [(task ${type}) (f (-> i32/T i32/T))] ${type} (let saved task (${name} saved f)))
(fn skip [(f (-> i32/T i32/T))] ${type} (wrap ${inactive} f))
(fn take [(f (-> i32/T i32/T))] ${type} (wrap ${active} f))
(fn local [(n i32/T)] i32/T (+ n 1))
(fn relay [(task ${type}) (g (-> i32/T i32/T)) (again bool/T)] ${type}
  (if again (relay task g false)
    (let saved g (do (wrap task saved) (wrap :f saved :task task)))))
(fn root [(flag bool/T)] i32/T :effects []
  (match ${body} ${arms}))`
        const runs = [0, 1].map(input => {
          const selected = mode === 'choice' ? !!input : mode === 'active'
          return {input, calls: Number(selected && host) * (style === 'twice' ? 2 : 1) + Number(setup !== 'none'),
            result: selected ? host ? 7 : 4 : 5}
        })
        const expected = runs.some(run => run.calls)
        const via = style === 'twice' ? ['relay', 'wrap', name] : wrapped ? ['wrap', name] : [name]
        const path = setup !== 'none' ? ['root', 'read'] : expected ? ['root', ...via, 'read'] : null
        yield {text, replay: text.replace(' :effects []', ''), runs, expected, path, input: 1, queries}
      }
    }
  }
}

// Vary both the callback representation and the data forwarded unchanged through a helper.
function* deferredHelpers() {
  for (const data of [false, true]) for (const relay of [false, true]) yield* forwardedPayloads(data, relay)
  for (const data of [false, true]) yield* forwardedPayloads(data, true, true)
}

function* forwardedPayloads(data, relay, copies = false) {
  const types = data ? 'i32/T i32/T i32/T' : 'i32/T'
  const params = data ? '(x i32/T) (y i32/T)' : ''
  const args = data ? ' x y' : ''
  const run = data ? '(run 8 5)' : '(run)'
  const invoke = copies
    ? data ? '(let/* [(run f) (a x) (b y)] (apply run a b))' : '(let run f (apply run))'
    : `(apply f${args})`
  const call = copies ? `(let saved f (relay saved${args}))`
    : relay && data ? '(relay :y y :f f :x x)' : `(${relay ? 'relay' : 'forward'} f${args})`
  const forward = copies ? `(let saved f (forward ${data ? ':y y :f saved :x x' : 'saved'}))`
    : `(forward ${data ? ':x x :y y :f f' : 'f'})`
  for (const kind of ['->', 'FnRef']) for (const active of ['Ok', 'Err']) for (const setup of [false, true]) {
    const inactive = active === 'Ok' ? 'Err' : 'Ok'
    const callback = name => kind === '->' ? name : `(ref/func ${name})`
    const pair = `(result/T (${kind} ${types} :effects [(row 0 Ok)]) (${kind} ${types} :effects [(row 0 Err)]))`
    const inputs = `[(f (${kind} ${types}))${data ? ' ' + params : ''}]`
    const helper = relay ? `\n(fn relay ${inputs} i32/T ${forward})` : ''
    const type = `(-> ${pair} (-> ${types} :effects [(row 0 ${active})]) :effects [${setup ? 'tick' : ''}])`
    const queries = [[relay ? '7 5' : '6 5', type], [relay ? '9 42' : '8 42', type]]
    const match = `(match task ((${active} f) ${call}) ((${inactive} _) 5))`
    const body = copied => {
      const choice = copied ? `(let saved task (let task saved ${match}))` : match
      const closure = `(lambda [${data ? 'x y' : ''}] ${choice})`
      return setup ? `(do (tick) ${closure})` : closure
    }
    for (const name of ['local', 'read']) for (const mode of ['active', 'inactive', 'choice']) {
      if (copies && mode !== 'choice') continue
      const yes = `(variant _ ${active} ${callback(name)})`
      const no = `(variant _ ${inactive} ${callback('read')})`
      const arg = mode === 'active' ? yes : mode === 'inactive' ? no : `(if flag ${yes} ${no})`
      for (const count of [0, 1, 2]) {
        const use = ['0', run, `(+ ${run} ${run})`][count]
        const program = (task, copied) => `(import std/result)
(import/fn read "env" "read" [${data ? "i32/T i32/T" : ""}] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [${params}] i32/T ${data ? '(- x y)' : '3'})
(fn forward ${inputs} i32/T ${invoke})${helper}
(fn save [(task ${task})]
  (-> ${types}) :effects [${setup ? 'tick' : ''}] ${body(copied)})
(fn root [(flag bool/T)] i32/T (let run (save ${arg}) ${use}))`
        const runs = [0, 1].map(input => {
          const selected = mode === 'active' || (mode === 'choice' && input === 1)
          const calls = selected && name === 'read' ? count : 0
          return {input, calls, ticks: Number(setup), result: count * (selected ? 3 : 5) + 4 * calls}
        })
        for (const copied of copies ? [false, true] : [false]) for (const named of [false, true]) {
          const callbackType = row => `(${kind} ${types}${named ? ` :effects [(row ${row})]` : ''})`
          const replay = program(`(result/T ${callbackType('E')} ${callbackType('F')})`, copied)
          const text = replay.replace('(fn root [(flag bool/T)] i32/T', '$& :effects [tick]')
          yield {text, replay, queries, runs, input: 1, expected: runs.some(run => run.calls > 0), sameAsPrevious: named || copied}
        }
      }
    }
  }
}

// A deferred match keeps the selected payload bound until the closure is called.
function* capturedResults() {
  for (const wrapper of ['result', 'option']) yield* capturedCases(wrapper)
}

function* capturedCases(wrapper) {
  const optional = wrapper === 'option'
  const wrap = type => optional ? `(option/T ${type})` : `(result/T ${type} i32/T)`
  const tag = optional ? 'Some' : 'Ok'
  const fallback = optional ? '((None) 5)' : '((Err code) code)'
  for (const kind of ['->', 'FnRef']) for (const setup of [false, true]) for (const saved of [false, true]) {
    const marked = wrap(`(${kind} i32/T :effects [(row 0)])`)
    const queries = [['5 5', `(-> ${marked} (-> i32/T :effects [(row 0)]) :effects [${setup ? 'tick' : ''}])`]]
    const call = saved ? '(let task f (apply task))' : '(apply f)'
    const task = `(lambda [] (match task ((${tag} f) ${call}) ${fallback}))`
    const value = saved ? `(let kept ${task} kept)` : task
    const body = setup ? `(do (tick) ${value})` : value
    for (const name of ['local', 'read']) for (const mode of ['ok', 'err', 'choice']) {
      const ok = `(variant _ ${tag} ${kind === '->' ? name : `(ref/func ${name})`})`
      const err = optional ? '(variant _ None)' : '(variant _ Err 5)'
      const arg = mode === 'ok' ? ok : mode === 'err' ? err : `(if flag ${ok} ${err})`
      for (const count of [0, 1, 2]) {
        const use = ['0', '(run)', '(+ (run) (run))'][count]
        const text = `(import std/${wrapper})
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn save [(task ${wrap(`(${kind} i32/T)`)})] (-> i32/T) ${body})
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let run (save ${arg}) ${use}))`
        const runs = [0, 1].map(input => {
          const success = mode === 'ok' || (mode === 'choice' && input === 1)
          const calls = success && name === 'read' ? count : 0
          return {input, calls, ticks: Number(setup), result: count * (success ? 3 : 5) + 4 * calls}
        })
        yield {text, replay: text.replace(' :effects [tick]', ''), queries, runs, input: 1,
          expected: runs.some(run => run.calls > 0)}
      }
    }
  }
}

// The fallback can share a local with a call made before testing the option.
function* savedFallbacks() {
  for (const style of ['direct', 'alias', 'shadow']) {
    const saved = style === 'direct' ? 'h' : 'alias'
    const bindings = ['(h (lambda [] (f)))']
    if (style !== 'direct') bindings.push('(alias h)')
    if (style === 'shadow') bindings.push('(h local)')
    for (const eager of [false, true]) for (const target of ['local', 'read']) {
      for (const use of [false, true]) {
        const steps = eager ? [...bindings, `(_ (${saved}))`] : bindings
        const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn make [(v (option/T i32/T)) (f (-> i32/T))] (result/T i32/T (-> i32/T))
  (let/* [
    ${steps.join('\n    ')}]
    (variant _ Ok (try/option v :error ${saved}))))
(fn root [(flag bool/T)] i32/T :effects []
  (let v (if flag (variant (option/T i32/T) Some 5) (variant _ None))
    (match (make v ${target}) ((Ok n) n) ((Err h) ${use ? '(h)' : '0'}))))`
        const runs = [0, 1].map(input => ({
          input, calls: target === 'read' ? Number(eager) + Number(!input && use) : 0,
          result: input ? 5 : !use ? 0 : target === 'read' ? 7 : 3,
        }))
        const expected = runs[0].calls > 0
        const path = expected ? use ? ['root', 'read'] : ['root', 'make', 'read'] : null
        const marked = '(-> i32/T :effects [(row 1)])'
        const queries = [['4 5', `(-> (option/T i32/T) ${marked} (result/T i32/T ${marked}) :effects [${eager ? '(row 1)' : ''}])`]]
        yield {text, replay: text.replace(' :effects []', ''), runs, queries, path, input: 0, expected}
      }
    }
  }
}

// Absence constructs the error while the caller decides whether to invoke it.
function* optionFallbacks() {
  yield* errorExits('fallback')
}

// The same callback can leave from a tail arm or skip the rest of a binding sequence.
function* raisedErrors() {
  yield* errorExits('early')
  yield* errorExits('tail')
}

function* errorExits(style) {
  const marked = '(-> i32/T :effects [(row 1)])'
  for (const callback of ['(lambda [] (f))', '(let h (lambda [] (f)) h)', '(lambda [] (+ (f) 1))']) {
    for (const setup of [false, true]) for (const target of ['local', 'read']) {
      const reason = setup ? `(do (tick) ${callback})` : callback
      const bonus = Number(callback.includes('+'))
      const body = style === 'fallback' ? `(variant _ Ok (try/option v :error ${reason}))`
        : style === 'tail' ? `(match v ((Some n) (variant _ Ok n)) ((None) (raise ${reason})))`
        : `(let x (match v ((Some n) n) ((None) (raise ${reason}))) (variant _ Ok x))`
      for (const mode of ['discard', 'match', 'invoke']) {
        const match = '(match value ((Ok n) n) ((Err h) (h)))'
        const use = mode === 'discard' ? '0' : mode === 'invoke' ? '(invoke value)' : match
        const text = `(import std/result) (import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [(v (option/T i32/T)) (f (-> i32/T))] (result/T i32/T (-> i32/T))
  ${body})
(fn invoke [(value (result/T i32/T (-> i32/T)))] i32/T ${match})
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let/* [
    (v (if flag (variant (option/T i32/T) Some 5) (variant _ None)))
    (_ (make v read))
    (value (make v ${target}))]
    ${use}))`
        const runs = [0, 1].map(input => {
          const calls = Number(!input && mode !== 'discard' && target === 'read')
          const result = mode === 'discard' ? 0 : input ? 5 : (calls ? 7 : 3) + bonus
          return {input, calls, result, ticks: !input && setup ? 2 : 0}
        })
        const queries = [['5 5', `(-> (option/T i32/T) ${marked} (result/T i32/T ${marked}) :effects [${setup ? 'tick' : ''}])`]]
        yield {text, replay: text.replace(' :effects [tick]', ''), runs, queries, slot: mode, input: 0, expected: !!runs[0].calls}
      }
    }
  }
}

// One case carries the callback and only the opposite case runs setup.
function* payloadResults() {
  yield* resultFactories('Err', 'Ok')
  yield* resultFactories('Ok', 'Err')
}

function* resultFactories(tag, other) {
  const result = type => tag === 'Ok' ? `(result/T ${type} i32/T)` : `(result/T i32/T ${type})`
  for (const [kind, callback] of [
    ['->', `(variant _ ${tag} (lambda [] (f)))`],
    ['->', `(let h (lambda [] (f)) (variant _ ${tag} h))`],
    ['FnRef', `(variant _ ${tag} f)`],
  ]) {
    const type = `(${kind} i32/T)`
    const marked = `(${kind} i32/T :effects [(row 1)])`
    const argument = name => kind === '->' ? name : `(ref/func ${name})`
    const match = name => `(match ${name} ((${tag} h) (apply h)) ((${other} n) n))`
    for (const early of [false, true]) for (const onTrue of [false, true]) for (const setup of [false, true]) {
      const data = `(variant _ ${other} ${setup ? '(tick)' : '5'})`
      const yes = onTrue ? callback : data
      const body = `(if flag ${early ? `(return ${yes})` : yes} ${onTrue ? data : callback})`
      for (const target of ['local', 'read']) for (const mode of ['discard', 'match', 'invoke']) {
        const use = mode === 'discard' ? '0' : mode === 'invoke' ? '(invoke value)' : match('value')
        const text = `(import std/result)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [(flag bool/T) (f ${type})] ${result(type)} ${body})
(fn invoke [(v ${result(type)})] i32/T ${match('v')})
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let/* [
    (via make)
    (_ (via flag ${argument('read')}))
    (value (via flag ${argument(target)}))]
    ${use}))`
        const runs = [0, 1].map(input => {
          const selected = Boolean(input) === onTrue
          const calls = Number(selected && mode !== 'discard' && target === 'read')
          const ticks = setup && !selected ? 2 : 0
          const result = mode === 'discard' ? 0 : selected ? 3 + 4 * calls : setup ? 11 : 5
          return {input, calls, ticks, result}
        })
        const queries = [['5 5', `(-> bool/T ${marked} ${result(marked)} :effects [${setup ? 'tick' : ''}])`]]
        yield {text, replay: text.replace(' :effects [tick]', ''), expected: runs.some(run => run.calls > 0),
          runs, queries, input: Number(onTrue), slot: mode}
      }
    }
  }
}

// The inner callback owns the inferred row even when the factory sometimes returns None.
function* optionalResults() {
  for (const kind of ['->', 'FnRef']) for (const early of [false, true]) {
    const type = `(${kind} i32/T)`
    const marked = `(${kind} i32/T :effects [(row 1)])`
    const argument = name => kind === '->' ? name : `(ref/func ${name})`
    const choices = kind === '->' ? [
      ['(variant _ Some (lambda [] (f)))', false],
      ['(let saved (variant _ Some (lambda [] (f))) saved)', false],
      ['(let h (lambda [] (f)) (variant _ Some h))', false],
      ['(let h (do (tick) (lambda [] (f))) (variant _ Some h))', true],
    ] : [['(variant _ Some f)', false]]
    const none = '(variant _ None)'
    const match = value => `(match ${value} ((Some h) (apply h)) ((None) 0))`
    for (const [some, initialized] of choices) for (const present of [false, true]) for (const setup of [false, true]) {
      const yes = present ? some : none
      const choice = `(if flag ${early ? `(return ${yes})` : yes} ${present ? none : some})`
      const body = setup ? `(do (tick) ${choice})` : choice
      for (const target of ['local', 'read']) for (const mode of ['discard', 'match', 'invoke']) {
        const use = mode === 'discard' ? '0' : mode === 'invoke' ? '(invoke value)' : match('value')
        const text = `(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn make [(flag bool/T) (f ${type})] (option/T ${type}) ${body})
(fn invoke [(v (option/T ${type}))] i32/T ${match('v')})
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let/* [
    (via make)
    (_ (via flag ${argument('read')}))
    (value (via flag ${argument(target)}))]
    ${use}))`
        const runs = [0, 1].map(input => {
          const selected = Boolean(input) === present
          const called = mode !== 'discard' && selected
          const calls = Number(called && target === 'read')
          const ticks = (setup ? 2 : 0) + (initialized && selected ? 2 : 0)
          return {input, calls, ticks, result: called ? 3 + 4 * calls : 0}
        })
        const expected = runs.some(run => run.calls > 0)
        const queries = [['5 5', `(-> bool/T ${marked} (option/T ${marked}) :effects [${setup || initialized ? 'tick' : ''}])`]]
        const example = {text, replay: text.replace(' :effects [tick]', ''), expected, runs, queries,
          input: Number(present), slot: mode}
        yield example
        const declared = code => code.replace(`(option/T ${type})`, `(option/T (${kind} i32/T :effects [(call f)]))`)
        yield {...example, text: declared(text), replay: declared(example.replay), sameAsPrevious: true}
      }
    }
  }
}

// A factory is pure even when invoking the returned lambda builds an effectful table.
function* arrayClosures() {
  const literal = '(immutable-array/literal (-> i32/T) f g)'
  const get = index => `(apply (immutable-array/get items ${index}))`
  const cases = [
    [literal, get(0), 'f', () => 'f'],
    [literal, get(1), 'g', () => 'g'],
    [literal, get('i'), 'fg', i => 'fg'[i]],
    [literal, get('(do (f) i)'), 'fg', i => 'f' + 'fg'[i]],
    [literal, `(do ${get(0)} ${get(1)})`, 'fg', () => 'fg'],
    [literal, '(let copy items (apply (immutable-array/get copy 1)))', 'g', () => 'g'],
    [literal, `(let slot 0 (let copy slot ${get('copy')}))`, 'f', () => 'f'],
    [literal, `(let slot 0 (let slot 1 ${get('slot')}))`, 'g', () => 'g', true],
    [literal, `(let slot (do (f) i) ${get('slot')})`, 'fg', i => 'f' + 'fg'[i]],
    [literal, get('i'), 'fg', i => 'fg'[i], true],
    [literal, get(0), 'f', () => 'f', true],
    ['(immutable-array/literal (-> i32/T) f (do (g) g))', get(0), 'fg', () => 'gf'],
    ['(immutable-array/literal (-> i32/T) (lambda [] (f)) (lambda [] (g)))', get(1), 'g', () => 'g'],
    ['(immutable-array/repeat f (do (g) 2))', get('i'), 'fg', () => 'gf'],
    [`(if (= i 0) ${literal} (immutable-array/repeat g 2))`, get(0), 'fg', i => 'fg'[i]],
  ]
  for (const [array, body, slots, calls, captured] of cases) {
    const closure = captured ? `(let items ${array} (lambda [i] ${body}))` : `(lambda [i] (let items ${array} ${body}))`
    const params = [...'fg'].map((name, i) => slots.includes(name) ? `(-> i32/T :effects [(row ${i})])` : '(-> i32/T)')
    const rows = [...slots].map(name => `(row ${'fg'.indexOf(name)})`)
    const helperType = `(-> ${params.join(' ')} (-> i32/T i32/T :effects [${rows.join(' ')}]) :effects [])`
    for (const f of targets) for (const g of targets) for (const route of ['direct', 'helper', 'ignore']) {
      const text = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn make [(f (-> i32/T)) (g (-> i32/T))] (-> i32/T i32/T) ${closure})
(fn run [(k (-> i32/T i32/T)) (i i32/T)] i32/T ${route === 'ignore' ? 'i' : '(k i)'})
(fn root [(i i32/T)] i32/T :effects [] (${route === 'direct' ? 'apply' : 'run'} (make ${f} ${g}) i))`
      const runs = [0, 1].map(input => {
        const log = route === 'ignore' ? [] : [...calls(input)].map(name => ({f, g})[name])
        return {input, calls: log.filter(name => name === 'read').length,
          result: !log.length ? input : log.at(-1) === 'read' ? 7 : 42}
      })
      const witness = runs.find(run => run.calls)
      const path = route === 'helper' ? ['root', 'run', 'read'] : ['root', 'read']
      yield {text, runs, helperType, reports: {make: '(effects)'}, expected: !!witness,
        input: witness?.input, path: witness ? path : null}
    }
  }
}

// Nested calls and scalar branches share a static row but execute different calls.
function* resultComposition() {
  for (const left of ['inc', 'read']) for (const right of ['inc', 'read']) {
    for (const invoke of [false, true]) {
      for (const [body, evaluate] of [
        ['(let h f (h (g x)))', (x, f, g) => f(g(x))],
        ['(let y (g x) (f y))', (x, f, g) => f(g(x))],
        ['(let unused (f x) (g x))', (x, f, g) => {
          f(x)
          return g(x)
        }],
        ['(let h (if (= x 0) f g) (h x))', (x, f, g) => (x === 0 ? f : g)(x)],
        ['(let h (match x (0 f) (_ g)) (h x))', (x, f, g) => (x === 0 ? f : g)(x)],
        ['(let h (match x (_ :when (= (f x) 7) g) (_ inc)) (h x))',
          (x, f, g) => f(x) === 7 ? g(x) : x + 1],
        ['(match (f x) (7 (g x)) (_ x))', (x, f, g) => f(x) === 7 ? g(x) : x],
        ['(let h (select f g (= x 0)) (h x))', (x, f, g) => (x === 0 ? f : g)(x)],
        ['(let h (do (g x) f) (h x))', (x, f, g) => {
          g(x)
          return f(x)
        }],
        ['(let h (let saved f saved) (h (g x)))', (x, f, g) => f(g(x))],
        [`(let/* [
          (saved f)
          (f g)
          (y (f x))]
          (saved y))`, (x, f, g) => f(g(x))],
        ['(f (g x))', (x, f, g) => f(g(x))],
        ['(+ (f x) (g x))', (x, f, g) => f(x) + g(x)],
        ['(if (= x 0) (f x) (g x))', (x, f, g) => x === 0 ? f(x) : g(x)],
        ['(if (= (f x) 7) (g x) x)', (x, f, g) => f(x) === 7 ? g(x) : x],
      ]) {
        const text = `(import/fn read "env" "read" [i32/T] i32/T)
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn compose [(f (-> i32/T i32/T)) (g (-> i32/T i32/T))] (-> i32/T i32/T)
  (lambda [x] ${body}))
(fn root [(x i32/T)] i32/T :effects []
  (let h (compose ${left} ${right}) ${invoke ? '(h x)' : 'x'}))`
        const runs = [0, 1, 6].map(input => {
          let calls = 0
          const target = name => x => {
            if (name === 'inc') return x + 1
            calls++
            return 7
          }
          const result = invoke ? evaluate(input, target(left), target(right)) : input
          return {input, calls, result}
        })
        const witness = runs.find(run => run.calls > 0)
        const type = '(-> (-> i32/T i32/T :effects [(row 0)]) (-> i32/T i32/T :effects [(row 1)]) ' +
          '(-> i32/T i32/T :effects [(row 0) (row 1)]) :effects [])'
        yield {text, replay: text.replace(' :effects []', ''), expected: !!witness, input: witness?.input, runs, path: witness ? ['root', 'read'] : null,
          queries: [['3 5', type]], reports: {compose: '(effects)'}}
      }
    }
  }
}

// Every callback runs on every invocation, including repeated calls to the same target.
function* resultSequences() {
  for (const left of ['local', 'read']) for (const right of ['local', 'read']) {
    for (const setup of [false, true]) for (const repeat of [false, true]) {
      const body = `(lambda [] (do (f) ${repeat ? '(f) ' : ''}(g)))`
      const init = setup ? `(do (tick) ${body})` : body
      const variants = [init, `(let/* [(saved ${init}) (alias saved)] alias)`]
      for (const make of variants) for (const [use, times] of [['0', 0], ['(h)', 1], ['(+ (h) (h))', 2], ['(invoke h)', 1]]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn both [(f (-> i32/T)) (g (-> i32/T))] (-> i32/T) ${make})
(fn invoke [(k (-> i32/T))] i32/T (k))
(fn root [] i32/T :effects [tick]
  (let/* [
    (via both)
    (_ (via read read))
    (h (via ${left} ${right}))]
    ${use}))`
        const calls = times * ((repeat ? 2 : 1) * Number(left === 'read') + Number(right === 'read'))
        const type = '(-> (-> i32/T :effects [(row 0)]) (-> i32/T :effects [(row 1)]) ' +
          `(-> i32/T :effects [(row 0) (row 1)]) :effects [${setup ? 'tick' : ''}])`
        const replay = text.replace(' :effects [tick]', '')
        yield {text, expected: calls > 0, replay, queries: [['4 5', type]],
          runs: [{calls, ticks: setup ? 2 : 0, result: times * (right === 'read' ? 7 : 3)}],
          slot: use === '(invoke h)' ? 'invoke' : 'direct'}
      }
    }
  }
}

// Constructing a choice runs setup but only invoking its result calls a callback.
function* resultChoices() {
  for (const left of ['local', 'read']) for (const right of ['local', 'read']) {
    for (const invoke of [false, true]) for (const setup of [false, true]) {
      const flag = setup ? '(do (tick) flag)' : 'flag'
      const yes = setup ? '(do (tick) (lambda [] (f)))' : '(lambda [] (f))'
      const no = setup ? '(let _ (tick) (lambda [] (g)))' : '(lambda [] (g))'
      const bind = name => setup ? `(do (tick) ${name})` : name
      const guard = setup ? '(= (tick) 11)' : 'true'
      for (const [strict, choice] of [
        [false, `(let h (match ${flag}
          (true :when ${guard} (return (lambda [] (f))))
          (true local)
          (false ${bind('g')}))
          (lambda [] (h)))`],
        [false, `(let h (match ${flag}
          (_ :when false (return local))
          (true ${bind('f')})
          (false ${bind('g')}))
          (lambda [] (h)))`],
        [false, `(do (match ${flag} (true ()) (false (return ${no}))) ${yes})`],
        [false, `(let h (if ${flag} (return ${yes}) ${bind('g')}) (lambda [] (h)))`],
        [false, `(let h (if ${flag} ${bind('f')} (return ${no})) (lambda [] (h)))`],
        [false, `(let/* [
          (saved f)
          (h (if ${flag} (return ${yes.replace('(f)', '(saved)')}) g))
          (f ${bind('h')})]
          (lambda [] (f)))`],
        [false, `(let h (if ${flag} ${yes} ${no}) h)`],
        [true, `(let h (select ${yes} ${no} ${flag}) h)`],
        [false, `(let h (match ${flag} (true :when ${guard} (lambda [] (f))) (_ ${no})) h)`],
        [false, `(let h (if ${flag} (return ${yes}) ${no}) h)`],
        [false, `(let h (match ${flag} (true (return ${yes})) (false ${no})) h)`],
        [false, `(let/* [
          (a (lambda [] (f)))
          (b (lambda [] (g)))
          (h (if ${flag} ${bind('a')} ${bind('b')}))
          (alias h)]
          alias)`],
        [false, `(let h (do (if ${flag} (return ${yes}) ()) ${no}) h)`],
        [false, `(let h (let _ (if ${flag} () (return ${no})) ${yes}) h)`],
        [false, `(do (if ${flag} (return ${yes}) ()) ${no})`],
        [false, `(do (if ${flag} () (return ${no})) ${yes})`],
        [false, `(if ${flag} (return ${yes}) (return ${no}))`],
        [false, `(match ${flag} (true (return ${yes})) (false ${no}))`],
        [false, `(if ${flag} ${yes} ${no})`],
        [true, `(select ${yes} ${no} ${flag})`],
        [false, `(match ${flag} (true ${yes}) (false ${no}))`],
      ]) {
        const text = `(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn local [] i32/T 3)
(fn choose [(flag bool/T) (f (-> i32/T)) (g (-> i32/T))] (-> i32/T) ${choice})
(fn root [(flag bool/T)] i32/T :effects [tick]
  (let h (choose flag ${left} ${right}) ${invoke ? '(h)' : '0'}))`
        const runs = [right, left].map((name, input) => {
          const calls = Number(invoke && name === 'read')
          return {input, calls, ticks: setup ? (strict ? 3 : 2) : 0, result: invoke ? 3 + 4 * calls : 0}
        })
        const expected = runs.some(run => run.calls > 0)
        const type = '(-> bool/T (-> i32/T :effects [(row 1)]) (-> i32/T :effects [(row 2)]) ' +
          `(-> i32/T :effects [(row 1) (row 2)]) :effects [${setup ? 'tick' : ''}])`
        yield {text, expected, runs, input: Number(left === 'read'), queries: [['4 5', type]],
          replay: expected ? text.replace(' :effects [tick]', '') : text}
      }
    }
  }
}

// Equal permissions do not imply identical results or identical arguments.
function* resultIdentity() {
  const prefix = `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn invoke [(g (-> i32/T))] i32/T (g))`
  for (const alias of [false, true]) for (const result of [true, false]) {
    const wrap = result
      ? '(fn/private wrap [(f (-> (-> i32/T)))] (-> (-> i32/T) :effects [(call f)]) (lambda [] read))'
      : '(fn/private wrap [(f (-> (-> i32/T) i32/T))] (-> (-> i32/T) i32/T :effects [(call f)]) (lambda [g] (f read)))'
    const make = result ? '(wrap safe)' : '(wrap invoke)'
    const call = name => result ? `(apply (apply ${name}))` : `(apply ${name} local)`
    const text = `${prefix}
${wrap}
(fn root [] i32/T :effects [] ${alias ? `(let h ${make} ${call('h')})` : call(make)})`
    yield {text, expected: true, unresolved: true, path: result ? ['root'] : ['root', 'invoke'], calls: 1, result: 7}
  }
}

// Check both bounds and replay a denied program with only the root bound removed.
function* pipelineBounds(program, path, runs) {
  const unbounded = program('')
  for (const allow of [false, true]) {
    const text = program(allow ? ' :effects [read]' : ' :effects []')
    const expected = path !== null && !allow
    yield {text, unbounded, expected, path, runs, replay: expected ? unbounded : text,
      input: runs.find(run => run.calls)?.input}
  }
}

// Model three ordered operations independently of how the two calls are spelled.
// The host records both the incoming value and a distinct tag for each operation.
function* pipelines() {
  const kinds = ['named', 'local', 'inline', 'discard']
  for (const first of kinds) for (const second of kinds) {
    for (let mask = 0; mask < 8; mask++) {
      const reads = i => Boolean(mask & (1 << i))
      const operation = (i, value) => reads(i) ? `(read ${value} ${i})` : `(* ${value} ${i + 2})`
      const declarations = ['(import/fn read "env" "read" [i32/T i32/T] i32/T)']
      const locals = []
      const stages = [first, second].map((kind, index) => {
        const slot = index + 1
        const name = 'stage' + slot
        if (kind === 'discard') return `(lambda [_] ${operation(slot, '37')})`
        const body = operation(slot, 'x')
        if (kind === 'inline') return `(lambda [x] ${body})`
        if (kind === 'named') declarations.push(`(fn ${name} [(x i32/T)] i32/T ${body})`)
        else locals.push(`(${name} (lambda [(x i32/T)] ${body}))`)
        return name
      })
      const runs = [-3, 5].map(input => {
        const steps = []
        let result = input
        for (let i = 0; i < 3; i++) {
          if ((i === 1 && first === 'discard') || (i === 2 && second === 'discard')) result = 37
          if (reads(i)) {
            steps.push([result, i])
            result += i + 1
          } else result *= i + 2
        }
        return {input, steps, calls: steps.length, result}
      })
      // Direct reads have a shorter path than named helpers and the outer call wins ties.
      const direct = reads(0) || (reads(1) && first !== 'named') || (reads(2) && second !== 'named')
      const via = direct ? [] : [reads(2) ? 'stage2' : 'stage1']
      const path = mask ? ['root', ...via, 'read'] : null
      const start = operation(0, 'input')
      const nested = stages.reduce((value, stage) =>
        stage.startsWith('(') ? `(apply ${stage} ${value})` : `(${stage} ${value})`, start)
      for (const expression of [`(|> ${start} ${stages.join(' ')})`, nested]) {
        const body = locals.length ? `(let/* [\n    ${locals.join('\n    ')}]\n    ${expression})` : expression
        const program = bound => [...declarations, `(fn root [(input i32/T)] i32/T${bound}\n  ${body})`].join('\n')
        yield* pipelineBounds(program, path, runs)
      }
    }
  }
}

// The incoming expression produces the callee before any written argument runs.
function* pipelineApply() {
  for (const unary of [false, true]) for (let mask = 0; mask < 8; mask++) {
    if (!unary && (mask & 2)) continue
    const read = (i, value) => mask & (1 << i) ? `(read ${value} ${i})` : value
    const start = read(0, 'input')
    const argument = unary ? ' ' + read(1, 'input') : ''
    const body = read(2, unary ? '(+ n x)' : 'n')
    const runs = [-3, 5].map(input => {
      const steps = []
      const evaluate = (i, n) => {
        if (!(mask & (1 << i))) return n
        steps.push([n, i])
        return n + i + 1
      }
      const n = evaluate(0, input)
      const result = evaluate(2, unary ? n + evaluate(1, input) : n)
      return {input, steps, calls: steps.length, result}
    })
    for (const expression of [
      `(|> ${start} make ${unary ? `(apply${argument})` : 'apply'})`,
      `(apply (make ${start})${argument})`,
    ]) {
      const program = bound => `(import/fn read "env" "read" [i32/T i32/T] i32/T)
(fn make [(n i32/T)] ${unary ? '(-> i32/T i32/T)' : '(-> i32/T)'}
  (lambda [${unary ? 'x' : ''}] ${body}))
(fn root [(input i32/T)] i32/T${bound}
  ${expression})`
      yield* pipelineBounds(program, mask ? ['root', 'read'] : null, runs)
    }
  }
}

// Exactly one of the error mapper, missing-value fallback and success stage runs.
function* pipelineExits() {
  for (let mask = 0; mask < 16; mask++) {
    const operation = (i, value) => mask & (1 << i) ? `(read ${value} ${i})` : value
    const mapper = `:map-error (lambda [x] ${operation(1, 'x')})`
    const missing = `:error ${operation(2, 'n')}`
    const success = `(lambda [x] ${operation(3, 'x')})`
    const runs = [0, 1, 2].map(input => {
      const steps = []
      let result = input
      if (mask & 1) {
        steps.push([input, 0])
        result++
      }
      if (mask & (2 << input)) {
        steps.push([result, input + 1])
        result += input + 2
      }
      return {input, steps, calls: steps.length, result: input === 2 ? result + 100 : result}
    })
    for (const expression of [
      `(|> value (try/result ${mapper}) (try/option ${missing}) ${success})`,
      `(apply ${success} (try/option (try/result value ${mapper}) ${missing}))`,
    ]) {
      const program = bound => `(import std/result)
(import std/option)
(import/fn read "env" "read" [i32/T i32/T] i32/T)
(fn unpack [(input i32/T)] (result/T i32/T i32/T)
  (let/* [
    (n ${operation(0, 'input')})
    (value (if (= input 0)
      (variant (result/T (option/T i32/T) i32/T) Err n)
      (variant _ Ok (if (= input 1) (variant _ None) (variant _ Some n)))))]
    (variant _ Ok ${expression})))
(fn root [(input i32/T)] i32/T${bound}
  (match (unpack input) ((Ok x) (+ x 100)) ((Err x) x)))`
      yield* pipelineBounds(program, mask ? ['root', 'unpack', 'read'] : null, runs)
    }
  }
}

const invokeResult = '(invoke search work (result-input-targets shape tag) (list/empty))'
const resultDependency = '(result-input-targets shape (get (get dep binding) tag))'

// Treating a reachable case as absent must expose a forbidden import.
function excludePayload(name) {
  const project = '(project-slots scope expected parts (get entry slots) partial)'
  return [`((Some entry) ${project})`,
    `((Some entry) (if (text/= (get expected name) "${name}") (array/for-each parts (lambda [child] (project scope child (variant _ Excluded)))) ${project}))`]
}

const specialization = '(signature/same-types (get view types) types)'
const forwardFailure = '(set view propagated (list/prepend (variant _ Propagate operand target mapper) (get view propagated)))'
const models = [
  [pipelineExits, 64, '(need operand (need (match fallback ((Some project) (apply project reason)) (_ reason)) rest))',
    '(need operand rest)', 'compiler/demand.dx'],
  [pipelineApply, 48, '(_ (need (get arg value) stack))', '(_ stack)', 'compiler/demand.dx'],
  [pipelines, 512, '(_ (need (get arg value) stack))', '(_ stack)', 'compiler/demand.dx'],
  [nestedPulls, 240, '(stores-input factory view types slot (list/empty))',
    '(match (input-use view slot) ((CapturedBy _ _) false) (_ (stores-input factory view types slot (list/empty))))'],
  [savedPulls, 160, '(stored-value scope bindings (get arg value) value)', 'value'],
  [delayedPayloads, 176, '(resume-value bindings scope next (stored-target scope bindings value))',
    '(resume-value bindings scope next (variant _ Some (variant _ Direct (single (variant _ Closure)))))'],
  [listFilter, 87, '((Predicate value) (variant _ Some value))',
    '((Predicate _) (variant _ Some false))'],
  [listPredicates, 24, '(same-case tag item)', '(! (same-case tag item))'],
  [listSearch, 32, '(branches bindings scope (array/literal _ yes no) stack)',
    '(branches bindings scope (array/literal _ yes) stack)'],
  [listFolds, 48, '(same-case tag item)', '(! (same-case tag item))'],
  [listSlices, 142, '(lambda [n] (< n limit))', '(lambda [n] (<= n limit))'],
  [listConcat, 78, '(= (get arg slot) (get slot value))', '(= (get arg slot) (get slot slot))'],
  [listReverse, 48, '(variant _ Direct (mapped-targets items actual))', '(variant _ Direct (list/empty))'],
  [listTails, 68, '(same-case tag item)', '(! (same-case tag item))'],
  [lazyPulls, 80, '(stored-target scope bindings (get item value))', '(variant _ Some (variant _ Direct (single (variant _ Closure))))'],
  [caseMappers, 216, '(same-case tag item)', '(! (same-case tag item))'],
  [matchedInputs, 160, '(same-case tag (get entry tag))', 'true'],
  [projectedInputs, 48, '(select-field shape key site (lambda [item] (same-field (get item field) key)))',
    '(select-field shape key site (lambda [item] (= (get (get item field) index) 0)))'],
  [aggregateInputs, 128, '(list/find actual (lambda [arg] (= (get arg slot) (get input slot))))',
    '(list/find actual (lambda [arg] (= (get arg slot) 0)))'],
  [nestedResults, 98, '(ref/same (get entry source) shape)',
    '(signature/same (get (get entry source) type) (get shape type))'],
  [recordUpdates, 32, '(if (get (get item field) mutable)', '(if false'],
  [recordResults, 256, '(new Field (get (array/get items i) field) child)',
    '(new Field (get (array/get items (- 1 i)) field) child)'],
  [caseResults, 48, '(new Callback i child)', '(new Callback (- 1 i) child)'],
  [chainedResults, 256, '(mapped-targets items actual)', '(list/empty)'],
  [savedPropagation, 96, '(instantiate-result result slots)', '(variant _ Some (variant _ Direct (list/empty)))'],
  [savedMappers, 96, '(variant _ Captured value bindings scope)', '(variant _ Closure)'],
  [libraryMappers, 48, '((Empty) (targets bindings scope (get arg value)))', '((Empty) (list/empty))'],
  [forwardedErrors, 48, '(variant _ Propagate operand target mapper)', '(variant _ Propagate operand target (variant _ None))'],
  [inlineMappers, 48, '(capture search work (variant _ Captured target bindings scope) target bindings scope args producer)', '()'],
  [mappedResults, 48, '(list/prepend (variant _ Propagate operand target mapper) (get view propagated))',
    '(list/prepend (variant _ Propagate operand target (variant _ None)) (get view propagated))'],
  [intermediateResults, 384, '(variant _ Direct (success-targets value))', '(variant _ Direct (list/empty))'],
  [splitPropagation, 192, '(ref/nullable (variant Parent Exits (specialize inner (get sig result)) (get (get call view) propagated) next))', 'next'],
  [splitResults, 320, ...excludePayload('Err')],
  [optionalSplit, 640, ...excludePayload('Some')],
  [savedSplit, 384, ...excludePayload('Ok')],
  [forwardedOptions, 480, '(set view propagated (list/prepend (variant _ Absence operand (variant _ None)) (get view propagated)))', '()'],
  [nativeSplit, 1344, '((:or (Function item types) (Native item types))',
    '((Native _ _) (list/empty)) ((Function item types)'],
  [nestedPropagation, 256, '(get (get call view) propagated) next', '(list/take (get (get call view) propagated) 1) next'],
  [dataFailures, 45, '(set view propagated (list/prepend (variant _ Propagate operand operand mapper) (get view propagated)))', '()'],
  [partialFailures, 15, '(Some {value (Aggregate {partial false content (Choices (Link {tag tag} (Empty)))})})',
    '(Some {value (Aggregate {content (Choices (Link {tag tag} (Empty)))})})'],
  [nestedDataFallbacks, 48, '(unwrap-data bindings scope value operand "Ok" stack)', '(unwrap-data bindings scope value operand "Err" stack)'],
  [dataFallbacks, 32, '(set view propagated (list/prepend (variant _ Absence operand reason) (get view propagated)))', '()'],
  [failureResults, 24, forwardFailure, '()'],
  [genericResults, 60, forwardFailure, '()'],
  [enumResults, 256, '(variant _ Direct (success-targets value))',
    '(variant _ Direct (list/empty))'],
  [propagatedResults, 256, '(variant _ Direct (success-targets value))',
    '(variant _ Direct (list/empty))'],
  [enumParameters, 512, '(same-callbacks (get entry args) actual)', 'true'],
  [capturedEnums, 512, '(forwarding-body uses closure params body)', '(with closure {op (variant _ Trap)})'],
  [deferredHelpers, 1536, '(variant _ Some argument)', '(variant _ Some (with argument {op (variant _ Trap)}))'],
  [capturedResults, 288, '(forwarding-body uses closure params body)', '(with closure {op (variant _ Trap)})'],
  [savedFallbacks, 24, '(descend bindings scope reason', '(descend bindings scope (with reason {op (variant _ Trap)})'],
  [raisedErrors, 72, '(array/of-vector early)', '(array/literal body/Arm (new body/Arm fallback (variant _ None) next (variant _ Source)))'],
  [optionFallbacks, 36, '(descend bindings scope reason', '(descend bindings scope (with reason {op (variant _ Trap)})'],
  [payloadResults, 288, '(project scope child (with-unknown (get slot value) partial))',
    '(project scope child (variant _ Direct (list/empty)))'],
  [optionalResults, 480, '(optional-callback (get expr type)) (targets bindings scope value)',
    '(optional-callback (get expr type)) (list/empty)'],
  [arrayClosures, 180, '(list/append (list/of-array items) pending)', '(list/prepend (array/get items 0) pending)'],
  [resultComposition, 120, '(row-targets aliases (list/prepend yes (list/prepend no rest)) out)',
    '(row-targets aliases (list/prepend yes rest) out)'],
  [resultSequences, 128, '(new body/Arm wildcard (variant _ None) target (variant _ Sequence))',
    '(new body/Arm wildcard (variant _ None) target (variant _ Source))'],
  [resultChoices, 336, '(array/of-vector continuing)',
    '(array/literal body/Arm (array/get (array/of-vector continuing) 0))'],
  [resultRows, 640, '(union items (list/map actual dependency))', 'items'],
  [resultIdentity, 4, '(list/map actual dependency)', 'actual'],
  [inlineFactories, 72, '(same-targets items other)', 'true'],
  [factoryInputs, 48, '(variant Parent Producers rest args prior stack)', '(variant Parent Producers (list/empty) args prior stack)'],
  [helperResults, 70, '(invoke search work calls actual indices)', '()'],
  [genericHelperRows, 60, '(invoke search work choices (list/empty))', '()'],
  [genericRows, 256, '(signature/same-types (get saved types) types)', 'true'],
  [rowChoices, 192, '(join out part)', '()'],
  [relayChoices, 96, '(union (targets bindings scope yes) (targets bindings scope no))',
    '(targets bindings scope yes)'],
  [inlineRelays, 60, '(ref/same saved expr)', 'false'],
  [relayRows, 96, '(invoke search work items actual (index-arguments scope args actual items))',
    '(match (get target op) ((Local _) ()) (_ (invoke search work items actual (index-arguments scope args actual items))))'],
  [mixedForwardRows, 256, invokeResult, '()'],
  [forwardRows, 72, '(invoke search work choices (list/empty))', '()'],
  [receiverRows, 96, '(list/find actual (lambda [arg] (= slot (get arg slot))))',
    '(list/find actual (lambda [arg] (= (- 1 slot) (get arg slot))))'],
  [aliasRows, 32, '(add-callback out (get arg slot) (variant _ Some (permitted-targets bound)))',
    '(add-callback out (get arg slot) (variant _ Some (variant _ Direct (single (variant _ Closure)))))'],
  [slotRows, 160, '(variant Target RowInput slot (signature/row-case bound slot))', '(variant Target RowInput 0 (signature/row-case bound slot))'],
  [mixedRows, 96, '(variant _ Captured value bindings scope)', '(variant _ Closure)'],
  [directHelperRows, 128, '(invoke search work choices (list/empty))', '()'],
  [fixedHelperRows, 192, '(new Callback slot (permitted-targets fixed))', '(new Callback slot (variant _ Direct (single (variant _ Closure))))'],
  [mixedHelperRows, 768, invokeResult, '()'],
  [caseHelperRows, 768, invokeResult, '()'],
  [resultHelperRows, 768, invokeResult, `(if (propagation/error-callback (get shape type)) () ${invokeResult})`],
  [optionalHelperRows, 384, '(optional-callback (get expr type)) (targets bindings scope value)',
    '(optional-callback (get expr type)) (list/empty)'],
  [aggregateRows, 96, '(join out extra)', '()'],
  [arrayRows, 96, '(join out extra)', '()'],
  [numericRows, 64, '(join out extra)', '()'],
  [packedRows, 160, '(join out extra)', '()'],
  [caughtCallbacks, 48, '(direct-payloads (list/of-array args))', 'true'],
  [caughtRecords, 160, '(direct-payloads (array/fold items rest (lambda [work item] (list/prepend (get item value) work))))',
    '(direct-payloads rest)'],
  [caughtCases, 64, '(direct-payloads (array/fold args rest (lambda [work value] (list/prepend value work))))',
    '(direct-payloads rest)'],
  [caughtOptionFields, 32, '(direct-payloads (list/prepend value rest))', '(direct-payloads rest)'],
  [conditionalThrows, 96, '(deliveries bindings scope (list/prepend no (list/prepend yes rest)) sent)',
    '(deliveries bindings scope (list/prepend yes rest) sent)'],
  [interruptedThrows, 12, '(direct-payloads (list/prepend test (list/empty)))', 'true'],
  [matchedThrows, 64, '(deliveries bindings scope (array/fold arms rest (lambda [work arm] (list/prepend (get arm body) work))) sent)',
    '(deliveries bindings scope (list/prepend (get (array/get arms 0) body) rest) sent)'],
  [throwingSubjects, 4, '(direct-payloads (list/prepend subject (list/empty)))', 'true'],
  [throwingGuards, 4, '(direct-payloads (list/prepend guard (list/empty)))', 'true'],
  [bindingThrows, 48, '(array/fold entries (list/prepend result rest) (lambda [work entry] (list/prepend (get entry value) work)))',
    '(list/prepend result rest)'],
  [sequenceThrows, 48, '(delivery-steps steps 0 rest)',
    '(list/prepend (array/get steps (- (array/length steps) 1)) rest)'],
  [taggedThrows, 128, '(vector/get sent (- count (+ j 1)))', '(vector/get sent 0)'],
  [projectedThrows, 64, '((Get receiver _ _) (direct-payloads (list/prepend receiver rest)))',
    '((Get receiver _ _) (direct-payloads rest))'],
  [indexedThrows, 80, '(direct-payloads (list/prepend receiver (list/prepend index rest)))',
    '(direct-payloads (list/prepend receiver rest))'],
  [initializedThrows, 48, '(direct-payloads (array/fold args rest (lambda [work value] (list/prepend value work))))',
    '(direct-payloads rest)'],
  [tryAggregates, 96, '(array/init (+ 1 (array/length handlers)) (lambda [i]', '(array/init 1 (lambda [i]'],
  [tryResults, 140, '(union items (targets bindings scope (get handler body)))', 'items'],
  [nullableCalls, 104, '(Primitive (:or "ref/nullable" "ref/require-non-null") (:array value))\n      (targets bindings scope value)',
    '(Primitive (:or "ref/nullable" "ref/require-non-null") (:array value)) (list/empty)'],
  [unusedOptions, 96, '(optional-callback (get expr type)) (targets bindings scope value)',
    '(optional-callback (get expr type)) (list/empty)'],
  [unusedData, 128, ':delay (variant _ Some delay)', ':delay (variant _ Some (lambda [_ _] true))'],
  [namedInputs, 160, ':delay (variant _ Some delay)', ':delay (variant _ Some (lambda [_ _] true))'],
  [captureCollisions, 108, '(same-callbacks (get entry args) actual)', 'true'],
  [ignoredInputs, 96, ':delay (variant _ Some delay)', ':delay (variant _ Some (lambda [_ _] true))'],
  [directChoices, 96, '(variant _ Captured value bindings scope)', '(variant _ Closure)'],
  [helperChoices, 72, '(invoke search work choices (list/empty))', '()'],
  [localRows, 96, '(list/any items delayed-helper)',
    '(if (list/any items delayed-helper) (return (add-callback out (get arg slot) (variant _ Some (variant _ Direct (single (variant _ Closure)))))) false)'],
  [lambdaRows, 72, '(same-callbacks (get entry args) actual)', 'true'],
  [helperRows, 198, '(targets bindings scope value))\n        (try/result (proof-inputs',
    '(if (> (array/length slots) 0) (list/empty) (targets bindings scope value)))\n        (try/result (proof-inputs'],
  [openRows, 256, '(array/all (get result imports) (lambda [decl] (permits allowed decl)))',
    '(or (> (array/length (get result slots)) 0) (array/all (get result imports) (lambda [decl] (permits allowed decl))))'],
  [substitutions, 64, '(join out extra)', '()'],
  [pairedProducers, 192, '(new Contract "Ok" ok) (new Contract "Err" err)', '(new Contract "Ok" ok)'],
  [resultProducers, 128, '(errors (if (text/= tag "Err")', '(errors (if false'],
  [optionalProducers, 432, '(apply verify value (variant _ None))',
    '(variant (result/T unit/T signature/Error) Ok ())'],
  [nativeProducers, 288, '(apply verify value (variant _ None))',
    '(variant (result/T unit/T signature/Error) Ok ())'],
  [producers, 288, '(apply verify value (variant _ None))',
    '(variant (result/T unit/T signature/Error) Ok ())'],
  [constructorAliases, 192, '(vector/push pending (argument-proof (get arg value) param))',
    '(match (get (get param token) value) ((Symbol "alias") ()) (_ (vector/push pending (argument-proof (get arg value) param))))'],
  [resultPayloads, 192, '(if (variant/bounded item i)\n                    (vector/push pending',
    '(if false\n                    (vector/push pending'],
  [payloadBounds, 448, '(if (variant/bounded item i)\n                    (vector/push pending',
    '(if false\n                    (vector/push pending'],
  [pairedStorage, 80, '(field-proof pending field value)', '()'],
  [optionalResultStorage, 80, '(optional-result-targets shape name)', '(list/empty)'],
  [resultWrites, 144, '(field-proof pending field value)', '()'],
  [fieldWrites, 336, '(field-proof pending field value)', '()'],
  [optionalFields, 576, '(field-proof pending (get input field) (get input value))', '()'],
  [storageSetup, 210, '(variant _ Visit (get arm body) ordinary\n          (match (get arm guard) ((Some guard) (need guard stack)) (_ stack)))',
    '(variant _ Visit (get arm body) ordinary stack)', 'compiler/demand.dx'],
  [resultFields, 288, '(field-proof pending (get input field) (get input value))', '()'],
  [fieldBounds, 288, '(field-proof pending (get input field) (get input value))', '()'],
  [resultBounds, 144, '(vector/push pending (argument-proof (get arg value) param))', '()'],
  [nestedBounds, 120, '(vector/push pending (argument-proof (get arg value) param))', '()'],
  [nullableBounds, 192, '(vector/push pending (argument-proof (get arg value) param))', '()'],
  [optionalBounds, 576, '(vector/push pending (argument-proof (get arg value) param))',
    '(match (get param presence) ((CaseDefault _ _ _) ()) (_ (vector/push pending (argument-proof (get arg value) param))))'],
  [native, 144, '((:or (Function item types) (Native item types))',
    '((Native _ _) (single (variant _ Closure)))\n    ((Function item types)'],
  [permissions, 108, '(if (permits imports item) (variant _ Ok ())',
    '(if (or (> (array/length imports) 0) (permits imports item)) (variant _ Ok ())'],
  [eager, 144, '(union (targets bindings scope yes) (targets bindings scope no))',
    '(targets bindings scope yes)'],
  [selection, 144, '(union (targets bindings scope yes) (targets bindings scope no))',
    '(targets bindings scope yes)'],
  [higher, 48, '(vector/push pending (argument-proof (get arg value) param))',
    '(match (get (get param token) value) ((Symbol "k") ()) (_ (vector/push pending (argument-proof (get arg value) param))))'],
  [aliases, 64, '((Some param) (vector/push pending (argument-proof',
    '((Some param) :when (= (get arg slot) 0) (vector/push pending (argument-proof'],
  [contracts, 48, '(vector/push pending (argument-proof (get arg value) param))', '()'],
  [returns, 49, '((:or (Get _ _ _) (Primitive "array/get" (:array _ _)) (Call _ _) (TryResult _ _ _) (TryOption _ _ _))',
    '((Call _ _) (single (variant _ Closure)))\n    ((:or (Get _ _ _) (Primitive "array/get" (:array _ _)) (TryResult _ _ _) (TryOption _ _ _))'],
  [inferredFields, 256, '(same-field (get item field) field)', 'true'],
  [delayedFields, 64, '(return (case-grant ctx type tag (variant _ Direct (single (variant _ Projected binder path tag)))))', '()'],
  [resultFieldCases, 960, '(return (case-grant ctx type tag (variant _ Direct (single (variant _ Projected binder path tag)))))', '()'],
  [resultFieldPaths, 240, '(list/append shared extras)', 'shared'],
  [paths, 128, '(same-field (get x field) (get y field))',
    '(match (get x value) ((Aggregate _) true) (_ (same-field (get x field) (get y field))))'],
  [projections, 256, '(and (same-field (get x field) (get y field))\n          (same-known (get x value) (get y value) seen))',
    '(same-field (get x field) (get y field))'],
  [partial, 17, '(bool/= (get left partial) (get right partial))', 'true'],
  [whole, 128, '(merge-known prior value seen)',
    '(match prior ((Aggregate _) (variant _ Some prior)) (_ (merge-known prior value seen)))'],
  [tags, 192, '(list/append shared extras)', 'shared'],
  [arms, 256, '(array/map selected (lambda [arm] (get arm body)))', '(array/literal _ (get (array/get selected 0) body))'],
  [branches, 256, '(union first second)', 'first'],
  [payloads, 130, '(same-case item other)', 'true'],
  [alternatives, 129, '(iter/range 0 (array/length choices))', '(iter/range 0 1)'],
  [patterns, 128, '(same-field (get entry field) (get member field))',
    '(! (same-field (get entry field) (get member field)))'],
  [wrappers, 64, '(same-callbacks (get entry args) args)', 'true'],
  [factories, 40, '(! (array/get early 0))', 'true'],
  [indexedGrants, 48, '(new Run (- i 1) unknown)', '(new Run (- i 1) (single target))'],
  [indexedInputs, 128, '(array/lower-bound-by items (if (< i 0) 2147483647 i)', '(array/lower-bound-by items (+ i 1)'],
  [indexAliases, 144, '(bind-index scope token i)', '(bind-index scope token 0)'],
  [helperIndices, 144, '(same-indices (get known indices) indices)', 'true'],
  [indexChoices, 192, '(union (targets bindings scope yes) (targets bindings scope no))',
    '(targets bindings scope yes)'],
  [lambdaIndices, 144, '(same-indices indices (get entry indices))', 'true'],
  [safeLookup, 288, '(same-indices (get entry indices) indices)', 'true'],
  [repeatedCallbacks, 156, '(new Run last (element-targets bindings scope item))', '(new Run last (list/empty))'],
  [immutableCallbacks, 432, '(array/fold items ((list/empty Target)) (lambda [all run] (union all (get run targets))))', '(get (array/get items 0) targets)'],
  [fields, 144, '(same-field (get item field) field)', 'true'],
  [computedReceivers, 72, '(do (vector/push out field) (row-targets aliases rest out))', '(row-targets aliases rest out)'],
  [mutable, 80, '(if (get (get item field) mutable)', '(if false'],
  [nested, 128, '(ref/same left right)', 'true'],
  [records, 128, '(same-field (get x field) (get y field))', 'true'],
  [eventRows, 360, '(join out extra)', '()'],
  [alternativeEnumArms, 320, '(vector/push out choice)', '(vector/push out (array/get choices 0))'],
  [armPrefixes, 240, '(_ (apply visit i arm)))', '(_ (return (apply visit i arm))))'],
  [splitArms, 144, '(array/set live i true)', '(if (ends-branch (get arm body)) () (array/set live i true))'],
  [coveredCases, 384, '(list/fold (list/reverse cases) empty', '(list/fold (list/tail (list/reverse cases)) empty'],
  [remainingCases, 320, '(variant _ Choices subset)', '(variant _ Choices (list/take subset 1))'],
  [catchAllGuards, 256, '(array/set live resume true)', '()'],
  [rejectedGuards, 320, '((Some {op (Bool false)}) (variant _ Some false))',
    '((Some condition) :when (! (option/value-or (constant-boolean condition) true)) (variant _ Some false))'],
  [setupGuards, 352, '(option/value-or (constant-boolean condition) false)',
    '(option/value-or (constant-boolean condition) true)'],
  [unknownGuards, 96, '((Some {op (Bool false)}) (variant _ Some false))', '((Some _) (variant _ Some false))'],
  [literalGuards, 326, '((Some {op (Bool false)}) (variant _ Some false))', '((Some {op (Bool false)}) (variant _ Some true))'],
  [recordArms, 320, '(match (nested-case (get field value) part)', '(match (variant (option/T bool/T) Some true)'],
  [aliasedEnumArms, 320, '((Alias child _) (nested-case value child))', '((Alias _ _) (variant _ Some true))'],
  [dispatchedEnumArms, 80, '(same-callbacks (get entry args) actual)', 'true'],
  [delayedEnumArms, 160, '(forwarding-body uses closure params body)', '(with closure {op (variant _ Trap)})'],
  [orderedAlternatives, 270, '(match-choices source choices (+ i 1) true kept)', '(variant _ Some true)'],
  [partialPatterns, 144, '((None) (if certain (variant _ Some true) (variant _ None)))', '((None) (variant _ Some true))'],
  [nestedCases, 256, '((Some true) (match cases ((Link _ (Empty)) (variant _ Some true)) (_ (variant _ None))))',
    '((Some true) (variant _ Some true))'],
  [nestedEnumArms, 80, '(match (nested-case (get entry value) part)', '(match (variant (option/T bool/T) Some true)'],
  [nestedFallbackRows, 160, '((Some false) ())\n          ((Some true) (return (apply visit i arm)))',
    '((Some _) (return (apply visit i arm)))'],
  [delayedResultRows, 320, '(optional-result-targets shape tag)', '(list/empty)'],
  [omittedResultRows, 160, '(supplied-option bindings scope value "Some" (array/literal _ child) stack)',
    '(supplied-option bindings scope value "None" (array/literal _) stack)'],
  [nestedOptions, 72, '(optional-callback (get expr type)) (targets bindings scope value)',
    '(optional-callback (get expr type)) (list/empty)'],
  [nullableRows, 84, '(Present inner) :when (optional-callback (get part type)) (project scope inner source)',
    '(Present inner) :when (optional-callback (get part type)) (project scope inner (variant _ Direct (list/empty)))'],
  [optionalRows, 252, '(optional-callback (get expr type)) (targets bindings scope value)',
    '(optional-callback (get expr type)) (list/empty)'],
  [optional, 144, '(optional-callback (get expr type)) (targets bindings scope value)',
    '(optional-callback (get expr type)) (list/empty)'],
  [forwarding, 2048, '(and (= (get x slot) (get y slot)) (same-known (get x value) (get y value) seen))',
    '(same-known (get x value) (get y value) seen)'],
  [callbacks, 784, '(same-callbacks (get known callbacks) args)', 'true'],
  [methods, 786, '(signature/same-types (get (get known origin) types) (get origin types))', 'true'],
  [derived, 112, '(same-method (get known derived) derived)', 'true'],
  [choices, 324, '(union (targets bindings scope yes) (targets bindings scope no))',
    '(targets bindings scope yes)'],
  [matches, 108, '(union items (targets bindings scope (get arm body)))',
    '(match (get arm guard) ((Some _) items) (_ (union items (targets bindings scope (get arm body)))))'],
  [allowances, 64, '(permits (get prior imports) item)', 'true'],
  [mixedResultInputs, 960, '(vector/push pending (argument-proof (get arg value) param))', '()'],
  [independentResults, 160, '(result-targets grant args)',
    '(if (text/= name "Err") (variant Known Direct (list/empty)) (result-targets grant args))'],
  [optionalDelegation, 320, '(result-targets grant args)',
    '(if (function/option-result type) (variant Known Direct (list/empty)) (result-targets grant args))'],
  [delegatedResults, 80, '(result-targets grant args)', '(variant Known Direct (list/empty))'],
  [caseCalls, 672, '(text/= name tag) allowed', 'true allowed'],
  [returnedCases, 56, resultDependency, '(list/empty)'],
  [distinctRows, 56, '(text/= name tag) allowed', 'true allowed'],
  [pairedRows, 576, '(union (case-targets value "Ok") (case-targets value "Err"))', '(case-targets value "Err")'],
  [namedResultRows, 384, resultDependency, `(if (propagation/error-callback (get shape type)) (list/empty) ${resultDependency})`],
  [namedRows, 72, '(same-target item target)',
    '(match target ((Delegated _) true) (_ (same-target item target)))'],
  [delegation, 144, '(same-target item target)',
    '(match target ((Delegated _) true) (_ (same-target item target)))'],
  [defaults, 36, '(body/default-record (get item decl) receiver fields)',
    '(body/default-record (get item decl) receiver (array/literal record/Field))'],
]

const requested = new Set(model)
const chosen = models.filter(([source]) => !requested.size || requested.has(source.name))
if (requested.size && chosen.length !== requested.size) {
  const unknown = [...requested].filter(name => !chosen.some(([source]) => source.name === name))
  throw new Error('Unknown effect model ' + unknown.join(', ') + '. Expected --model ' + models.map(([source]) => source.name).join('|'))
}

// A checker refactor can leave a mutation stale even when all programs still pass.
const effectFile = 'compiler/effect.dx'
const originals = new Map([effectFile, 'compiler/demand.dx'].map(file => [file, readFileSync(file, 'utf8')]))
const original = originals.get(effectFile)
const reporting = '(record-finding report work kind (array/literal _ module field))'
const shapeKey = '(i32/^ mixed (i32/>>> mixed 16))'
const collisionModels = new Set([partial, payloads])
const staleSites = []
function checkSite(name, file, before) {
  const count = originals.get(file).split(before).length - 1
  if (count !== 1) staleSites.push(`${name} in ${file} matched ${count} sites for ${before}`)
}
for (const [source, , before, , file = effectFile] of models) checkSite(source.name, file, before)
checkSite('reporting', effectFile, reporting)
checkSite('shape key', effectFile, shapeKey)
checkSite('genericResults', effectFile, specialization)
if (staleSites.length) throw new Error('Expected one match for each mutation site\n' + staleSites.join('\n'))

const fixtures = {}
const work = mkdtempSync(join(tmpdir(), 'dx effects '))
// A model keeps its own source path across checks, replays and mutation comparisons.
const inputs = new Map(chosen.map(([source]) => [source, join(work, source.name + '.dx')]))

// Each worker can start isolated sessions for the declared model files in this directory.
const batch = ['--', '--batch', ...Array.from(inputs.values(), file => basename(file))]

async function withSession(command, file, worker, run) {
  const layout = sourceLayout(file)
  const session = worker?.session ?? compilerSession(compilerArgs(command, layout, 'session', worker ? batch : []))
  if (worker?.session) assert.deepEqual(await session.request('entry ' + layout.file), {ok: true}, file)
  else if (worker) worker.session = session
  async function request(line, evidence) {
    const reply = await session.request(line, evidence && (raw => evidence.replies.push(raw)))
    if (worker?.firstReply) {
      worker.firstReply()
      worker.firstReply = null
    }
    if (reply.diagnostic) reply.diagnostic = sourceDiagnostic(reply.diagnostic, layout)
    return reply
  }
  try {
    return await run(request)
  } finally {
    if (!worker) await session.finish()
  }
}

// Execute unbounded programs so rejected cases also have a runtime oracle.
function executeProgram(reply, {text, sameAsPrevious, calls, result, runs = [{calls, result}]}, runtime) {
  assert.equal(reply.ok, true, text + '\n' + reply.diagnostic)
  let reads = 0, ticks = 0
  const bytes = Buffer.from(reply.wasm, 'base64')
  if (sameAsPrevious) assert.ok(bytes.equals(runtime.previous), 'Equivalent programs emitted different Wasm bytes\n' + text)
  runtime.previous = bytes
  runtime.evidence?.modules.push(bytes)
  const module = new WebAssembly.Module(bytes)
  let inputs, steps
  const instance = new WebAssembly.Instance(module, {env: {read(value, item) {
    reads++
    if (steps) {
      steps.push([value, item])
      return value + item + 1
    }
    inputs?.push(value)
    return 7
  }, tick() {
    ticks++
    return 11
  }}})
  assert.ok(runs.length > 0, text)
  for (const run of runs) {
    reads = ticks = 0
    inputs = run.readInputs ? [] : undefined
    steps = run.steps ? [] : undefined
    const value = run.execute ? run.execute(instance.exports) : instance.exports.root(run.input)
    assert.equal(value, run.result, text)
    assert.equal(reads, run.calls, text)
    if (inputs) assert.deepEqual(inputs, run.readInputs, text)
    if (steps) assert.deepEqual(steps, run.steps, text)
    assert.equal(ticks, run.ticks ?? 0, text)
    runtime.executions++
  }
  runtime.modules++
}

async function verify(command, source, count, {mutation, evidence, worker, execute} = {}) {
  const file = inputs.get(source)
  const runtime = execute && {modules: 0, executions: 0, evidence}
  let accepted = 0, denied = 0
  const layout = mutation === 'bound' && sourceLayout(file)
  const checker = layout && command()
  if (checker) return run()
  return withSession(command, file, worker, run)

  async function run(request) {
    const cases = source === callbacks || source === methods ? recursiveCases(source) : source()
    for (const sample of cases) {
      const {text, expected, path, unresolved, report, reports, unbounded, helperType, reasons, type, queries, replay, slot = 'f', input = 0, denied: forbidden = ['read'], bound, via: route} = sample
      // Keep related requests together so the session can reuse its last checked source.
      let current
      function select(program) {
        assert.equal(typeof program, 'string')
        if (program !== current) writeFileSync(file, program)
        current = program
      }
      if ((path !== undefined || report !== undefined) && mutation !== 'bound') {
        select(unbounded ?? text.replace(' :effects []', ''))
        const answer = await request('effects root')
        const finding = unresolved ? 'unresolved "indirect call"' : 'import/fn "env" "read"'
        const effects = path
          ? `(effects\n  (${finding} (path ${path.map(name => JSON.stringify(name)).join(' ')})))`
          : '(effects)'
        if (mutation === 'report' && path) {
          assert.deepEqual(answer, {ok: true, effects: '(effects)'}, text)
          console.log('Mutation hid a reachable import from the report:\n' + text)
          return
        }
        assert.deepEqual(answer, {ok: true, effects: report ?? effects}, text)
        if (helperType) {
          assert.deepEqual(await request('type 3 5'), {ok: true, type: helperType}, text)
        }
        if (reports) {
          for (const [name, report] of Object.entries(reports)) {
            assert.deepEqual(await request('effects ' + name), {ok: true, effects: report}, text)
          }
        }
      }
      if ((queries || source === openRows || source === rowChoices) && !mutation) {
        select(replay)
        for (const [position, answer] of queries ?? [['5 5', type]]) {
          assert.deepEqual(await request('type ' + position, evidence), {ok: true, type: answer}, text)
        }
      }
      if (runtime) {
        select(replay ?? text.replace(' :effects []', ''))
        executeProgram(await request('module'), sample, runtime)
      }
      const files = checker && {...fixtures, [layout.file]: text}
      if (!checker) select(text)
      const {ok, diagnostic: message} = checker ? checker.check(files, layout.file) : await request('check', evidence)
      const diagnostic = checker && message ? sourceDiagnostic(message, layout) : message
      if (ok) {
        if (checker && expected) {
          // Emit the witness in an independent instance of the same mutated compiler.
          const {bytes, error} = command().compile(files, layout.file)
          assert.equal(error, undefined, text + '\n' + error)
          // Stop at the first disallowed host call, even if the program would recurse forever.
          const reached = new Error('Reached a disallowed import')
          const module = new WebAssembly.Module(bytes)
          const env = Object.fromEntries(WebAssembly.Module.imports(module).map(({name}) =>
            [name, () => {
              if (forbidden.includes(name)) throw reached
              return 0
            }]))
          const instance = new WebAssembly.Instance(module, {env})
          assert.throws(() => instance.exports.root(input), error => error === reached,
            `${source.name} expected root(${input}) to reach one of ${forbidden.join(', ')}\n${text}`)
          console.log('Mutation accepted and executed a reachable import:\n' + text)
          return
        }
        accepted++
      } else {
        const producer = source === producers || source === nativeProducers || source === optionalProducers || source === resultProducers || source === pairedProducers
        const field = source === fieldBounds || source === optionalFields || source === fieldWrites || source === resultFields ||
          source === resultWrites || (source === nullableBounds && slot === 'run')
        if (source === indexedGrants || ((source === distinctRows || source === returnedCases || source === caseCalls) && !bound)) {
          assert.ok(diagnostic.endsWith(`cannot verify :effects [${slot}]: helper -> indirect call`), text + '\n' + diagnostic)
        } else if (source === relayRows && slot === 'forwarder') {
          assert.ok(diagnostic.includes('callback input 0.0 must accept'), text + '\n' + diagnostic)
        } else if ((source === resultFieldCases || source === delayedFields) && slot) {
          assert.ok(diagnostic.endsWith(`cannot verify :effects [${slot}]: helper -> indirect call`), text + '\n' + diagnostic)
        } else if (source === mixedForwardRows && slot) {
          const label = slot === 'alias' ? 'alias receiver' : 'callback'
          assert.ok(diagnostic.includes(label + ' input 0.0 must accept'), text + '\n' + diagnostic)
        } else if (source === forwardRows && slot === 'alias') {
          assert.ok(diagnostic.includes('alias receiver input 0 must accept'), text + '\n' + diagnostic)
        } else if ((source === relayRows || source === receiverRows || source === forwardRows) && slot === 'receiver') {
          assert.ok(diagnostic.endsWith('passed to a matching helper parameter'), text + '\n' + diagnostic)
        } else if (source === slotRows) {
          if (forbidden.length) {
            const [name] = forbidden
            assert.ok(diagnostic.endsWith(`use -> ${name} -> env.${name}`), text + '\n' + diagnostic)
          } else {
            assert.ok(diagnostic.includes("callback argument 'k' exceeds its permitted effects"), text + '\n' + diagnostic)
            assert.ok(diagnostic.endsWith(' -> indirect call'), text + '\n' + diagnostic)
          }
        } else if (source === lambdaRows) {
          assert.ok(diagnostic.includes("callback argument 'k' exceeds its permitted effects"), text + '\n' + diagnostic)
          assert.ok(diagnostic.endsWith('root -> tick -> env.tick'), text + '\n' + diagnostic)
        } else if (source === helperRows) {
          const suffix = forbidden.includes('read') ? 'use -> read -> env.read' : 'root -> helper -> tick -> env.tick'
          assert.ok(diagnostic.endsWith(suffix), text + '\n' + diagnostic)
        } else if (source === pairedStorage || source === optionalResultStorage) {
          const [name] = forbidden
          const prefix = `${slot} exceeds its permitted effects: cannot verify :effects [${bound[0]}]: root -> `
          assert.ok(diagnostic.endsWith(prefix + `store/${name} -> env.${name}`), text + '\n' + diagnostic)
        } else if (source === mixedResultInputs && slot === 'task') {
          const reason = bound.length ? 'exceeds its permitted effects' : 'must be host-independent'
          assert.ok(diagnostic.endsWith(`callback argument 'task' ${reason}: cannot verify :effects [${bound.join(' ')}]: root -> read -> env.read`),
            text + '\n' + diagnostic)
        } else if (producer || field || source === constructorAliases || source === payloadBounds || source === resultPayloads ||
          source === permissions || source === native || source === optionalBounds || source === nullableBounds || source === nestedBounds || source === resultBounds) {
          const reason = bound.length ? 'exceeds its permitted effects' : 'must be host-independent'
          const label = source === constructorAliases ? "callback argument 'alias'"
            : source === payloadBounds || source === resultPayloads ? `callback payload 'Run[${slot}]'`
            : field ? "callback field 'run'" : "callback argument 'f'"
          const prefix = producer
            ? `returned callback ${reason}: cannot verify :effects [${bound.join(' ')}]: make -> `
            : `${label} ${reason}: cannot verify :effects [${bound.join(' ')}]: root -> `
          assert.ok(forbidden.some(name => diagnostic.endsWith(prefix + (source === resultProducers ? 'factory/' : '') + name + ' -> env.' + name)), text + '\n' + diagnostic)
        } else if (source === contracts || source === aliases || source === higher) {
          assert.ok(diagnostic.includes(`callback argument '${slot}' must be host-independent`), text + '\n' + diagnostic)
          assert.ok(diagnostic.endsWith(source === higher ? 'pass -> read -> env.read' : 'root -> read -> env.read'), text + '\n' + diagnostic)
        } else if (path) {
          const reason = unresolved ? 'indirect call' : 'env.read'
          assert.ok(diagnostic.endsWith('cannot verify :effects []: ' + [...path, reason].join(' -> ')),
            text + '\n' + diagnostic)
        } else if (source === resultSequences || source === optionalResults || source === optionFallbacks || source === raisedErrors || source === payloadResults || source === propagatedResults) {
          const via = slot === 'invoke' || slot === 'relay' ? `${slot} -> ` : ''
          assert.ok(diagnostic.endsWith(`cannot verify :effects [tick]: root -> ${via}read -> env.read`), text + '\n' + diagnostic)
        } else if (source === nestedPropagation || source === splitPropagation || source === splitResults || source === optionalSplit || source === nativeSplit || source === resultChoices || source === enumResults || source === deferredHelpers || source === capturedResults || source === capturedEnums || source === enumParameters) {
          assert.ok(diagnostic.endsWith("cannot verify :effects [tick]: root -> read -> env.read"), text + "\n" + diagnostic)
        } else if (source === openRows || source === rowChoices) {
          const fixed = source === rowChoices ? ' tick' : ''
          assert.ok(diagnostic.endsWith(`cannot verify :effects [(call x) (call y)${fixed}]: outer -> inner -> read -> env.read`),
            text + '\n' + diagnostic)
        } else if (source === substitutions) {
          const prefix = `cannot verify :effects [${bound.join(' ')}]: root -> pass -> helper -> `
          assert.ok(reasons.some(reason => diagnostic.endsWith(prefix + reason)), text + '\n' + diagnostic)
        } else if (bound) {
          const helper = source === genericRows ? 'invoke' : 'helper'
          const via = route ?? ((source === namedResultRows || source === pairedRows || source === returnedCases || source === caseCalls) && slot === 'returned' ? '' : helper + ' -> ')
          const prefix = `cannot verify :effects [${bound.join(' ')}]: root -> ${via}`
          assert.ok(forbidden.some(name => diagnostic.endsWith(prefix + name + ' -> env.' + name)),
            text + '\n' + diagnostic)
        } else {
          assert.match(diagnostic, /cannot verify :effects \[\]: root -> .* -> read -> env\.read/, text + '\n' + diagnostic)
        }
        denied++
      }
      assert.equal(ok, !expected, text + '\n' + (diagnostic ?? 'unexpected acceptance'))
    }
    assert.ok(!mutation, `${source.name} ${mutation} mutation escaped detection`)
    assert.equal(accepted + denied, count)
    console.log(`Host effect model (${source.name}) agreed on ${accepted} accepted and ${denied} rejected programs`)
    if (runtime) {
      assert.equal(runtime.modules, count)
      console.log(`Matched results and host calls in ${count} Wasm modules over ${runtime.executions} executions (${source.name})`)
      return runtime.executions
    }
  }
}

async function checkModels(models, run) {
  // Start larger models first and keep each model's request sequence intact.
  const queue = models.slice().sort((a, b) => a[1] - b[1])
  // Let the first real request populate Wasmtime's code cache before starting sibling sessions.
  const workerCount = Math.min(concurrency, models.length)
  const ready = workerCount > 1 ? Promise.withResolvers() : null
  async function worker(index) {
    const active = {}
    if (ready) {
      if (index) await ready.promise
      else active.firstReply = ready.resolve
    }
    try {
      while (queue.length) {
        const [source, count] = queue.pop()
        await run(source, count, active)
      }
    } catch (error) {
      queue.length = 0
      throw error
    } finally {
      // A failure before the first reply must also release the waiting workers.
      active.firstReply?.()
      await active.session?.finish()
    }
  }
  const workers = Array.from({length: workerCount}, (_, index) => worker(index))
  // Drain active sessions before the shared compiler and temporary inputs are removed.
  const results = await Promise.allSettled(workers)
  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Effect checks failed')
}

// Each revision changes one source while sharing the unchanged syntax of the compiler.
function snapshotBuilder(path) {
  const standard = moduleSnapshot('std')
  const seed = new WebAssembly.Module(readFileSync(path))
  const host = createCompiler(seed, standard)
  const sources = moduleSnapshot('compiler')
  for (const [file, content] of originals) assert.equal(sources[file], content)
  const baseline = host.snapshot(sources)
  return {
    command(source, output) {
      const input = source === original ? baseline : baseline.withChanges(effectFile, [{text: source}])
      const result = input.buildCommand('compiler/lookup.dx')
      if (result.error) throw new Error(result.error)
      writeFileSync(output, result.bytes, {flag: 'wx'})
    },
    mutants(edits) {
      // Recheck available memory after collecting the full baseline and comparison evidence.
      const limit = jobs === undefined ? bootstrapJobs(undefined, concurrency) : concurrency
      return runMutants(baseline, {seed, standard, sources}, edits, limit, async (module, members) => {
        assert.deepEqual(WebAssembly.Module.imports(module), [])
        const create = () => createCompiler(module, standard)
        for (const [source, count] of members) await verify(create, source, count, {mutation: 'bound'})
      })
    },
  }
}

// Bootstrap once from the selected command and reuse the compiler for every mutation.
// A copied lookup.dx would lose the bootstrap heap settings tied to the checkout.
function mutationBuilder(command) {
  const path = join(work, 'adapter.wasm')
  execFileSync('./dx', ['build', '--compiler', command, '--module', 'compiler/adapter.dx', '-o', path])
  return snapshotBuilder(path)
}

try {
  if ([resultFields, resultWrites, resultPayloads, pairedStorage, optionalResultStorage].some(model => inputs.has(model))) {
    writeFileSync(join(work, 'store.dx'), [...resultStorageLibrary()].join('\n'), {flag: 'wx'})
  }
  if (inputs.has(resultProducers)) writeFileSync(join(work, 'factory.dx'), [...factoryLibrary()].join('\n'), {flag: 'wx'})
  if (inputs.has(resultBounds)) writeFileSync(join(work, 'task.dx'), [...resultLibrary()].join('\n'), {flag: 'wx'})
  if (inputs.has(nestedBounds)) writeFileSync(join(work, 'guard.dx'), [...guardLibrary()].join('\n'), {flag: 'wx'})
  if (inputs.has(nestedOptions)) writeFileSync(join(work, 'nested-hook.dx'),
    [...nestedLibrary()].join('\n'), {flag: 'wx'})
  if (inputs.has(packedRows) || inputs.has(numericRows) || inputs.has(arrayRows) || inputs.has(aggregateRows) || inputs.has(unusedData)) writeFileSync(join(work, 'data.dx'), `(type/alias (Batch A) (array/T (immutable-array/T A)))
(struct (Point A) [(x A)])
(enum (Event A) (Move (Point A)))
(fn (through A) [(x A) (f (-> A A))] A (f x))
(fn (skip A) [(x A) (f (-> A A))] A x)`, {flag: 'wx'})
  // Only the fixed model libraries, never another model's current entry, are visible to a mutant.
  if (mutate) {
    for (const [file, text] of Object.entries(moduleSnapshot(work))) fixtures[basename(file)] = text
  }
  for (const file of inputs.values()) writeFileSync(file, '(fn init [] i32/T 0)', {flag: 'wx'})
  const build = adapter && snapshotBuilder(adapter)
  const configured = process.env.DX_COMPILER
  if (!build && compiler === undefined && configured && !isAbsolute(configured)) {
    throw new Error('DX_COMPILER must be an absolute path to a trusted compiler')
  }
  const command = build ? join(work, 'candidate.wasm') : compiler ?? (configured || localCompiler())
  if (build) build.command(original, command)
  if (!command) throw new Error('Run node tools/seed.mjs or pass --compiler FILE.wasm')
  if (!statSync(command, {throwIfNoEntry: false})?.isFile()) throw new Error('Expected a compiler file at ' + command)
  const rowModels = new Set([nestedPulls, savedPulls, delayedPayloads, listTails, listReverse, listConcat, listSlices, listFolds, listFilter, listPredicates, listSearch, lazyPulls, caseMappers, optional, eventRows, optionalRows, nullableRows, nestedOptions, omittedResultRows, delayedResultRows, nestedFallbackRows, nestedEnumArms, delayedEnumArms, dispatchedEnumArms, aliasedEnumArms, alternativeEnumArms, recordArms, nestedCases, partialPatterns, orderedAlternatives, armPrefixes, splitArms, coveredCases, remainingCases, literalGuards, unknownGuards, setupGuards, rejectedGuards, catchAllGuards, optionalResults, savedFallbacks, optionFallbacks, raisedErrors, payloadResults, deferredHelpers, capturedResults, capturedEnums, enumParameters, matchedInputs, projectedInputs, aggregateInputs, nestedResults, recordUpdates, recordResults, caseResults, chainedResults, savedPropagation, savedMappers, libraryMappers, inlineMappers, forwardedErrors, mappedResults, splitResults, optionalSplit, savedSplit, forwardedOptions, nativeSplit, splitPropagation, intermediateResults, nestedPropagation, dataFailures, partialFailures, dataFallbacks, nestedDataFallbacks, failureResults, genericResults, enumResults, propagatedResults, namedRows, namedResultRows, pairedRows, mixedResultInputs, independentResults, optionalDelegation, delegatedResults, returnedCases, distinctRows, caseCalls, inferredFields, arrayClosures, resultComposition, resultSequences, resultChoices, resultRows, resultIdentity, helperResults, inlineFactories, factoryInputs, genericHelperRows, relayChoices, inlineRelays, relayRows, forwardRows, mixedForwardRows, receiverRows, aliasRows, slotRows, mixedRows, directHelperRows, optionalHelperRows, resultHelperRows, caseHelperRows, mixedHelperRows, fixedHelperRows, aggregateRows, arrayRows, numericRows, packedRows, unusedOptions, unusedData, namedInputs, ignoredInputs, directChoices, helperChoices, localRows, lambdaRows, helperRows, genericRows, rowChoices, openRows, substitutions])
  const replay = new Set([...rowModels, caughtCallbacks, caughtRecords, caughtCases, caughtOptionFields, conditionalThrows, interruptedThrows, matchedThrows, throwingSubjects, throwingGuards, bindingThrows, sequenceThrows, taggedThrows, projectedThrows, indexedThrows, initializedThrows, tryAggregates, tryResults, nullableCalls, pipelines, pipelineApply, pipelineExits, captureCollisions, helperIndices, lambdaIndices, indexAliases, indexChoices, indexedGrants, indexedInputs, safeLookup, repeatedCallbacks, immutableCallbacks, fields, projections, delayedFields, resultFieldPaths, resultFieldCases, paths, records, nested, computedReceivers, mutable, payloads, patterns, alternatives,
    branches, arms, tags, whole, partial, factories, wrappers, returns, contracts, aliases, higher, selection, eager, permissions, native, optionalBounds, nullableBounds, nestedBounds, resultBounds, producers, nativeProducers, optionalProducers, resultProducers, pairedProducers, fieldBounds, optionalFields, fieldWrites, payloadBounds,
    resultFields, resultWrites, resultPayloads, pairedStorage, optionalResultStorage, storageSetup, constructorAliases])
  const substituted = new Map()
  let programs = 0, modules = 0, executions = 0
  await checkModels(chosen, async (source, count, active) => {
    const evidence = mutate && rowModels.has(source) ? {modules: [], replies: []} : undefined
    if (evidence) substituted.set(source, evidence)
    const execute = replay.has(source)
    const runs = await verify(command, source, count, {evidence, worker: active, execute})
    programs += count
    if (execute) {
      executions += runs
      modules += count
    }
  })
  console.log(`Verified ${programs} programs across ${chosen.length} models with ${executions} executions of ${modules} Wasm modules`)
  if (mutate) {
    const compile = build || mutationBuilder(command)
    if (chosen.some(([source]) => source === callbacks)) {
      // A report can lose an import even if the checker still enforces the bound.
      const missing = original.replace(reporting, '()')
      assert.notEqual(missing, original)
      const silent = join(work, 'silent.wasm')
      compile.command(missing, silent)
      await verify(silent, callbacks, 784, {mutation: 'report'})
    }
    if (inputs.has(genericResults)) {
      // Sharing one view across type arguments can now reject safe code even when propagation retains the error.
      const stale = join(work, 'stale.wasm')
      compile.command(original.replace(specialization, 'true'), stale)
      const file = inputs.get(genericResults)
      const probe = Array.from(genericResults()).find(item => item.cacheProbe)
      assert.ok(!probe.expected && probe.runs.every(run => run.calls === 0))
      writeFileSync(file, probe.text)
      await withSession(stale, file, null, async request => {
        const answer = await request('check')
        assert.equal(answer.ok, false)
        assert.ok(answer.diagnostic.endsWith('cannot verify :effects []: root -> make -> read -> env.read'), answer.diagnostic)
      })
      console.log('Mutation rejected a safe discarded callback after changing the error type')
    }
    if (substituted.size) {
      const site = '(discharged index cache search work resolve)'
      assert.equal(original.split(site).length, 2)
      const concrete = join(work, 'concrete.wasm')
      compile.command(original.replace(site, 'false'), concrete)
      await checkModels(chosen.filter(([source]) => substituted.has(source)), async (source, count, active) => {
        const baseline = substituted.get(source)
        const evidence = {modules: [], replies: []}
        await verify(concrete, source, count, {evidence, worker: active, execute: true})
        assert.deepEqual(evidence.replies, baseline.replies)
        assert.deepEqual(evidence.modules, baseline.modules)
        console.log(`Matched ${baseline.replies.length} checker replies and ${count} Wasm modules with row substitution disabled`)
      })
    }
    // Check the same answers with constant shape keys before testing the exact comparisons.
    const collisions = original.replace(shapeKey, '0')
    const probes = chosen.filter(([source]) => collisionModels.has(source))
    if (probes.length) {
      const path = join(work, 'collisions.wasm')
      compile.command(collisions, path)
      for (const [source, count] of probes) await verify(path, source, count)
    }
    // Compile identical edits only once but still check and execute a witness for every model.
    const edits = []
    for (const [file, models] of Map.groupBy(chosen, ([, , , , file = effectFile]) => file)) {
      const content = originals.get(file)
      const groups = Map.groupBy(models, ([source, , before, after]) =>
        (collisionModels.has(source) ? collisions : content).replace(before, after))
      for (const [mutant, members] of groups) {
        assert.notEqual(mutant, content, 'Unchanged mutation for ' + members.map(([source]) => source.name).join(', '))
        edits.push({file, text: mutant, members})
      }
    }
    await compile.mutants(edits)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}
