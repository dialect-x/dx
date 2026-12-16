import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const [flag, compiler] = process.argv.slice(2)
if (flag !== '--compiler' || !compiler) throw new Error('Expected --compiler FILE.wasm')
const launcher = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx derived traits '))

function invoke(mode, file, status) {
  const result = spawnSync(launcher, [mode, '--compiler', compiler, file], {cwd, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  return result
}

function checkBounded(name, source) {
  writeFileSync(join(cwd, name + '.dx'), source, {flag: 'wx'})
  writeFileSync(join(cwd, name + '-plain.dx'), source.replaceAll(' :effects []', ''), {flag: 'wx'})
  assert.equal(invoke('run', name + '.dx', 0).stdout, 'true')
  for (const suffix of ['', '-plain']) invoke('build', name + suffix + '.dx', 0)
  assert.deepEqual(readFileSync(join(cwd, name + '.wasm')), readFileSync(join(cwd, name + '-plain.wasm')))
}

function checkDenied(name, source, path) {
  const file = name + '-access.dx'
  writeFileSync(join(cwd, file), source, {flag: 'wx'})
  for (const mode of ['check', 'build']) {
    const message = invoke(mode, file, 1).stderr
    assert.ok(message.includes('cannot verify :effects []: bad -> ' + path + ' -> signal -> env.signal'), message)
  }
}

try {
  const bounded = `(import std/cli)
(import std/equal)
(import std/hash)
(import std/order)
(struct (Point A) [(x A) (y A)] :derive [equal/Eq hash/Hash order/Ord])
(enum (Tree A) (End) (Node (Point A) (Tree A)) :derive [equal/Eq hash/Hash order/Ord])
(fn (via (A equal/Eq)) [(a A) (b A)] bool/T (equal/same a b))
(fn compare [(a (Tree i32/T)) (b (Tree i32/T))] bool/T :effects []
  (and (via a b) (= (hash/of a) (hash/of b))
    (match (order/compare a b) ((Equal) true) (_ false))))
(fn point [(x (Point i32/T))] bool/T :effects [] (method equal/Eq equal x x))
(fn main [] unit/T
  (let/* [
    (p (new (Point i32/T) 1 2))
    (t (variant (Tree i32/T) Node p (variant _ End)))]
    (cli/print (and (point p) (compare t t) (! (compare t (variant _ End)))))))`
  checkBounded('bounded', bounded)

  // A prior proof of equality on Box cannot discharge hashing or ordering on Box.
  const key = equality => `(import std/equal)
(import std/hash)
(import std/order)
(struct Key [(n i32/T)])
(fn same [(a Key) (b Key)] bool/T
  (do ${equality ? '(signal)' : '()'} (= (get a n) (get b n))))
(impl equal/Eq Key (equal same))
(import/fn signal "env" "signal" [] unit/T)
(fn code [(a Key)] i32/T (do (signal) (get a n)))
(fn compare [(a Key) (b Key)] order/T (do (signal) (order/compare (get a n) (get b n))))
(impl hash/Hash Key (hash code))
(impl order/Ord Key (compare compare))
(struct Box [(x Key)] :derive [equal/Eq hash/Hash order/Ord])
(fn main [] unit/T ())
${equality ? '' : '(fn safe [(a Box)] bool/T :effects [] (equal/same a a))'}`
  for (const [name, body, path] of [
    ['equal', 'bool/T :effects [] (equal/same a a)', 'equal/same -> Box -> same'],
    ['hash', 'i32/T :effects [] (hash/of a)', 'hash/of -> Box -> code'],
    ['order', 'order/T :effects [] (order/compare a a)', 'order/compare -> Box -> compare'],
  ]) {
    checkDenied(name, key(name === 'equal') + '\n(fn bad [(a Box)] ' + body + ')', path)
  }

  const generated = `(import std/default :as d)
(import std/enum)
(import std/array)
(import std/cli)
(import std/json)
(import std/result)
(import std/text)
(import std/option)
(enum Choice (Off) (On) :derive [enum/Values])
(enum Mode (Off) (More Mode) :derive [text/Display json/Encode json/Decode])
(struct (Box A) [(item A)] :derive [d/T text/Display json/Encode json/Decode])
(struct Settings [
  (mode Mode :default (variant _ Off))
  (port i32/T :default 42)
  (items (array/T Mode))
  (next (option/T Settings) :optional)] :derive [d/T])
(fn config [] (Box Settings) :effects [] (d/value))
(fn modes [] (array/T Choice) :effects [] (enum/values))
(fn render [(x (Box Mode))] text/T :effects [] (text/of x))
(fn encode [(x (Box Mode))] json/T :effects [] (json/of x))
(fn decode [(x json/T)] (result/T (Box Mode) json/DecodeError) :effects [] (json/decode x))
(fn main [] unit/T
  (let/* [
    (s (get (config) item))
    (m (get s mode))
    (x (new (Box Mode) (variant Mode More m)))]
    (cli/print (and (= (get s port) 42) (= (array/length (modes)) 2)
      (match (decode (encode x))
        ((Ok y) (text/= (render y) (render x)))
        (_ false))))))`
  checkBounded('generated', generated)

  const factories = `(import std/default :as d)
(import std/text)
(import std/json)
(import std/result)
(import std/option)
(import/fn signal "env" "signal" [] unit/T)
(enum Key (Off))
(fn factory [] Key (do (signal) (variant _ Off)))
(fn show [(x Key)] text/T (do (signal) "key"))
(fn encode [(x Key)] json/T (do (signal) (json/of 1)))
(fn decode [(x json/T)] (result/T Key json/DecodeError) (do (signal) (variant _ Ok (variant _ Off))))
(impl d/T Key (value factory))
(impl text/Display Key (display show))
(impl json/Encode Key (encode encode))
(impl json/Decode Key (decode decode))
(struct (Box A) [(key A)] :derive [d/T text/Display json/Encode json/Decode])
(struct Settings [(mode Key :default (variant _ Off)) (key (option/T Key) :optional)] :derive [d/T])
(fn safe [] Settings :effects [] (d/value))
(fn main [] unit/T ())`
  writeFileSync(join(cwd, 'omitted.dx'), factories, {flag: 'wx'})
  invoke('check', 'omitted.dx', 0)
  for (const [name, body, path] of [
    ['default', '[] (Box Key) :effects [] (d/value)', 'd/value -> Box -> factory'],
    ['display', '[(x (Box Key))] text/T :effects [] (text/of x)', 'text/of -> Box -> show'],
    ['encode', '[(x (Box Key))] json/T :effects [] (json/of x)', 'json/of -> Box -> json/of -> encode'],
    ['decode', '[(x json/T)] (result/T (Box Key) json/DecodeError) :effects [] (json/decode x)',
      'json/decode -> Box -> json/decode-field -> json/decode -> decode'],
  ]) {
    checkDenied(name, factories + '\n(fn bad ' + body + ')', path)
  }

  checkDenied('values', `(import std/enum)
(import std/array)
(import/fn signal "env" "signal" [] unit/T)
(enum Mode (Off))
(fn custom [] (array/T Mode) (do (signal) (array/literal Mode (variant Mode Off))))
(impl enum/Values Mode (values custom))
(fn bad [] (array/T Mode) :effects [] (enum/values))
(fn main [] unit/T ())`, 'enum/values -> custom')

  const defaults = fileURLToPath(new URL('./fixtures/default.dx', import.meta.url))
  assert.match(invoke('test', defaults, 0).stdout, /6 passed, 0 failed/)
  let next = 0
  const selected = '(struct (Selected A) [(item A) (seen (set/T A))] :derive [d/T]) (fn bad [] (Selected Key) (d/value))'
  const traits = '(import std/set) (import std/equal) (import std/hash)'
  for (const [declaration, error] of [
    [traits + ' (struct Key [] :derive [equal/Eq d/T]) ' + selected,
      /'d\/value' requires Key to implement hash\/Hash\n  required by d\/T for \(set\/T Key\)\n  required by d\/T for \(Selected Key\) \(field seen\)/],
    [traits + ' (struct Key [] :derive [equal/Eq hash/Hash]) ' + selected,
      /'d\/value' requires Key to implement d\/T\n  required by d\/T for \(Selected Key\) \(field item\)/],
    ['(enum Mode (Open) :derive [d/T])', /cannot derive 'd\/T' on an enum/],
    ['(struct Bad [(callback (-> i32/T i32/T))] :derive [d/T])', /field callback requires .* to implement d\/T/],
    ['(struct Link [(next Link)] :derive [d/T])', /recursive default construction/],
    ['(struct X [(y Y)] :derive [d/T]) (struct Y [(x X)] :derive [d/T])', /recursive default construction/],
    ['(struct (Box A) [(item A)] :derive [d/T]) (struct Loop [(box (Box Loop))] :derive [d/T])',
      /recursive default construction/],
  ]) {
    const file = join(cwd, 'invalid-' + next++ + '.dx')
    writeFileSync(file, '(import std/default :as d) ' + declaration, {flag: 'wx'})
    assert.match(invoke('check', file, 1).stderr, error)
  }
  function reject(name, source, expected) {
    const file = join(cwd, name + '.dx')
    writeFileSync(file, source.join('\n'), {flag: 'wx'})
    assert.equal(invoke('check', file, 1).stderr, file + ':' + expected.join('\n') + '\n')
  }

  // The diagnostic belongs to the declaration even when the importing file has no trait aliases.
  for (const [name, owner, trait, body, column, field] of [
    ['display', 'text', 'Display', '(enum Row (Add i32/T) (Delete (opt/T Token))', 32, 'Delete[1]'],
    ['encode', 'json', 'Encode', '(struct Row [(key (opt/T Token))]', 20, 'key'],
    ['decode', 'json', 'Decode', '(struct Row [(key (opt/T Token))]', 20, 'key'],
  ]) {
    const model = join(cwd, name + '-model.dx')
    const client = join(cwd, name + '-client.dx')
    writeFileSync(model, [
      `(import std/${owner} :as wire)`, '(import std/option :as opt)', '(struct Token [])',
      `${body} :derive [wire/${trait}])`,
    ].join('\n'), {flag: 'wx'})
    writeFileSync(client, `(import ${name}-model)`, {flag: 'wx'})
    assert.equal(invoke('check', client, 1).stderr,
      `${model}:4:${column}: cannot derive implementation for Row: field ${field} requires Token to implement wire/${trait}\n` +
      `  required by wire/${trait} for (opt/T Token)\n`)
  }
  reject('packed-json', ['(import std/json :as wire)', '(struct Row [(x i32/T :packed 8)] :derive [wire/Decode])'],
    ["2:17: packed field 'x' requires a custom JSON decoder to check its range"])

  const values = '(import std/enum :as e)'
  const state = '(enum State (Off) :derive [e/Values])'
  reject('duplicate-values', [values, '(enum State (Off) :derive [e/Values e/Values])'],
    ['2:37: duplicate derived trait e/Values'])
  reject('custom-values', [values, state, '(fn custom [] (array/T State) (array/literal State))',
    '(impl e/Values State (values custom))'], ['4:16: overlapping implementations of e/Values for State',
      '  conflicts with derived implementation for State at custom-values.dx:2:28'])
  reject('missing-values', [values, '(enum State (Off))', '(fn states [] (array/T State) (e/values))'],
    ["3:32: 'e/values' requires State to implement e/Values"])
  reject('payload-values', [values, '(enum Mode (A) (B) (C) (D) (E) (F) (G) (H)', '  (Last i32/T) :derive [e/Values])'],
    ["3:4: cannot derive 'e/Values' because case 'Last' takes a payload"])

  writeFileSync(join(cwd, 'dep.dx'), [
    '(import std/default :as init)',
    '(import std/map :as table)',
    '(type/alias (Entries V K) (table/T K V))',
    '(struct (Index K V) [(entries (Entries V K)) (other (Entries V K))] :derive [init/T])',
    '(struct (Catalog V K) [(index (Index K V))] :derive [init/T])',
  ].join('\n'), {flag: 'wx'})
  const imports = ['(import dep :as store)', '(import std/default :as d)', '(import std/map :as m)',
    '(import std/hash :as h)', '(struct Key [])']
  const path = [
    '  required by d/T for (m/T Key i32/T)',
    '  required by d/T for (store/Index Key i32/T) (field entries)',
    '  required by d/T for (store/Catalog i32/T Key) (field index)',
  ]
  reject('call', [...imports, '(fn bad [] (store/Catalog i32/T Key) (d/value))'],
    ["6:39: 'd/value' requires Key to implement h/Hash", ...path])
  reject('declaration', [...imports, '(struct Bad [(data (store/Catalog i32/T Key))] :derive [d/T])'],
    ['6:21: cannot derive implementation for Bad: field data requires Key to implement h/Hash', ...path])
  reject('recursive', [
    '(import std/equal :as e)',
    '(import std/set :as s)',
    '(struct Key [])',
    '(enum (Chain A) (End (s/T A)) (Next (Chain A)) :derive [e/Eq])',
    '(fn bad [(x (Chain Key))] bool/T (e/same x x))',
  ], [
    "5:35: 'e/same' requires Key to implement hash/Hash",
    '  required by e/Eq for (s/T Key)',
    '  required by e/Eq for (Chain Key) (field End[1])',
  ])
  reject('independent', [
    '(import std/default :as d)',
    '(import std/map)',
    '(struct Key [])',
    '(struct Other [])',
    '(struct (Both A B) [(first (map/T A B)) (second B)] :derive [d/T])',
    '(fn bad [] (Both Key Other) (d/value))',
  ], [
    "6:30: 'd/value' requires Key to implement hash/Hash",
    '  required by d/T for (map/T Key Other)',
    '  required by d/T for (Both Key Other) (field first)',
  ])
  // Each layer uses the previous requirement twice.
  const repeated = join(cwd, 'repeated.dx')
  const layers = ['(import std/equal :as e) (struct Key []) (struct (Layer0 A) [(x A)] :derive [e/Eq])']
  for (let i = 0; i < 10; i++) {
    const inner = 'Layer' + i
    layers.push('(struct (Layer' + (i + 1) + ' A) [(item (' + inner + ' (' + inner + ' A)))] :derive [e/Eq])')
  }
  layers.push('(fn bad [(x (Layer10 Key))] bool/T (e/same x x))')
  writeFileSync(repeated, layers.join('\n'), {flag: 'wx'})
  const lines = invoke('check', repeated, 1).stderr.trimEnd().split('\n')
  assert.equal(lines[0], repeated + ":12:37: 'e/same' requires Key to implement e/Eq")
  assert.equal(lines.at(-1), '  required by e/Eq for (Layer10 Key) (field item)')
  assert.equal(lines.filter(line => line.includes('additional requirements omitted')).length, 1)
  assert.equal(lines.length, 18)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
