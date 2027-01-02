import {lockedSortedArray, i31Inputs, byteOptions, inferredByteOptions, byteResults, packedVariants, listExpressions, mapExpressions, memberExpressions, memberImports, nestedMembers, indexedExpressions, indexedImports, nestedSequences, orderedExpressions, orderedImports, nestedEntries, treeExpressions, aggregateExpressions, aggregateImports, recursiveExpressions, linkedExpressions, packedRows, nullableRoots, nullableTrees, setExpressions, nullablePairs, nullableResults, referenceOptions, sequenceExpressions} from './evaluation-sequences.mjs'
import {checkCallbackEdits, checkImportEdits} from './session-edits.mjs'
import {execute} from '../tools/eval-runtime.mjs'
import {evaluationSession, protocolLines} from '../tools/standalone-session.mjs'
import {PassThrough, Readable} from 'node:stream'
import {compileStandalone, compilerFeatures, compilerHeaps, projectHeap} from '../tools/standalone.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFile, execFileSync, spawn, spawnSync} from 'node:child_process'
import {chmodSync, closeSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {promisify} from 'node:util'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {basename, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {workerData} from 'node:worker_threads'
import {bootstrapJobs, engineCache, linkEngineCache, runPool, runWorkerCheck} from './bootstrap-worker.mjs'

const [, , flag, seed, focus, previewHost] = process.argv
if (flag !== '--compiler' || !seed || ![undefined, '--builds', '--cache', '--evaluation', '--previews', '--listings'].includes(focus) ||
    process.argv.length > (focus === '--previews' ? 6 : 5)) {
  throw new Error('Usage: node tests/launcher.mjs --compiler FILE.wasm [--builds | --cache | --evaluation | --previews [TEST_HOST] | --listings]')
}
const repo = fileURLToPath(new URL('../', import.meta.url))
const home = workerData?.home ?? mkdtempSync(join(realpathSync(tmpdir()), 'dx launcher '))
const work = workerData?.work ?? home
const checkout = join(work, 'checkout')
const dx = join(checkout, 'dx')
const app = join(work, 'app')
const write = (file, text) => writeFileSync(join(app, file), text, {flag: 'wx'})
const bin = join(work, 'bin')
const compiler = join(work, 'trusted compiler.wasm')
const env = {PATH: bin, DX_COMPILER: compiler, HOME: home, GIT_CONFIG_NOSYSTEM: '1', ...engineCache()}

function invoke(args, {status = 0, input, selected = compiler, timeout, cold = false} = {}) {
  const child = {...env, DX_COMPILER: selected}
  if (cold) child.DX_CACHE_DIR = mkdtempSync(join(work, 'empty cache '))
  const result = spawnSync(dx, args, {cwd: app, input, timeout, encoding: 'utf8', env: child})
  assert.equal(result.status, status, args.join(' ') + '\n' + result.stdout + result.stderr)
  if (status) assert.equal(result.stdout, '')
  else assert.equal(result.stderr, '')
  return status ? result.stderr : result.stdout
}

async function checkExecutionLimits() {
  const loop = '(while true ())'
  for (const ms of ['0', '-1', '1.5', '2147483648', '5ms']) {
    assert.match(invoke(['eval', '--timeout', ms, '42'], {status: 2}), /--timeout expects/)
  }
  const args = ['eval', '--timeout', '50']
  const limit = {ok: false, diagnostic: 'execution timed out after 50 ms'}
  assert.equal(invoke([...args, loop], {status: 1, timeout: 15000}), limit.diagnostic + '\n')
  const preview = '(do (while true ()) (array/literal _ (i32x4/splat 0)))'
  assert.equal(invoke([...args, preview], {status: 1, timeout: 15000}), limit.diagnostic + '\n')
  const input = [loop, '(+ 20 22)', '(i32// 1 0)', loop, '"π🌱"'].join('\n')
  const replies = invoke([...args, '--stdio'], {input, timeout: 15000}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies, [
    limit, {ok: true, type: 'i32/T', value: '42'},
    {ok: false, diagnostic: 'divide by zero'},
    limit, {ok: true, type: 'text/T', value: '"π🌱"'},
  ])

  // Initialize the first worker’s text reader before interrupting the loop and starting a new worker.
  const script = `
    process.stdin.isTTY = process.stdout.isTTY = true
    process.once('worker', worker => worker.once('message', () => {
      setTimeout(() => process.stdin.emit('data', Buffer.from([3])), 100)
    }))
    await import('./tools/eval.mjs')
  `
  const command = spawn(process.execPath, ['--input-type=module', '-e', script, '--', 'eval', '--compiler', compiler],
    {cwd: checkout, env: {...env, TERM: 'dumb'}, timeout: 15000})
  const closed = once(command, 'close')
  let output = '', errors = ''
  command.stdout.setEncoding('utf8').on('data', chunk => {
    output += chunk
    if (output.endsWith('^C\ndx> ')) command.stdin.end('"again"\n')
  })
  command.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  command.stdin.write('"first"\n' + loop + '\n')
  const [status] = await closed
  assert.equal(status, 0, output + errors)
  assert.equal(errors, '')
  assert.match(output, /"first" : text\/T/)
  assert.match(output, /\^C\ndx> "again"\r?\n"again" : text\/T/)
}

// Keep exact display checks together when expressions share the same imports.
function checkPrinted(args, cases) {
  const input = cases.map(([expr]) => expr).join('\n')
  assert.equal(invoke(args, {input}), cases.map(([, line]) => line + '\n').join(''))
}

async function checkPreviews() {
  checkOptionPreviews()
  checkRecursivePreviews()
  await checkEnumPreviews()
  checkRecordPreviews()
  await checkVectorPreviews()
  checkLineIndexPreviews()
  checkBagPreviews()
  checkSortedArrayPreviews()
  await checkSnapshotPreviews()
  checkTreePreviews()
  checkRangePreviews()
  await checkListPreviews()
  await checkPairPreviews()
  await checkResultPreviews()
  await checkOpaquePreviews()
  checkReferencePreviews()
  await checkArrayPreviews()
}

async function checkOpaquePreviews() {
  const duration = '(duration/of-milliseconds 1500)'
  assert.equal(invoke(['eval', '--import', 'std/duration', duration]), '"1.5 s" : duration/T\n')
  const names = ['std/duration', 'std/datetime', 'std/timestamp', 'std/uuid', 'std/semver', 'std/zoned', 'std/tzif',
    'std/text', 'std/random', 'std/gen']
  // Use two TZif blocks with one UTC offset and no transitions.
  const block = Array(51).fill(0)
  block.splice(0, 5, 84, 90, 105, 102, 50)
  block[39] = block[43] = 1
  const data = [...block, ...block, 10, 10].join(' ')
  const at = '2026-10-25T01:30:00'
  const start = at + '+00:00['
  const prefix = 'x'.repeat(127 - start.length)
  const zone = name => '(let rules (match (tzif/try-parse (byte-array/literal ' + data + ')) ((Ok z) z) (_ (trap))) ' +
    '(let at (match (timestamp/try-parse "' + at + 'Z") ((Ok t) t) (_ (trap))) ' +
    '(match (zoned/maybe-of-timestamp (new zoned/Zone ' + JSON.stringify(name) + ' rules) at) ((Some z) z) (_ (trap)))))'
  const long = zone(prefix + '🙂/Long')
  const version = '1.2.3-rc.1+linux.42'
  const date = '(datetime/try-parse "0000-02-29T15:01:03.001090")'
  const joined = n => '(let b (text/builder) (do (text/append b "' + 'x'.repeat(n) +
    '") (text/append b (ref/cast text/T (u16-array/literal 55357))) ' +
    '(text/append b (ref/cast text/T (u16-array/literal 56898))) b))'
  const nullable = '(Nullable duration/T)'
  const draw = '(random/next (random/seed 0))'
  const pair = '(Pair -2152535657050944081 "-7046029254386353131")'
  const input = [
    joined(127), '(array/literal _ (ref/null text/Builder) (ref/nullable ' + joined(127) + '))',
    '(array/literal _ ' + joined(128) + ')',
    '(let b (text/builder) (array/literal _ (do (text/append b "a") b) (do (text/append b "b") b)))',
    '(array/repeat (text/builder) 17)',
    '(duration/of-nanoseconds (i64/literal "-9223372036854775808"))',
    '(ref/null duration/T)', '(ref/nullable ' + duration + ')',
    '(array/literal _ (ref/null duration/T) (ref/nullable ' + duration + '))',
    '(datetime/date (match ' + date + ' ((Ok x) x) ((Err _) (trap))))', date,
    '(timestamp/try-parse "2024-02-29T15:01:03.000000001+05:30")',
    '(uuid/try-parse "123E4567-E89B-12D3-A456-426614174000")', '(uuid/try-parse "missing")',
    '(semver/try-parse "' + version + '")', '(semver/try-parse "01.2.3")', '(ref/null semver/T)',
    long, '(array/literal _ (ref/null zoned/T) (ref/nullable ' + long + '))',
    '(array/literal _ ' + zone(prefix) + ')', '(array/literal _ ' + zone(prefix + 'a🙂') + ')',
    draw, '(array/repeat ' + draw + ' 7)',
    '(array/literal _ (ref/null random/T) (ref/nullable (random/seed -1)))',
    '(gen/integer)', '(gen/try-draw (gen/integer 7 7) (random/seed 0))',
  ].join('\n')
  const lines = invoke(['eval', ...names.flatMap(name => ['--import', name]), '--stdio'], {input})
  const result = (name, value) => ({ok: true, type: '(std/result/T ' + name + '/T ' + name + '/Error)', value, truncated: false})
  assert.deepEqual(lines.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, type: 'text/Builder', value: '"' + 'x'.repeat(127) + '🙂"'},
    {ok: true, type: '(array/T (Nullable text/Builder))', length: 2, value: '[null "' + 'x'.repeat(127) + '"…]', truncated: true},
    {ok: true, type: '(array/T text/Builder)', length: 1, value: '["' + 'x'.repeat(128) + '"…]', truncated: true},
    {ok: true, type: '(array/T text/Builder)', length: 2, value: '["ab" "ab"]', truncated: false},
    {ok: true, type: '(array/T text/Builder)', length: 17, value: '[' + '"" '.repeat(16) + '… 1 more]', truncated: true},
    {ok: true, type: 'duration/T', value: '"-9223372036.854775808 s"'},
    {ok: true, type: nullable, value: 'null'},
    {ok: true, type: nullable, value: '"1.5 s"'},
    {ok: true, type: '(array/T ' + nullable + ')', length: 2, value: '[null "1.5 s"]', truncated: false},
    {ok: true, type: 'std/date/T', value: '"0000-02-29"'},
    result('datetime', '(Ok "0000-02-29T15:01:03.00109")'),
    result('timestamp', '(Ok "2024-02-29T09:31:03.000000001Z")'),
    result('uuid', '(Ok "123e4567-e89b-12d3-a456-426614174000")'),
    result('uuid', '(Err (InvalidTextLength 7))'),
    result('semver', '(Ok "' + version + '")'), result('semver', '(Err (LeadingZero 0))'),
    {ok: true, type: '(Nullable semver/T)', value: 'null'},
    {ok: true, type: 'zoned/T', value: '"' + start + prefix + '🙂/Long]"'},
    {ok: true, type: '(array/T (Nullable zoned/T))', length: 2, value: '[null "' + start + prefix + '"…]', truncated: true},
    {ok: true, type: '(array/T zoned/T)', length: 1, value: '["' + start + prefix + ']"]', truncated: false},
    {ok: true, type: '(array/T zoned/T)', length: 1, value: '["' + start + prefix + 'a"…]', truncated: true},
    {ok: true, type: '(std/pair/T i64/T random/T)', value: pair, truncated: false},
    {ok: true, type: '(array/T (std/pair/T i64/T random/T))', length: 7,
      value: '[' + (pair + ' ').repeat(5) + '(Pair … …) … 1 more]', truncated: true},
    {ok: true, type: '(array/T (Nullable random/T))', length: 2, value: '[null "-1"]', truncated: false},
    {ok: false, diagnostic: 'cannot display evaluation result of type (gen/T i32/T)'},
    {ok: true, type: '(std/result/T (std/pair/T i32/T random/T) gen/Error)',
      value: '(Ok (Pair 7 "-7046029254386353131"))', truncated: false},
  ])
  const session = evaluationSession(compiler, ['std/duration'])
  try {
    const nest = n => '(array/literal _ '.repeat(n) + duration + ')'.repeat(n)
    assert.deepEqual(await session.type(duration), {ok: true, type: 'duration/T'})
    const last = await session.compile(nest(16))
    assert.equal(execute(last).value, '['.repeat(16) + '"1.5 s"' + ']'.repeat(16))
    const hidden = await session.compile(nest(17))
    assert.equal(hidden.reader, undefined)
    assert.equal(execute(hidden).value, '['.repeat(17) + '… 1 more' + ']'.repeat(17))
  } finally {
    session.close()
  }
}

function checkReferencePreviews() {
  checkPrinted(['eval'], [
    ['(i31/from-i32 1073741824)', '-1073741824 : i31/T'],
    ['(ref/null i31/T)', 'null : (Nullable i31/T)'],
  ])
  const cases = [
    ...i31Inputs.map(n => [`(i31/from-i32 ${n})`, 'i31/T', String(n << 1 >> 1)]),
    ['(ref/null i31/T)', '(Nullable i31/T)', 'null'],
    ['(ref/nullable (i31/from-i32 0))', '(Nullable i31/T)', '0'],
    ['(ref/null text/T)', '(Nullable text/T)', 'null'],
    ['(ref/nullable "null")', '(Nullable text/T)', '"null"'],
    ['(ref/cast text/T (u16-array/repeat 120 32769))', 'text/T', JSON.stringify('x'.repeat(32769))],
    ['(ref/null (array/T i32/T))', '(Nullable (array/T i32/T))', 'null'],
    ['(ref/nullable (array/literal i32/T))', '(Nullable (array/T i32/T))', '[]', 0],
    ['(array/literal _ (ref/null byte-array/T) (ref/nullable (byte-array/literal 42)))',
      '(array/T (Nullable byte-array/T))', '[null [0x2a]]', 2],
    ['(array/literal _ (ref/null text/T) (ref/nullable "null"))', '(array/T (Nullable text/T))', '[null "null"]', 2],
    ['(immutable-array/repeat (array/repeat (ref/null i31/T) 5) 3)', '(immutable-array/T (array/T (Nullable i31/T)))',
      '[[null null null null null] [null null null null null] [null null null … 2 more]]', 3, true],
    ['(ref/null eq/T)', '(Nullable eq/T)'],
    ['(eq/of-ref (i31/from-i32 1))', 'eq/T'],
    ['(array/literal _ (ref/null i31/T) (ref/nullable (i31/from-i32 -1)))', '(array/T (Nullable i31/T))', '[null -1]', 2],
  ]
  const input = cases.map(([expr]) => expr).join('\n')
  const replies = invoke(['eval', '--timeout', '100', '--stdio'], {input})
  assert.deepEqual(replies.trimEnd().split('\n').map(line => JSON.parse(line)),
    cases.map(([, type, value, length, truncated = false]) => {
      if (value === undefined) return {ok: false, diagnostic: 'cannot display evaluation result of type ' + type}
      return length === undefined ? {ok: true, type, value} : {ok: true, type, value, length, truncated}
    }))
}

async function checkTextPreviews(session) {
  // Cross a page inside a surrogate pair and preserve unpaired units in the next page.
  const source = `(let units (u16-array/repeat 97 65537)
    (do (u16-array/set units 32767 55357) (u16-array/set units 32768 56898)
      (u16-array/set units 65536 55296) (ref/cast text/T units)))`
  const text = 'a'.repeat(32767) + '🙂' + 'a'.repeat(32767) + '\ud800'
  const result = await session.compile(source)
  const expected = {ok: true, type: 'text/T', value: JSON.stringify(text)}
  assert.deepEqual(execute(result), expected)
  const module = new WebAssembly.Module(Buffer.from(result.wasm, 'base64'))
  assert.deepEqual(WebAssembly.Module.exports(module).map(item => item.name), ['value'])
  const reader = new WebAssembly.Module(Buffer.from(result.reader, 'base64'))
  assert.deepEqual(WebAssembly.Module.imports(reader), [])
  const {memory} = new WebAssembly.Instance(reader).exports
  assert.equal(memory.buffer.byteLength, 65536)
  assert.throws(() => memory.grow(1), RangeError)
  const nested = await session.compile('(array/literal _ "hi")')
  assert.equal(nested.reader, result.reader)
  assert.equal(nested.textLimit, 128)
  assert.match(execute({...nested, textLimit: undefined}).diagnostic, /Missing evaluation text limit/)
  assert.equal(execute({...nested, textLimit: 1}).value, '["h"…]')
  assert.equal(execute(nested).value, '["hi"]')
  assert.deepEqual(execute(result), expected)
  assert.equal((await session.compile('42')).reader, undefined)
  assert.match(execute({...result, reader: undefined}).diagnostic, /Missing evaluation text reader/)
}

async function checkArrayPreviews() {
  const prefix = 'x'.repeat(127)
  const nest = (value, depth) => '(array/literal _ '.repeat(depth) + value + ')'.repeat(depth)
  const arrays = depth => '(array/T '.repeat(depth) + 'i32/T' + ')'.repeat(depth)
  const cases = [
    ['(array/literal i32/T)', 'i32/T', 0, '[]'],
    ['(array/literal _ true false)', 'bool/T', 2, '[true false]'],
    ['(array/literal _ () ())', 'unit/T', 2, '[() ()]'],
    ['(array/literal _ (i64/literal "9223372036854775807"))', 'i64/T', 1, '[9223372036854775807]'],
    ['(array/literal _ (f32/literal "3.125"))', 'f32/T', 1, '[3.125]'],
    ['(array/literal _ (f64/literal -0.0))', 'f64/T', 1, '[-0]'],
    ['(array/literal _ "π🌱" "a\\nb")', 'text/T', 2, '["π🌱" "a\\nb"]'],
    ['(array/literal _ "' + prefix + '!")', 'text/T', 1, '["' + prefix + '!"]'],
    ['(array/literal _ "' + prefix + '🌱")', 'text/T', 1, '["' + prefix + '"…]', true],
    ['(array/literal _ (let xs (u16-array/repeat 120 129) (do (u16-array/set xs 127 55296) (ref/cast text/T xs))))',
      'text/T', 1, '["' + prefix + '\\ud800"…]', true],
    ['(array/literal (array/T text/T))', '(array/T text/T)', 0, '[]'],
    ['(array/literal _ (array/literal _ 1 2) (array/literal i32/T))', arrays(1), 2, '[[1 2] []]'],
    ['(array/repeat (array/literal i32/T) 17)', arrays(1), 17, '[' + '[] '.repeat(16) + '… 1 more]', true],
    ['(array/repeat (array/repeat 1 7) 2)', arrays(1), 2, '[[1 1 1 1 1 1 1] [1 1 1 1 1 1 1]]'],
    ['(array/repeat (array/repeat 1 8) 3)', arrays(1), 3, '[[1 1 1 1 1 1 1 1] [1 1 1 1 1 1 … 2 more] … 1 more]', true],
    [nest('7', 16), arrays(15), 1, '['.repeat(16) + '7' + ']'.repeat(16)],
    [nest('7', 28), arrays(27), 1, '['.repeat(17) + '… 1 more' + ']'.repeat(17), true],
    [nest('(array/literal i32/T)', 16), arrays(16), 1, '['.repeat(17) + ']'.repeat(17)],
    [nest('"' + prefix + '🌱"', 2), '(array/T text/T)', 1, '[["' + prefix + '"…]]', true],
    [nest('true', 3), '(array/T (array/T bool/T))', 1, '[[[true]]]'],
    ['(array/repeat 7 16)', 'i32/T', 16, '[' + Array(16).fill(7).join(' ') + ']'],
    ['(array/repeat (byte-array/repeat 255 8) 3)', 'byte-array/T', 3,
      '[[' + '0xff '.repeat(7) + '0xff] [' + '0xff '.repeat(6) + '… 2 more] … 1 more]', true],
    ['(array/literal _ (immutable-u16-array/literal 255) (immutable-u16-array/literal))',
      'immutable-u16-array/T', 2, '[[0x00ff] []]'],
    ['(array/repeat 7 123456)', 'i32/T', 123456, '[' + '7 '.repeat(16) + '… 123440 more]', true],
  ]
  const input = cases.map(([expr]) => expr).join('\n')
  const results = invoke(['eval', '--timeout', '100', '--stdio'], {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(results, cases.map(([, element, length, value, truncated = false]) =>
    ({ok: true, type: '(array/T ' + element + ')', length, truncated, value})))

  const packed = [
    ['(byte-array/literal)', 'byte-array/T', 0, '[]'],
    ['(byte-array/repeat 255 123456)', 'byte-array/T', 123456, '[' + '0xff '.repeat(16) + '… 123440 more]', true],
    ['(immutable-byte-array/literal 0 10 128 511)', 'immutable-byte-array/T', 4, '[0x00 0x0a 0x80 0xff]'],
    ['(u16-array/literal 0 255 32768 65535)', 'u16-array/T', 4, '[0x0000 0x00ff 0x8000 0xffff]'],
    ['(immutable-u16-array/repeat 1 16)', 'immutable-u16-array/T', 16, '[' + '0x0001 '.repeat(15) + '0x0001]'],
    ['(immutable-array/repeat (byte-array/literal 42) 1)', '(immutable-array/T byte-array/T)', 1, '[[0x2a]]'],
  ]
  const lines = invoke(['eval', '--stdio'], {input: packed.map(([expr]) => expr).join('\n')})
  assert.deepEqual(lines.trimEnd().split('\n').map(line => JSON.parse(line)),
    packed.map(([, type, length, value, truncated = false]) => ({ok: true, type, length, truncated, value})))
  const deep = '['.repeat(17) + '… 1 more' + ']'.repeat(17)
  checkPrinted(['eval'], [
    ['(let a (array/literal _ 1 2) (do (array/set a 1 42) a))', '[1 42] : (array/T i32/T)'],
    [nest('7', 2), '[[7]] : (array/T (array/T i32/T))'],
    [nest('7', 28), deep + ' : ' + arrays(28)],
    ['(byte-array/literal 0 10 255)', '[0x00 0x0a 0xff] : byte-array/T'],
    [nest('(byte-array/literal 1)', 16), deep + ' : ' + '(array/T '.repeat(16) + 'byte-array/T' + ')'.repeat(16)],
  ])

  const lanes = [255, 1, 128, 3, 4, 0, 6, 7, 8, 11, 10, 9, 12, 13, 14, 254]
  const literal = `(v128/literal [${lanes.join(' ')}])`
  const bytesOf = values => values.map(n => '0x' + n.toString(16).padStart(2, '0')).join(' ')
  const vector = values => ({ok: true, type: 'v128/T', length: 16, truncated: false, value: '[' + bytesOf(values) + ']'})
  assert.equal(invoke(['eval', literal]), vector(lanes).value + ' : v128/T\n')
  const expressions = [
    '(i32x4/splat 67305985)',
    '(if true (trap) (i32x4/splat 1))',
    '(f32x4/splat (f32/literal "-0.0"))',
    `(array/repeat ${literal} 2)`,
    '(immutable-array/repeat (i8x16/splat 1) 0)',
    nest(literal, 16),
    literal,
  ]
  const replies = invoke(['eval', '--timeout', '100', '--stdio'], {input: expressions.join('\n')})
  assert.deepEqual(replies.trimEnd().split('\n').map(line => JSON.parse(line)), [
    vector(Array(4).fill([1, 2, 3, 4]).flat()),
    {ok: false, diagnostic: 'unreachable'},
    vector(Array(4).fill([0, 0, 0, 128]).flat()),
    {ok: true, type: '(array/T v128/T)', length: 2, truncated: true,
      value: '[[' + bytesOf(lanes.slice(0, 15)) + ' … 1 more] … 1 more]'},
    {ok: true, type: '(immutable-array/T v128/T)', length: 0, truncated: false, value: '[]'},
    {ok: true, type: '(array/T '.repeat(16) + 'v128/T' + ')'.repeat(16), length: 1, truncated: true,
      value: '['.repeat(17) + '… 16 more' + ']'.repeat(17)},
    vector(lanes),
  ])

  // Inspect the actual compiler reply so deeper types cannot silently grow the accessor set.
  const session = evaluationSession(compiler)
  try {
    await checkTextPreviews(session)
    assert.deepEqual(await session.type(literal), {ok: true, type: 'v128/T'})
    const simd = await session.compile(literal)
    assert.equal(simd.type, 'v128/T')
    assert.deepEqual(simd.shape, ['array', 0, 'byte-array/T'])
    const compiled = new WebAssembly.Module(Buffer.from(simd.wasm, 'base64'))
    assert.deepEqual(WebAssembly.Module.imports(compiled), [])
    assert.deepEqual(WebAssembly.Module.exports(compiled).map(item => item.name).sort(), ['item0', 'size0', 'value'])
    const pair = await session.compile(nest('true', 2))
    assert.equal(pair.type, '(array/T (array/T bool/T))')
    assert.deepEqual(pair.shape, ['array', 0, ['array', 1, 'bool/T']])
    const deep = await session.compile(nest('"x"', 28))
    assert.equal(deep.reader, undefined)
    const module = new WebAssembly.Module(Buffer.from(deep.wasm, 'base64'))
    assert.deepEqual(WebAssembly.Module.imports(module), [])
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    assert.deepEqual(names.sort(), ['value', 'size16',
      ...Array.from({length: 16}, (_, i) => ['size' + i, 'item' + i]).flat()].sort())
    const invalid = await session.compile(nest('(lambda [(x i32/T)] x)', 2))
    assert.equal(invalid.diagnostic, 'cannot display evaluation result of type (array/T (array/T (-> i32/T i32/T)))')
  } finally {
    session.close()
  }

  // A second evaluation or a read beyond the preview would trap.
  const path = join(work, 'preview.dx')
  writeFileSync(path, `(global (mut evaluated) bool/T false)
(export/fn value [] (array/T i32/T)
  (if (global/get evaluated) (trap)
    (do (global/set evaluated true) (array/repeat 7 16))))
(export/fn size0 [(a (array/T i32/T))] i32/T 123456)
(export/fn item0 [(a (array/T i32/T)) (i i32/T)] i32/T (array/get a i))`, {flag: 'wx'})
  const wasm = compileStandalone(compiler, path, 'module').toString('base64')
  assert.deepEqual(execute({wasm, type: '(array/T i32/T)', shape: ['array', 0, 'i32/T'], limit: 16}), results.at(-1))

  // Both lengths exceed the backing arrays so an overread at either level traps.
  const nested = join(work, 'nested.dx')
  writeFileSync(nested, `(export/fn value [] (array/T (array/T i32/T)) (array/repeat (array/repeat 7 15) 1))
(export/fn size0 [(a (array/T (array/T i32/T)))] i32/T 4)
(export/fn item0 [(a (array/T (array/T i32/T))) (i i32/T)] (array/T i32/T) (array/get a i))
(export/fn size1 [(a (array/T i32/T))] i32/T 18)
(export/fn item1 [(a (array/T i32/T)) (i i32/T)] i32/T (array/get a i))`, {flag: 'wx'})
  const bytes = compileStandalone(compiler, nested, 'module').toString('base64')
  assert.deepEqual(execute({wasm: bytes, type: arrays(2), shape: ['array', 0, ['array', 1, 'i32/T']], limit: 16}),
    {ok: true, type: arrays(2), length: 4, truncated: true, value: '[[' + '7 '.repeat(15) + '… 3 more] … 3 more]'})
}

function checkOptionPreviews() {
  const args = ['eval', '--import', 'std/path']
  checkPrinted(args, [
    ['(path/maybe-relative "a" "b")', '(Some "../b") : (std/option/T text/T)'],
    ['(path/maybe-relative "/" "b")', '(None) : (std/option/T text/T)'],
  ])
  const option = '(option/T i32/T)'
  const some = '(variant ' + option + ' Some 7)'
  const none = '(variant ' + option + ' None)'
  const nest = expr => '(array/literal _ '.repeat(16) + expr + ')'.repeat(16)
  const nestedType = type => '(array/T '.repeat(16) + type + ')'.repeat(16)
  const hidden = '(option/T (-> i32/T i32/T))'
  const nested = text => '['.repeat(16) + text + ']'.repeat(16)
  const cases = [
    [some, option, '(Some 7)'],
    [none, option, '(None)'],
    ['(variant (option/T (option/T text/T)) Some (variant _ None))', '(option/T (option/T text/T))', '(Some (None))'],
    ['(variant (option/T (Nullable text/T)) Some (ref/null text/T))', '(option/T (Nullable text/T))', '(Some null)'],
    ['(variant (option/T unit/T) Some ())', '(option/T unit/T)', '(Some ())'],
    ['(variant (option/T (array/T i32/T)) Some (array/repeat 1 18))', '(option/T (array/T i32/T))',
      '(Some [' + '1 '.repeat(15) + '… 3 more])', true],
    ['(array/repeat ' + some + ' 10)', '(array/T (option/T i32/T))', '[' + '(Some 7) '.repeat(8) + '… 2 more]', true, 10],
    [nest(some), nestedType(option), nested('(Some …)'), true, 1],
    [nest(none), nestedType(option), nested('(None)'), false, 1],
    ['(variant ' + hidden + ' None)', hidden],
    [nest('(variant ' + hidden + ' None)'), nestedType(hidden)],
    ['(variant (option/T v128/T) Some (i32x4/splat 1))', '(option/T v128/T)',
      '(Some [' + '0x01 0x00 0x00 0x00 '.repeat(3) + '0x01 0x00 0x00 … 1 more])', true],
  ]
  const input = cases.map(([expression]) => expression).join('\n')
  const output = invoke(['eval', '--import', 'std/option', '--timeout', '100', '--stdio'], {input})
  assert.deepEqual(output.trimEnd().split('\n').map(line => JSON.parse(line)),
    cases.map(([, type, value, truncated = false, length]) => {
      if (value === undefined) return {ok: false, diagnostic: 'cannot display evaluation result of type ' + type}
      return length === undefined ? {ok: true, type, value, truncated} : {ok: true, type, value, length, truncated}
    }))

  // A second evaluation traps and both accessors must receive the original value.
  const path = join(work, 'optional.dx')
  writeFileSync(path, `(import std/option)
(global (mut evaluated) bool/T false)
(export/fn value [] (option/T i32/T)
  (if (global/get evaluated) (trap)
    (do (global/set evaluated true) (variant _ Some 42))))
(export/fn tag0 [(a (option/T i32/T))] i32/T (match a ((None) 0) ((Some _) 1)))
(export/fn payload0-1-0 [(a (option/T i32/T))] i32/T (match a ((Some v) v) ((None) (trap))))`, {flag: 'wx'})
  const wasm = compileStandalone(compiler, path, 'module').toString('base64')
  const shape = ['enum', 0, [['None', []], ['Some', ['i32/T']]]]
  assert.deepEqual(execute({wasm, type: option, shape, limit: 16}),
    {ok: true, type: option, value: '(Some 42)', truncated: false})
  assert.match(execute({wasm, type: option, shape: ['unknown', 0], limit: 16}).diagnostic, /Unsupported evaluation preview/)
}

function checkRecursivePreviews() {
  // Point the group back to itself through its mutable array.
  const cycle = '(let xs (array/repeat (new reader/Form 0 1 (variant reader/Value Null)) 1) ' +
    '(let node (new reader/Form 1 2 (variant reader/Value Group 40 xs)) (do (array/set xs 0 node) node)))'
  const input = ['(json/read "{\\"nums\\":[1,true,null]}")', cycle, '(reader/read-one "(a)")'].join('\n')
  const args = ['eval', '--import', 'std/json', '--import', 'std/reader', '--stdio']
  const replies = invoke(args, {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies, [
    {ok: true, type: '(std/result/T json/T i32/T)', truncated: false,
      value: '(Ok (Object [{:key "nums" :value (Array [(Number "1") (Bool true) (Null)])}]))'},
    {ok: true, type: 'reader/Form', truncated: true,
      value: '{:start 1 :end 2 :value (Group 40 ['.repeat(2) + '{:start 1 :end 2 :value (Group 40 …)}' + '])}'.repeat(2)},
    {ok: true, type: '(std/result/T (std/option/T reader/Form) reader/Error)', truncated: false,
      value: '(Ok (Some {:start 0 :end 3 :value (Group 40 [{:start 1 :end 2 :value (Symbol "a")}])}))'},
  ])
}

async function checkEnumPreviews() {
  const progress = '(variant diagnostic/T Progress "start" (new diagnostic/Counts 8 2))'
  assert.equal(invoke(['eval', '--import', 'std/diagnostic', progress]),
    '(Progress "start" {:processed 8 :failed 2}) : diagnostic/T\n')
  const imports = ['std/diff', 'std/order']
  const type = '(diff/T i32/T text/T)'
  const both = '(variant ' + type + ' Both 7 "λ")'
  const less = '(variant order/T Less)'
  const nest = (n, expr) => '(array/literal _ '.repeat(n) + expr + ')'.repeat(n)
  const unsupported = '(diff/T i32/T (-> i32/T))'
  const input = [less, both, '(variant ' + type + ' Left 4)', '(variant ' + type + ' Right "r")',
    nest(15, both), nest(16, both), nest(16, less),
    '(variant ' + unsupported + ' Left (i32// 1 0))', both].join('\n')
  const args = ['eval', ...imports.flatMap(name => ['--import', name]), '--stdio']
  const replies = invoke(args, {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies[0], {ok: true, type: 'order/T', value: '(Less)', truncated: false})
  assert.deepEqual(replies.slice(1, 4), ['(Both 7 "λ")', '(Left 4)', '(Right "r")']
    .map(value => ({ok: true, type, value, truncated: false})))
  for (const [i, depth, body] of [[4, 15, '(Both 7 …)'], [5, 16, '(Both …)'], [6, 16, '(Less)']]) {
    assert.equal(replies[i].value, '['.repeat(depth) + body + ']'.repeat(depth))
    assert.equal(replies[i].truncated, i !== 6)
  }
  assert.deepEqual(replies[7], {ok: false, diagnostic: 'cannot display evaluation result of type ' + unsupported})
  assert.deepEqual(replies[8], replies[1])
  const session = evaluationSession(compiler, imports)
  try {
    const deep = await session.compile(nest(16, both))
    const module = new WebAssembly.Module(Buffer.from(deep.wasm, 'base64'))
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    assert.ok(names.includes('tag16') && !names.some(name => name.startsWith('payload16-')))
  } finally {
    session.close()
  }
}

function checkRecordPreviews() {
  const counts = '(new diagnostic/Counts 8 2)'
  const value = '{:processed 8 :failed 2}'
  assert.equal(invoke(['eval', '--import', 'std/diagnostic', counts]), value + ' : diagnostic/Counts\n')
  const args = ['eval', '--import', 'std/diagnostic', '--import', 'std/comment', '--import', 'std/digraph', '--stdio']
  const wrap = (n, expr) => '(array/literal _ '.repeat(n) + expr + ')'.repeat(n)
  const input = [counts, wrap(15, counts), wrap(16, counts),
    '(comment/declarations "; greeting\\n(export/fn f [] bool/T true)")',
    '(digraph/strongly-connected-components ((digraph/create i32/T)))', counts].join('\n')
  const replies = invoke(args, {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies[0], {ok: true, type: 'diagnostic/Counts', value, truncated: false})
  for (const [i, depth, body] of [[1, 15, '{:processed 8 …}'], [2, 16, '{…}']]) {
    assert.equal(replies[i].value, '['.repeat(depth) + body + ']'.repeat(depth))
    assert.equal(replies[i].truncated, true)
  }
  assert.deepEqual(replies[3], {ok: true, type: '(array/T comment/Declaration)', truncated: false, length: 1,
    value: '[{:start 11 :end 39 :leading (Some {:start 0 :end 10 :markdown "greeting"}) :tail (None)}]'})
  assert.deepEqual(replies[4], {ok: false, diagnostic: 'cannot display evaluation result of type (digraph/Components i32/T)'})
  assert.deepEqual(replies[5], replies[0])
}

function checkRangePreviews() {
  const many = '(range-set/of-array (array/init 10 (lambda [i] (new range-set/Range (* 2 i) (+ 1 (* 2 i))))))'
  const joined = '(range-set/union (range-set/single 3 5) (range-set/single 1 3))'
  const empty = '((range-map/empty i32/T text/T))'
  const base = '(range-map/put ' + empty + ' 1 4 "tag")'
  const split = '(range-map/put ' + base + ' 2 3 "x")'
  const wrap = n => '(array/literal _ '.repeat(n) + base + ')'.repeat(n)
  const input = ['((range-set/empty i32/T))', joined, many, empty, split, wrap(14), wrap(15), wrap(16)].join('\n')
  const output = invoke(['eval', '--import', 'std/range-set', '--import', 'std/range-map', '--import', 'std/array', '--stdio'], {input})
  const replies = output.trimEnd().split('\n').map(line => JSON.parse(line))
  const set = (length, value, truncated = false) => ({ok: true, type: '(range-set/T i32/T)', length, value, truncated})
  const map = (length, value) => ({ok: true, type: '(range-map/T i32/T text/T)', length, value, truncated: false})
  const prefix = Array.from({length: 8}, (_, i) => '(range ' + 2 * i + ' ' + (2 * i + 1) + ')').join(' ')
  assert.deepEqual(replies.slice(0, 5), [
    set(0, '(range-set)'), set(1, '(range-set (range 1 5))'), set(10, '(range-set ' + prefix + ' … 2 more)', true),
    map(0, '(range-map)'), map(3, '(range-map (range 1 2 "tag") (range 2 3 "x") (range 3 4 "tag"))'),
  ])
  for (const [i, suffix] of ['(range 1 4 …)', '(range 1 … …)', '… 1 more'].entries()) {
    assert.equal(replies[5 + i].truncated, true)
    assert.equal(replies[5 + i].value, '['.repeat(14 + i) + '(range-map ' + suffix + ')' + ']'.repeat(14 + i))
  }
}

function checkLineIndexPreviews() {
  const breaks = n => '(line-index/create (ref/cast text/T (u16-array/repeat 10 ' + n + ')))'
  const input = ['(line-index/create "🙂\\r\\na\\n")', breaks(100000), '(array/repeat ' + breaks(13) + ' 2)',
    '(ref/null line-index/T)', '(line-index/create "")'].join('\n')
  const output = invoke(['eval', '--import', 'std/line-index', '--stdio'], {input})
  const type = 'line-index/T'
  assert.deepEqual(output.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, type, length: 3, truncated: false, value: '(line-index 0 4 6)'},
    {ok: true, type, length: 100001, truncated: true, value: '(line-index 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 … 99985 more)'},
    {ok: true, type: '(array/T line-index/T)', length: 2, truncated: true,
      value: '[(line-index 0 1 2 3 4 5 6 7 8 9 10 11 12 13) (line-index … 14 more)]'},
    {ok: true, type: '(Nullable line-index/T)', value: 'null'},
    {ok: true, type, length: 1, truncated: false, value: '(line-index 0)'},
  ])
}

function checkBagPreviews() {
  const empty = '((bag/empty i32/T))'
  const copies = n => '(match (bag/maybe-put-count ' + empty + ' 4 ' + n + ') ((Some b) b) ((None) (trap)))'
  const ordered = '(bag/add ' + copies(2) + ' -7)'
  const nested = '(bag/add ((bag/empty (list/T i32/T))) (list/of-array (array/repeat 8 16)))'
  const wrap = (n, expr) => '(array/literal _ '.repeat(n) + expr + ')'.repeat(n)
  const input = [empty, ordered, copies(16), copies(2147483647), nested, wrap(15, ordered), wrap(16, ordered),
    wrap(16, empty), wrap(16, '((bag/empty (-> i32/T)))'), '(bag/add ((bag/empty text/T)) "λ🙂")'].join('\n')
  const output = invoke(['eval', '--import', 'std/bag', '--import', 'std/list', '--stdio'], {input})
  const replies = output.trimEnd().split('\n').map(line => JSON.parse(line))
  const bag = (length, value, truncated = false) => ({ok: true, type: '(bag/T i32/T)', length, value, truncated})
  const deep = (n, value, truncated) => ({ok: true, type: '(array/T '.repeat(n) + '(bag/T i32/T)' + ')'.repeat(n),
    length: 1, value: '['.repeat(n) + value + ']'.repeat(n), truncated})
  const prefix = '(bag' + ' 4'.repeat(16)
  assert.deepEqual(replies, [
    bag(0, '(bag)'), bag(3, '(bag -7 4 4)'), bag(16, prefix + ')'), bag(2147483647, prefix + ' … 2147483631 more)', true),
    {ok: true, type: '(bag/T (list/T i32/T))', length: 1, truncated: true, value: '(bag (list' + ' 8'.repeat(15) + ' …))'},
    deep(15, '(bag -7 … 2 more)', true), deep(16, '(bag … 3 more)', true), deep(16, '(bag)', false),
    {ok: false, diagnostic: 'cannot display evaluation result of type ' +
      '(array/T '.repeat(16) + '(bag/T (-> i32/T))' + ')'.repeat(16)},
    {ok: true, type: '(bag/T text/T)', length: 1, value: '(bag "λ🙂")', truncated: false},
  ])
}

function checkSortedArrayPreviews() {
  const args = ['eval', '--import', 'std/sorted-array', '--import', 'std/order']
  const type = '(sorted-array/T i32/T i32/T)'
  const build = items => '(sorted-array/of-array ' + items + ' (lambda [x] x))'
  const repeat = n => build('(array/repeat 7 ' + n + ')')
  assert.equal(invoke([...args, build('(array/literal _ 3 1 2)')]), '(sorted-array 1 2 3) : ' + type + '\n')
  const nested = '(sorted-array/of-array (array/repeat (array/repeat 2 14) 2) (lambda [_] 0))'
  const hidden = '(sorted-array/of-array-with (array/literal _ 2 1) (lambda [x] (lambda [] i32/T x)) ' +
    '(lambda [_ _] (variant order/T Equal)))'
  const unsupported = '(sorted-array/of-array (array/literal (-> i32/T)) (lambda [_] 0))'
  const functions = '(sorted-array/T (-> i32/T) i32/T)'
  assert.equal(invoke([...args, '--type', unsupported]), functions + '\n')
  const impure = '(sorted-array/of-array (array/literal _ 1) (lambda [x] (do (cli/println x) x)))'
  assert.match(invoke([...args, '--import', 'std/cli', impure], {status: 1}), /cannot verify :effects \[\]: .*cli\/println/)
  const input = [build('(array/literal i32/T)'), lockedSortedArray, repeat(16), repeat(19), nested, hidden, unsupported,
    '(sorted-array/of-array (array/literal _ "λ🙂") (lambda [_] 0))'].join('\n')
  const output = invoke([...args, '--stdio'], {input})
  const snapshot = (length, value, truncated = false) => ({ok: true, type, length, value, truncated})
  const prefix = '(sorted-array' + ' 7'.repeat(16)
  assert.deepEqual(output.trimEnd().split('\n').map(line => JSON.parse(line)), [
    snapshot(0, '(sorted-array)'), snapshot(4, '(sorted-array 3 1 2 4)'),
    snapshot(16, prefix + ')'), snapshot(19, prefix + ' … 3 more)', true),
    {ok: true, type: '(sorted-array/T (array/T i32/T) i32/T)', length: 2, truncated: true,
      value: '(sorted-array [2' + ' 2'.repeat(13) + '] [… 14 more])'},
    {ok: true, type: '(sorted-array/T i32/T (-> i32/T))', length: 2, truncated: false, value: '(sorted-array 2 1)'},
    {ok: false, diagnostic: 'cannot display evaluation result of type ' + functions},
    {ok: true, type: '(sorted-array/T text/T i32/T)', length: 1, truncated: false, value: '(sorted-array "λ🙂")'},
  ])
}

async function checkSnapshotPreviews() {
  const args = ['eval', '--import', 'std/map', '--import', 'std/set', '--import', 'std/iter',
    '--import', 'std/bitset', '--import', 'std/digraph', '--import', 'std/option', '--import', 'std/radix-trie']
  const item = '(let m ((map/create i32/T text/T)) (do (map/put m 2 "first") (map/put m 2 "λ🙂") m))'
  assert.equal(invoke([...args, item]), '(map [2 "λ🙂"]) : (map/T i32/T text/T)\n')
  const table = '(let m ((map/create i32/T i32/T)) (do (iter/for-each (iter/range 0 10) (lambda [x] (map/put m x (+ x 1)))) m))'
  const values = n => '(set/of-iter (iter/range 0 ' + n + '))'
  const sparse = '(let s ' + values(100) + ' (do (iter/for-each (iter/range 0 99) (lambda [x] (do (set/remove s x) ()))) s))'
  const nested = '(let m ((map/create text/T (set/T i32/T))) (do (map/put m "k" ' + values(18) + ') m))'
  const wrap = (n, expr) => '(array/literal _ '.repeat(n) + expr + ')'.repeat(n)
  const bits = (...indices) => '(match (bitset/create 4096) ((Some b) (do ' +
    indices.map(i => '(bitset/insert b ' + i + ') ').join('') + 'b)) (_ (trap)))'
  const dense = bits(...Array.from({length: 20}, (_, i) => 19 - i))
  const graph = '(let g ((digraph/create i32/T)) (do (digraph/add-node g 4) ' +
    '(digraph/connect g 2 2) (digraph/connect g 2 1) (digraph/connect g 2 1) g))'
  const nodes = (n, key = 'i') => '(let g ((digraph/create i32/T)) (do (iter/for-each (iter/range 0 ' + n +
    ') (lambda [i] (do (digraph/add-node g ' + key + ') ()))) g))'
  const key = '(let g ((digraph/create (option/T i32/T))) (do (digraph/add-node g (variant _ Some 4)) g))'
  const trie = '(let t (radix-trie/create) (do (radix-trie/insert t "") (radix-trie/insert t "🙂") (radix-trie/insert t "🙂") t))'
  const keys = (n, code = '97', size = '(+ i 1)') => '(radix-trie/of-iter (iter/map (iter/range 0 ' + n +
    ') (lambda [i] (ref/cast text/T (u16-array/repeat ' + code + ' ' + size + ')))))'
  const input = ['((map/create i32/T i32/T))', values(0), table, values(20), sparse, nested,
    wrap(15, table), wrap(16, item), wrap(16, '((map/create i32/T (-> i32/T)))'), item,
    bits(2048, 31, 31, 2047), bits(4095), dense, wrap(16, dense), '(ref/null bitset/T)', bits(32, 1),
    '((digraph/create i32/T))', nodes(16), nodes(20), nodes(65, '(+ 64 (* 128 i))'),
    wrap(1, nodes(20)), wrap(15, key), wrap(16, graph), '(ref/null (digraph/T i32/T))',
    '(ref/null (digraph/T (-> i32/T)))', graph,
    '(radix-trie/create)', trie, keys(20), keys(65, '(+ 64 (* 128 i))', '1'), keys(1, '97', '100000'),
    '(array/repeat ' + keys(14) + ' 2)', wrap(16, trie), '(ref/null radix-trie/T)'].join('\n')
  const replies = invoke([...args, '--stdio'], {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  const view = (type, length, value, truncated = false) => ({ok: true, type, length, value, truncated})
  const map = '(map/T i32/T i32/T)'
  const set = '(set/T i32/T)'
  const network = '(digraph/T i32/T)'
  const routes = n => Array.from({length: n}, (_, i) => JSON.stringify('a'.repeat(i + 1))).join(' ')
  const prefix = n => Array.from({length: n}, (_, i) => i).join(' ')
  const pairs = Array.from({length: 8}, (_, i) => '[' + i + ' ' + (i + 1) + ']').join(' ')
  assert.deepEqual(replies, [
    view(map, 0, '(map)'), view(set, 0, '(set)'),
    view(map, 10, '(map ' + pairs + ' … 2 more)', true),
    view(set, 20, '(set ' + prefix(16) + ' … 4 more)', true),
    view(set, 1, '(set … 1 more)', true),
    view('(map/T text/T (set/T i32/T))', 1, '(map ["k" (set ' + prefix(14) + ' … 4 more)])', true),
    view('(array/T '.repeat(15) + map + ')'.repeat(15), 1, '['.repeat(15) + '(map [0 …] … 9 more)' + ']'.repeat(15), true),
    view('(array/T '.repeat(16) + '(map/T i32/T text/T)' + ')'.repeat(16), 1, '['.repeat(16) + '(map … 1 more)' + ']'.repeat(16), true),
    {ok: false, diagnostic: 'cannot display evaluation result of type ' +
      '(array/T '.repeat(16) + '(map/T i32/T (-> i32/T))' + ')'.repeat(16)},
    view('(map/T i32/T text/T)', 1, '(map [2 "λ🙂"])'),
    view('bitset/T', 3, '(bitset 31 2047 … 1 more)', true),
    view('bitset/T', 1, '(bitset … 1 more)', true),
    view('bitset/T', 20, '(bitset ' + prefix(16) + ' … 4 more)', true),
    view('(array/T '.repeat(16) + 'bitset/T' + ')'.repeat(16), 1, '['.repeat(16) + '(bitset … 20 more)' + ']'.repeat(16), true),
    {ok: true, type: '(Nullable bitset/T)', value: 'null'},
    view('bitset/T', 2, '(bitset 1 32)'),
    view(network, 0, '(digraph)'),
    view(network, 16, '(digraph ' + prefix(16) + ')'),
    view(network, 20, '(digraph ' + prefix(16) + ' … 4 more)', true),
    view(network, 65, '(digraph … 65 more)', true),
    view('(array/T ' + network + ')', 1, '[(digraph ' + prefix(15) + ' … 5 more)]', true),
    view('(array/T '.repeat(15) + '(digraph/T (option/T i32/T))' + ')'.repeat(15), 1,
      '['.repeat(15) + '(digraph (Some …))' + ']'.repeat(15), true),
    view('(array/T '.repeat(16) + network + ')'.repeat(16), 1, '['.repeat(16) + '(digraph … 3 more)' + ']'.repeat(16), true),
    {ok: true, type: '(Nullable (digraph/T i32/T))', value: 'null'},
    {ok: false, diagnostic: 'cannot display evaluation result of type (Nullable (digraph/T (-> i32/T)))'},
    view(network, 3, '(digraph 1 2 4)'),
    view('radix-trie/T', 0, '(radix-trie)'),
    view('radix-trie/T', 2, '(radix-trie "" "🙂")'),
    view('radix-trie/T', 20, '(radix-trie ' + routes(16) + ' … 4 more)', true),
    view('radix-trie/T', 65, '(radix-trie … 65 more)', true),
    view('radix-trie/T', 1, '(radix-trie "' + 'a'.repeat(128) + '"…)', true),
    view('(array/T radix-trie/T)', 2, '[(radix-trie ' + routes(14) + ') (radix-trie … 14 more)]', true),
    view('(array/T '.repeat(16) + 'radix-trie/T' + ')'.repeat(16), 1,
      '['.repeat(16) + '(radix-trie … 2 more)' + ']'.repeat(16), true),
    {ok: true, type: '(Nullable radix-trie/T)', value: 'null'},
  ])
  const session = evaluationSession(compiler, ['std/map', 'std/digraph', 'std/radix-trie'])
  try {
    const accessors = async (depth, expression = item) => {
      const reply = await session.compile(wrap(depth, expression))
      if (depth === 16) assert.equal(reply.reader, undefined)
      const module = new WebAssembly.Module(Buffer.from(reply.wasm, 'base64'))
      return WebAssembly.Module.exports(module).map(entry => entry.name)
    }
    const last = await accessors(15)
    assert.ok(last.includes('entry15-0') && !last.includes('entry15-1'))
    for (const expression of [item, graph, trie]) {
      const end = await accessors(16, expression)
      assert.ok(end.includes('size16') && !end.includes('preview16') && !end.includes('count16') && !end.includes('entry16-0'))
    }
  } finally {
    session.close()
  }
}

function checkTreePreviews() {
  const empty = '((rb-tree/empty i32/T text/T))'
  const copies = n => '(match (rb-tree/maybe-put-count ' + empty + ' 2 "b" ' + n + ') ((Some t) t) ((None) (trap)))'
  const ordered = '(rb-tree/put ' + copies(2) + ' 1 "a")'
  const nested = '(rb-tree/put ((rb-tree/empty i32/T (array/T bool/T))) 4 (array/repeat true 15))'
  const wrap = n => '(array/literal _ '.repeat(n) + ordered + ')'.repeat(n)
  const longKey = '(rb-tree/put ((rb-tree/empty (list/T i32/T) bool/T)) (list/of-array (array/repeat 1 15)) true)'
  const input = [empty, ordered, copies(1000000), nested, wrap(15), wrap(16), copies(8), longKey].join('\n')
  const output = invoke(['eval', '--import', 'std/rb-tree', '--import', 'std/list', '--stdio'], {input})
  const replies = output.trimEnd().split('\n').map(line => JSON.parse(line))
  const tree = (length, value, truncated = false) => ({ok: true, type: '(rb-tree/T i32/T text/T)', length, value, truncated})
  const prefix = '(rb-tree' + ' [2 "b"]'.repeat(8)
  assert.deepEqual(replies.slice(0, 3), [
    tree(0, '(rb-tree)'), tree(3, '(rb-tree [1 "a"] [2 "b"] [2 "b"])'),
    tree(1000000, prefix + ' … 999992 more)', true),
  ])
  assert.deepEqual(replies[3], {ok: true, type: '(rb-tree/T i32/T (array/T bool/T))', length: 1,
    value: '(rb-tree [4 [' + 'true '.repeat(14) + '… 1 more]])', truncated: true})
  assert.equal(replies[4].value, '['.repeat(15) + '(rb-tree [1 …] … 2 more)' + ']'.repeat(15))
  assert.equal(replies[5].value, '['.repeat(16) + '(rb-tree … 3 more)' + ']'.repeat(16))
  assert.deepEqual(replies[6], tree(8, prefix + ')'))
  assert.deepEqual(replies[7], {ok: true, type: '(rb-tree/T (list/T i32/T) bool/T)', length: 1,
    value: '(rb-tree [(list' + ' 1'.repeat(15) + ') …])', truncated: true})
}

async function checkVectorPreviews() {
  const args = ['eval', '--import', 'std/vector', '--import', 'std/iter']
  const range = n => '(vector/of-iter (iter/range 0 ' + n + '))'
  const type = '(vector/T i32/T)'
  const nest = n => '(array/literal _ '.repeat(n) + range(3) + ')'.repeat(n)
  const prefix = Array.from({length: 16}, (_, i) => i).join(' ')
  assert.equal(invoke([...args, range(3)]), '(vector 0 1 2) : ' + type + '\n')
  const input = ['((vector/create i32/T))', range(3), range(16), range(19), nest(16),
    '(array/repeat ' + range(14) + ' 2)', range(1), '((vector/create (-> i32/T)))',
    '(let v ((vector/create v128/T)) (do (vector/push v (i32x4/splat 1)) v))'].join('\n')
  const replies = invoke([...args, '--stdio'], {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  const vector = (length, value, truncated = false) => ({ok: true, type, length, value, truncated})
  assert.deepEqual(replies.slice(0, 4), [
    vector(0, '(vector)'), vector(3, '(vector 0 1 2)'),
    vector(16, '(vector ' + prefix + ')'), vector(19, '(vector ' + prefix + ' … 3 more)', true),
  ])
  assert.equal(replies[4].value, '['.repeat(16) + '(vector … 3 more)' + ']'.repeat(16))
  assert.deepEqual(replies[5], {ok: true, type: '(array/T ' + type + ')', length: 2, truncated: true,
    value: '[(vector 0 1 2 3 4 5 6 7 8 9 10 11 12 13) (vector … 14 more)]'})
  assert.deepEqual(replies[6], vector(1, '(vector 0)'))
  assert.deepEqual(replies[7], {ok: false, diagnostic: 'cannot display evaluation result of type (vector/T (-> i32/T))'})
  assert.deepEqual(replies[8], {ok: true, type: '(vector/T v128/T)', length: 1, truncated: true,
    value: '(vector [' + '0x01 0x00 0x00 0x00 '.repeat(3) + '0x01 0x00 0x00 … 1 more])'})
  const session = evaluationSession(compiler, ['std/vector', 'std/iter'])
  try {
    const deep = await session.compile(nest(16))
    const module = new WebAssembly.Module(Buffer.from(deep.wasm, 'base64'))
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    assert.ok(names.includes('size16') && !names.includes('item16'))
  } finally {
    session.close()
  }
}

async function checkListPreviews() {
  const args = ['eval', '--import', 'std/list']
  const type = '(list/T i32/T)'
  const empty = '((list/empty i32/T))'
  const many = n => '(list/of-array (array/repeat 7 ' + n + '))'
  const nest = expr => '(array/literal _ '.repeat(16) + expr + ')'.repeat(16)
  const full = '(list' + ' 7'.repeat(16)
  const cases = [
    [empty, '(list)', false],
    ['(list/of-array (array/literal i32/T 3 1 2))', '(list 3 1 2)', false],
    [many(16), full + ')', false],
    [many(5000), full + ' …)', true],
    [many(1), '(list 7)', false],
  ]
  checkPrinted(args, cases.map(([expr, value]) => [expr, value + ' : ' + type]))
  const nested = '(list/of-array (array/repeat ' + many(14) + ' 2))'
  const input = [...cases.map(([expr]) => expr), nested, nest(empty), nest(many(1)),
    '((list/empty (-> i32/T)))'].join('\n')
  const output = invoke([...args, '--stdio'], {input})
  const replies = output.trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies.splice(0, cases.length), cases.map(([, value, truncated]) =>
    ({ok: true, type, value, truncated})))
  assert.deepEqual(replies[0], {ok: true, type: '(list/T ' + type + ')',
    value: '(list (list' + ' 7'.repeat(14) + ') (list …))', truncated: true})
  for (const [i, value] of ['(list)', '(list …)'].entries()) {
    assert.equal(replies[i + 1].value, '['.repeat(16) + value + ']'.repeat(16))
    assert.equal(replies[i + 1].truncated, i === 1)
  }
  assert.deepEqual(replies[3], {ok: false, diagnostic: 'cannot display evaluation result of type (list/T (-> i32/T))'})
  const session = evaluationSession(compiler, ['std/list'])
  try {
    const deep = await session.compile(nest(many(1)))
    const module = new WebAssembly.Module(Buffer.from(deep.wasm, 'base64'))
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    assert.ok(names.includes('empty16') && !names.includes('head16') && !names.includes('tail16'))
  } finally {
    session.close()
  }
}

async function checkPairPreviews() {
  const args = ['eval', '--import', 'std/text']
  const split = '(std/option/T (std/pair/T text/T text/T))'
  checkPrinted(args, [
    ['(text/split-once "a=b" "=")', '(Some (Pair "a" "b")) : ' + split],
    ['(text/split-once "a" "=")', '(None) : ' + split],
  ])

  const pair = '(pair/make 42 "hi")'
  const nest = n => '(array/literal _ '.repeat(n) + pair + ')'.repeat(n)
  const input = [pair, '(pair/make (array/repeat 1 14) false)', '(pair/make (array/repeat 1 15) false)',
    nest(15), nest(16), '(pair/make (pair/make true ()) (ref/null text/T))'].join('\n')
  const output = invoke(['eval', '--import', 'std/pair', '--stdio'], {input})
  const replies = output.trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies[0], {ok: true, type: '(pair/T i32/T text/T)', value: '(Pair 42 "hi")', truncated: false})
  assert.deepEqual(replies.map(({value, truncated}) => [value, truncated]), [
    ['(Pair 42 "hi")', false],
    ['(Pair [' + '1 '.repeat(13) + '1] false)', false],
    ['(Pair [' + '1 '.repeat(14) + '1] …)', true],
    ['['.repeat(15) + '(Pair 42 …)' + ']'.repeat(15), true],
    ['['.repeat(16) + '(Pair … …)' + ']'.repeat(16), true],
    ['(Pair (Pair true ()) null)', false],
  ])

  const session = evaluationSession(compiler, ['std/pair'])
  try {
    const deep = await session.compile(nest(15))
    const module = new WebAssembly.Module(Buffer.from(deep.wasm, 'base64'))
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    assert.ok(names.includes('first15'))
    assert.ok(!names.includes('second15') && !names.includes('unit') && !names.includes('length'))
  } finally {
    session.close()
  }
}

async function checkResultPreviews() {
  const args = ['eval', '--import', 'std/utf8']
  const decoded = '(std/result/T text/T i32/T)'
  checkPrinted(args, [
    ['(utf8/decode (byte-array/literal 65))', '(Ok "A") : ' + decoded],
    ['(utf8/decode (byte-array/literal 65 255))', '(Err 1) : ' + decoded],
  ])
  const type = '(result/T (array/T i32/T) (option/T text/T))'
  const ok = `(variant ${type} Ok (array/literal _ 1 2))`
  const err = `(variant ${type} Err (variant _ Some "bad"))`
  const nest = value => '(array/literal _ '.repeat(16) + value + ')'.repeat(16)
  const unsupported = '(result/T i32/T (-> i32/T i32/T))'
  const input = [ok, err, `(array/literal _ ${ok} ${err})`, nest(err),
    `(variant ${unsupported} Ok (i32// 1 0))`, '(variant (result/T i32/T bool/T) Err false)'].join('\n')
  const output = invoke(['eval', '--import', 'std/result', '--import', 'std/option', '--timeout', '100', '--stdio'], {input})
  assert.deepEqual(output.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, type, value: '(Ok [1 2])', truncated: false},
    {ok: true, type, value: '(Err (Some "bad"))', truncated: false},
    {ok: true, type: `(array/T ${type})`, value: '[(Ok [1 2]) (Err (Some "bad"))]', length: 2, truncated: false},
    {ok: true, type: '(array/T '.repeat(16) + type + ')'.repeat(16), length: 1, truncated: true,
      value: '['.repeat(16) + '(Err …)' + ']'.repeat(16)},
    {ok: false, diagnostic: 'cannot display evaluation result of type ' + unsupported},
    {ok: true, type: '(result/T i32/T bool/T)', value: '(Err false)', truncated: false},
  ])
  const session = evaluationSession(compiler, ['std/result', 'std/option'])
  try {
    const option = ['enum', 2, [['None', []], ['Some', ['text/T']]]]
    assert.deepEqual((await session.compile(ok)).shape, ['enum', 0, [['Ok', [['array', 1, 'i32/T']]], ['Err', [option]]]])
    const deep = await session.compile(nest(err))
    let shape = deep.shape
    for (let i = 0; i < 16; i++) shape = shape[2]
    assert.deepEqual(shape, ['enum', 16, [['Ok', [null]], ['Err', [null]]]])
    const module = new WebAssembly.Module(Buffer.from(deep.wasm, 'base64'))
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    assert.deepEqual(names.filter(name => /^(?:tag16$|payload16-)/.test(name)), ['tag16'])
  } finally {
    session.close()
  }

  // Both evaluating twice and reading the inactive branch trap.
  const path = join(work, 'outcome.dx')
  writeFileSync(path, `(import std/result)
(global (mut evaluated) bool/T false)
(export/fn value [] (result/T i32/T bool/T)
  (if (global/get evaluated) (trap)
    (do (global/set evaluated true) (variant _ Err true))))
(export/fn tag0 [(a (result/T i32/T bool/T))] i32/T (match a ((Ok _) 0) ((Err _) 1)))
(export/fn payload0-0-0 [(a (result/T i32/T bool/T))] i32/T (trap))
(export/fn payload0-1-0 [(a (result/T i32/T bool/T))] bool/T (match a ((Err v) v) (_ (trap))))`, {flag: 'wx'})
  const wasm = compileStandalone(compiler, path, 'module').toString('base64')
  const shape = ['enum', 0, [['Ok', ['i32/T']], ['Err', ['bool/T']]]]
  assert.deepEqual(execute({wasm, type: '(result/T i32/T bool/T)', shape, limit: 16}),
    {ok: true, type: '(result/T i32/T bool/T)', value: '(Err true)', truncated: false})
}

async function checkEvaluationEdits() {
  const {evaluationSession} = await import(join(checkout, 'tools/standalone-session.mjs'))
  const entry = join(checkout, 'std/sample.dx')
  const file = join(checkout, 'std/leaf.dx')
  const twin = join(checkout, 'std/twin.dx')
  const text = n => `(export/fn number [] i32/T ${n})`
  writeFileSync(entry, '(import std/leaf) (export/fn read [] i32/T (leaf/number))', {flag: 'wx'})
  writeFileSync(file, text(41), {flag: 'wx'})
  writeFileSync(twin, text(42), {flag: 'wx'})
  const session = evaluationSession(compiler, ['std/sample'])
  const expression = '(sample/read)'
  async function value() {
    const result = await session.compile(expression)
    assert.equal(result.ok, true, result.diagnostic)
    const module = new WebAssembly.Module(Buffer.from(result.wasm, 'base64'))
    return new WebAssembly.Instance(module).exports.value()
  }
  try {
    assert.equal(await value(), 41)
    assert.deepEqual(await session.type(expression), {ok: true, type: 'i32/T'})
    // A library location can be further into its source than the complete expression.
    writeFileSync(file, '; ' + 'x'.repeat(128) + '\n' + text(false))
    const failure = {ok: false, diagnostic: 'std/leaf.dx:2:28: function result expects i32/T, got bool/T'}
    assert.deepEqual(await session.type(expression), failure)
    assert.deepEqual(await session.compile(expression), failure)
    // A multibyte character straddles the first comparison block.
    // Equal lengths and timestamps still require checking the rest of the file.
    const prefix = '; ' + 'x'.repeat(4093) + 'π\n'
    for (const n of [41, 42]) {
      writeFileSync(file, prefix + text(n))
      utimesSync(file, 123456789, 123456789)
      assert.equal(await value(), n)
    }
    const malformed = Buffer.from(prefix + text(42))
    malformed[4096] = 0xff
    writeFileSync(file, malformed)
    utimesSync(file, 123456789, 123456789)
    assert.match((await session.type(expression)).diagnostic, /std\/leaf\.dx: invalid UTF-8 at byte 4095$/)
    writeFileSync(file, text(42))
    assert.equal(await value(), 42)
    rmSync(file)
    symlinkSync('twin.dx', file)
    assert.match((await session.type(expression)).diagnostic, /std\/leaf\.dx: cannot read/)
    rmSync(file)
    assert.match((await session.type(expression)).diagnostic, /std\/leaf\.dx: not found/)
    writeFileSync(file, text(43), {flag: 'wx'})
    assert.equal(await value(), 43)
  } finally {
    session.close()
    for (const path of [entry, file, twin]) rmSync(path, {force: true})
  }
}

function checkEvaluationImports() {
  const resolve = '(path/resolve "src/lib" "../main.dx")'
  const args = ['eval', '--import', 'std/path']
  assert.match(invoke(['eval', resolve], {status: 1}), /unbound name 'path\/resolve'/)
  for (const name of ['answer', '../answer', 'std/../answer', 'std/path.dx', 'std/a/b', 'std/path\ncheck']) {
    for (const mode of [[], ['--type']]) {
      assert.match(invoke(['eval', ...mode, '--import', name, '42'], {status: 2}), /--import expects/)
    }
  }
  assert.match(invoke(['eval', '--import', 'std/missing', '42'], {status: 1}), /std\/missing\.dx: not found/)
  // A workspace directory with the same spelling cannot replace the installation's standard library.
  const shadow = join(app, 'std')
  mkdirSync(shadow)
  try {
    writeFileSync(join(shadow, 'path.dx'), 'invalid source', {flag: 'wx'})
    assert.equal(invoke([...args, resolve], {selected: ''}), '"src/main.dx" : text/T\n')
    assert.equal(invoke([...args, '--type', resolve]), 'text/T\n')
    assert.match(invoke([...args, '(answer/get)'], {status: 1}), /unbound name 'answer\/get'/)
  } finally {
    rmSync(shadow, {recursive: true})
  }
  // The same higher-order function needs a new host proof for each callback.
  const map = body => `(array/map (array/literal _ 1) (lambda [x] ${body}))`
  const callbacks = [map('(+ x 1)'), map('(do (cli/println "hi") x)'), map('(+ x 2)')]
  const replies = invoke(['eval', '--import', 'std/array', '--import', 'std/cli', '--stdio'],
    {input: callbacks.join('\n')}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.equal(replies[0].value, '[2]')
  assert.match(replies[1].diagnostic, /cannot verify :effects \[\]: .*cli\/println/)
  assert.equal(replies[2].value, '[3]')
  const relative = '(path/maybe-relative "a" "b")'
  assert.equal(invoke(['eval', '--type', '--import', 'std/path', relative]), '(std/option/T text/T)\n')
  const input = [`(option/value-or ${relative} "missing")`, '(path/resolve 1 "x")', resolve].join('\n')
  const output = invoke([...args, '--import', 'std/option', '--timeout', '100', '--stdio'], {input})
  assert.deepEqual(output.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, type: 'text/T', value: '"../b"'},
    {ok: false, diagnostic: "<eval>:1:15: argument 1 of 'path/resolve' expects text/T, got i32/T"},
    {ok: true, type: 'text/T', value: '"src/main.dx"'},
  ])
  for (const mode of [[], ['--type']]) {
    assert.match(invoke(['eval', '--import', 'std/cli', ...mode, '(cli/args)'], {status: 1}),
      /cannot verify :effects \[\]: .*cli\/args .*wasi_snapshot_preview1/)
  }
}

// An open reader must retain the previous artifact until it reopens the published path.
function checkPublication() {
  if (process.platform !== 'linux' || process.arch !== 'x64') return
  const dir = mkdtempSync(join(app, 'publish '))
  const blocked = mkdtempSync(join(work, 'failed copy '))
  const input = '(export/fn value [] i32/T 42)'
  const prior = Buffer.from('previous artifact')
  try {
    // Stop a copy after its first bytes, before the destination can be renamed.
    writeFileSync(join(blocked, 'cp'), `#!/bin/bash
if [[ $2 == */command.wasm || $2 == */command.wat ]]; then
  printf partial >"$3"
  exit 17
fi
exec "$REAL_CP" "$@"
`, {flag: 'wx', mode: 0o755})
    for (const format of ['wasm', 'wat']) {
      const name = '-artifact.' + format
      const path = join(dir, name)
      const args = ['build', '--module', '-', '--format', format, '-o', path]
      const run = extra => spawnSync(dx, args, {cwd: app, input, env: {...env, ...extra}, encoding: 'utf8'})
      writeFileSync(path, prior, {flag: 'wx', mode: 0o600})
      const failed = run({PATH: blocked + ':' + env.PATH, REAL_CP: join(bin, 'cp')})
      assert.equal(failed.status, 1, failed.stderr)
      assert.deepEqual(readFileSync(path), prior)
      assert.deepEqual(readdirSync(dir), [name])
      const reader = openSync(path, 'r')
      try {
        const result = run({})
        assert.equal(result.status, 0, result.stderr)
        assert.deepEqual(readFileSync(reader), prior)
        assert.equal(lstatSync(path).mode & 0o777, 0o600)
        const stdout = execFileSync(dx, [...args.slice(0, -1), '-'], {cwd: app, input, env})
        assert.deepEqual(readFileSync(path), stdout)
      } finally {
        closeSync(reader)
      }
      rmSync(path)
      const other = join(dir, 'unrelated')
      writeFileSync(other, prior, {flag: 'wx'})
      symlinkSync(other, path)
      assert.equal(run({}).status, 2)
      assert.ok(lstatSync(path).isSymbolicLink())
      assert.deepEqual(readFileSync(other), prior)
      rmSync(path)
      rmSync(other)
      symlinkSync(compiler, path)
      assert.equal(run({}).status, 2)
      rmSync(path)
      linkSync(compiler, path)
      assert.equal(run({}).status, 2)
      rmSync(path)
      assert.deepEqual(readdirSync(dir), [])
    }
    // Move the parent after the binary has been assembled and before the final rename.
    rmSync(join(blocked, 'cp'))
    writeFileSync(join(blocked, 'mv'), `#!/bin/bash
for last in "$@"; do :; done
if [[ $last == *result.wasm ]]; then
  "$REAL_MV" "$ORIGINAL" "$MOVED" || exit 18
  "$REAL_MV" "$REPLACEMENT" "$ORIGINAL" || exit 19
fi
exec "$REAL_MV" "$@"
`, {flag: 'wx', mode: 0o755})
    const original = join(dir, 'destination')
    const moved = join(dir, 'moved')
    const replacement = join(dir, 'replacement')
    mkdirSync(original)
    mkdirSync(replacement)
    const destination = join(original, 'result.wasm')
    writeFileSync(join(replacement, 'result.wasm'), prior, {flag: 'wx'})
    writeFileSync(join(dir, 'value.dx'), input, {flag: 'wx'})
    const result = spawnSync(dx, ['build', '--module', 'value.dx', '-o', 'destination/result.wasm'], {
      cwd: dir, encoding: 'utf8',
      env: {...env, PATH: blocked + ':' + env.PATH + ':' + process.env.PATH, REAL_MV: join(bin, 'mv'),
        ORIGINAL: original, MOVED: moved, REPLACEMENT: replacement},
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(readFileSync(destination), prior)
    assert.deepEqual(readdirSync(moved), ['result.wasm'])
    const bytes = readFileSync(join(moved, 'result.wasm'))
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.value(), 42)
  } finally {
    rmSync(dir, {recursive: true})
    rmSync(blocked, {recursive: true})
  }
}

// Compare both mapped artifacts with the general runner at each physical destination.
function checkMappedLibrary(workspace) {
  const root = mkdtempSync(join(app, 'mapped library '))
  const provider = join(root, 'provider')
  const consumer = workspace ? join(root, 'consumer') : root
  const flags = workspace ? ['--workspace', root] : []
  const entry = join(consumer, 'main.dx')
  const source = join(provider, 'api.dx')
  const general = {...env, PATH: process.env.PATH, DX_COMPILER: compiler}
  try {
    mkdirSync(provider)
    mkdirSync(join(root, 'out'))
    if (workspace) mkdirSync(consumer)
    const path = workspace ? '../provider' : 'provider'
    writeFileSync(join(consumer, 'lib.dx'), `(library "sample" (depend dep (path "${path}")))`, {flag: 'wx'})
    writeFileSync(join(provider, 'lib.dx'), '(library "provider" (expose api))', {flag: 'wx'})
    writeFileSync(source, '(export/fn fail [] unit/T (trap))', {flag: 'wx'})
    writeFileSync(entry, '(import dep/api) (fn main [] unit/T (api/fail))', {flag: 'wx'})
    for (const output of [join(root, 'main.wasm'), join(root, 'out', 'λ #.wasm')]) {
      const args = ['build', ...flags, '--source-map', entry, '-o', output]
      execFileSync(dx, args, {cwd: app, env: general})
      const pair = [output, output + '.map']
      const reference = pair.map(file => readFileSync(file))
      for (const file of pair) rmSync(file)
      assert.equal(invoke(args, {selected: ''}), '')
      assert.deepEqual(pair.map(file => readFileSync(file)), reference)
    }
    writeFileSync(source, '(import std/clock) (export/fn fail [] unit/T (do (clock/now) ()))')
    const clock = invoke(['run', ...flags, '--source-map', entry], {selected: '', status: 1})
    assert.equal(clock, 'Monotonic clock access requires --allow-clock\n')
  } finally {
    rmSync(root, {recursive: true})
  }
}

// Compile the staged bytes without starting the guest, even when wasm-tools is absent.
function checkStreamValidation() {
  const output = join(app, 'validated output.wasm')
  const temp = mkdtempSync(join(work, 'validation '))
  const args = ['build', '-', '-o', output]
  try {
    invoke(args, {input: '(fn main [] unit/T (trap))'})
    const saved = readFileSync(output)
    assert.ok(WebAssembly.validate(saved))
    const module = execFileSync(dx, ['build', '--module', '-'], {cwd: app, env, input: '(export/fn answer [] i32/T 42)'})
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(module)).exports.answer(), 42)
    // An older validator can reject the feature flags before inspecting the module.
    writeFileSync(join(temp, 'wasm-tools'), '#!/bin/bash\nexit 2\n', {flag: 'wx', mode: 0o755})
    const path = temp + ':' + bin
    assert.deepEqual(execFileSync(dx, ['build', '-'], {cwd: app, env: {...env, PATH: path},
      input: '(fn main [] unit/T (trap))'}), saved)
    const fake = join(temp, 'fake')
    writeFileSync(join(temp, 'wasmtime'), '#!/bin/bash\n' +
      'if [[ $1 == compile ]]; then exec "$REAL" "$@"; fi\ncat "$FAKE"\n', {flag: 'wx', mode: 0o755})
    const child = {...env, PATH: path, REAL: join(bin, 'wasmtime'), FAKE: fake}
    for (const bytes of [Buffer.from('(module)'), saved.subarray(0, 6), saved.subarray(0, 7),
      Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]), Buffer.concat([saved.subarray(0, 8), Buffer.from([1])])]) {
      writeFileSync(fake, bytes, {flag: 'wx'})
      const failed = spawnSync(dx, args, {cwd: app, env: child, input: '', encoding: 'utf8'})
      assert.equal(failed.status, 1, failed.stderr)
      assert.equal(failed.stdout, '')
      if (bytes.length <= 8) assert.equal(failed.stderr, 'Invalid standalone Wasm output\n')
      else assert.match(failed.stderr, /[Ee]rror/)
      assert.deepEqual(readFileSync(output), saved)
      rmSync(fake)
    }
  } finally {
    rmSync(temp, {recursive: true, force: true})
    rmSync(output, {force: true})
  }
}

// Verify the standalone import classifier with an isolated process operation.
function checkStandaloneProcessRouting() {
  const dir = mkdtempSync(join(work, 'process routing '))
  try {
    for (const input of [
      '(export/import/fn job "dx_process_v1" "job" [i32/T i32/T i32/T i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (job 0 0 0 0 0) ()))',
      '(export/import/fn child "dx_process_v1" "child" [i32/T i32/T i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (child 0 0 0 0) ()))',
      '(export/import/fn pipeline "dx_process_v1" "pipeline" [i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (pipeline 0 0) ()))',
      '(export/import/fn collect "dx_process_v1" "capture-output" [i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (collect 0 0) ()))',
      '(export/import/fn streams "dx_process_v1" "streams" [i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (streams 0 0) ()))',
      '(export/import/fn record "dx_process_v1" "read-record" [i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (record 10 1) ()))',
      '(export/import/fn batch "dx_process_v1" "pipeline-with-timeout" [i32/T i32/T i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (batch 0 0 -1 1) ()))',
      '(export/import/fn capture "dx_process_v1" "capture-stages" [i32/T i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (capture 0 0 0) ()))',
      '(export/import/fn stages "dx_process_v1" "pipeline-stages" [i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (stages 0 0) ()))',
      '(export/import/fn terminal "dx_process_v1" "terminal" [i32/T i32/T i32/T] i32/T)\n' +
      '(fn main [] unit/T (do (terminal 0 0 0) ()))',
    ]) {
      const output = join(dir, 'command.wasm')
      const flags = execFileSync(process.execPath, [join(checkout, 'tools/standalone.mjs'),
        compiler, '', '', '-', output, 'run'], {cwd: app, input, encoding: 'utf8', env: {...env, PATH: process.env.PATH}})
      assert.equal(flags, 'false true false\n')
      rmSync(output, {force: true})
    }
  } finally {
    rmSync(dir, {recursive: true})
  }
}

// Test a distribution before the Node executable is available.
function checkDirectBuilds() {
  checkStandaloneProcessRouting()
  checkStreamValidation()
  const validator = spawnSync('bash', ['-c', 'type -P wasm-tools'], {encoding: 'utf8'})
  if (focus === '--builds') assert.equal(validator.status, 0, 'Direct build checks require wasm-tools')
  if (validator.status !== 0) return
  const tool = join(bin, 'wasm-tools')
  const helper = join(app, 'constant.dx')
  const output = join(app, 'stream output.wasm')
  symlinkSync(resolve(validator.stdout.trim()), tool)
  writeFileSync(helper, '(export/fn get [] i32/T 42)', {flag: 'wx'})
  try {
    checkPublication()
    if (process.platform === 'linux' && process.arch === 'x64') {
      const tools = ['realpath', 'head', 'tail', 'mkdir', 'sha256sum']
      const cache = mkdtempSync(join(work, 'mapped cache '))
      const original = readFileSync(helper)
      const path = join(app, "-λ !'()*#.dx")
      const args = ['build', '--source-map', path, '-o', output]
      for (const name of tools) linkTool(name)
      try {
        checkMappedLibrary(false)
        checkMappedLibrary(true)
        const program = '(import constant) (export/fn main [] unit/T (do "🙂" (constant/get) (trap)))'
        writeFileSync(path, program, {flag: 'wx'})
        // Exercise the portable launcher at the same physical output path.
        const pair = [output, output + '.map']
        const referencePair = (entry, ...flags) => {
          const binary = join(cache, 'reference.wasm')
          execFileSync(process.execPath, [join(checkout, 'tools/standalone.mjs'), compiler, output,
            '', entry, binary, 'wasm', '--source-map', ...flags], {cwd: app, env: {...env, PATH: process.env.PATH}})
          rmSync(binary)
          return pair.map(file => readFileSync(file))
        }
        const reference = referencePair(path)
        const locations = bytes => {
          const map = new SourceMap(JSON.parse(bytes))
          return Array.from({length: reference[0].length}, (_, i) => map.findEntry(0, i))
        }
        const expected = locations(reference[1])
        assert.ok(expected.some(site => site.originalColumn === program.indexOf('(trap)')))
        for (const file of pair) rmSync(file)
        assert.equal(invoke(args), '')
        assert.deepEqual(locations(readFileSync(pair[1])), expected)
        assert.deepEqual(pair.map(file => readFileSync(file)), reference)
        for (const file of pair) rmSync(file)
        assert.equal(invoke(args, {selected: ''}), '')
        assert.deepEqual(pair.map(file => readFileSync(file)), reference)
        const mappedRun = ['run', '--source-map', path]
        env.DX_CACHE_DIR = cache
        const selectedTrap = invoke(mappedRun, {status: 134})
        const trap = invoke(mappedRun, {selected: '', status: 134})
        assert.ok(readdirSync(join(cache, 'dx-trace-v1')).some(name => name.endsWith('.inputs')))
        const location = encodeURIComponent(basename(path)) + ':1:' + (program.indexOf('(trap)') + 1)
        for (const report of [selectedTrap, trap]) {
          assert.ok(report.endsWith('dX source locations\n  0: ' + location + '\n'), report)
        }
        // A module built from the same file must bypass the cached command and keep its own exports.
        const modes = [0o600, 0o640]
        pair.forEach((file, i) => chmodSync(file, modes[i]))
        const library = referencePair(path, '--module')
        assert.deepEqual(pair.map(file => lstatSync(file).mode & 0o777), modes)
        for (const file of pair) rmSync(file)
        assert.equal(invoke(['build', '--module', path, '--source-map', '-o', output], {selected: ''}), '')
        assert.deepEqual(pair.map(file => readFileSync(file)), library)
        const exports = WebAssembly.Module.exports(new WebAssembly.Module(library[0]))
        assert.deepEqual(exports.map(item => item.name), ['main'])
        assert.equal(invoke(args, {selected: ''}), '')
        assert.deepEqual(pair.map(file => readFileSync(file)), reference)
        // The script and its same-named import must retain distinct source labels.
        const script = join(app, 'constant')
        const build = ['build', '--source-map', script, '-o', output]
        const run = ['run', '--source-map', script]
        const body = '(fn main [] unit/T (do (constant/get) (trap)))'
        writeFileSync(script, '#!/usr/bin/env dx\n(import constant)\n' + body, {flag: 'wx'})
        try {
          for (const line of [3, 4]) {
            if (line === 4) {
              writeFileSync(script, '#!/opt/dx\r\n\n(import constant)\n' + body)
              utimesSync(script, 1, 1)
            }
            const expected = referencePair(script)
            assert.ok(JSON.parse(expected[1]).sources.includes('constant'))
            for (const selected of ['', compiler]) {
              for (const file of pair) rmSync(file)
              assert.equal(invoke(build, {selected}), '')
              assert.deepEqual(pair.map(file => readFileSync(file)), expected)
              const trap = invoke(run, {selected, status: 134})
              assert.ok(trap.endsWith('  0: constant:' + line + ':' + (body.indexOf('(trap)') + 1) + '\n'), trap)
            }
          }
          const saved = pair.map(file => readFileSync(file))
          writeFileSync(script, body)
          utimesSync(script, 1, 1)
          for (const command of [build, run]) {
            assert.match(invoke(command, {status: 2}), /extensionless script with a shebang/)
          }
          assert.deepEqual(pair.map(file => readFileSync(file)), saved)
        } finally {
          rmSync(script)
        }
        // A backdated dependency can make a clock import reachable in a cached command.
        writeFileSync(helper, '(import std/clock) (export/fn get [] i32/T (do (clock/now) 42))')
        utimesSync(helper, 1, 1)
        // A mapped build can seed only the grant-checked clock cache.
        assert.equal(invoke(args, {selected: ''}), '')
        const imports = WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(output)))
        assert.ok(imports.some(item => item.module.startsWith('wasi:clocks/')))
        assert.ok(readdirSync(join(cache, 'dx-clock-trace-v1')).some(name => name.endsWith('.inputs')))
        assert.equal(invoke(mappedRun, {selected: '', status: 1}), 'Monotonic clock access requires --allow-clock\n')
      } finally {
        delete env.DX_CACHE_DIR
        writeFileSync(helper, original)
        for (const name of tools) rmSync(join(bin, name))
        for (const file of [path, output, output + '.map']) rmSync(file, {force: true})
      }
    }
    const input = '(import std/cli) (fn main [] unit/T ())'
    const command = execFileSync(dx, ['build', '-'], {cwd: app, env: {...env, DX_COMPILER: ''}, input})
    new WebAssembly.Instance(new WebAssembly.Module(command)).exports._start()
    const local = '(import constant) (export/fn read [] i32/T (constant/get))'
    const args = ['build', '--module', '-', '-o', output]
    assert.equal(invoke(args, {input: local, status: 1}), '<stdin>:1:1: constant.dx: not found\n')
    assert.equal(invoke(['build', '--compiler', compiler, '--workspace', '.', ...args.slice(1)],
      {input: local, selected: 'invalid'}), '')
    const saved = readFileSync(output)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(saved)).exports.read(), 42)
    assert.match(invoke(['build', '-', '--format', 'wat'], {input}), /\(export "_start"/)
    assert.match(invoke([...args, '--format', 'wat'], {input: '(', status: 1}), /^<stdin>:1:1:/)
    assert.deepEqual(readFileSync(output), saved)
  } finally {
    for (const path of [tool, helper, output]) rmSync(path, {force: true})
  }
}

async function checkDirectTypes() {
  // The compiler can inspect a file reached through a parent directory without Node.
  const sibling = join(work, 'lookup λ.dx')
  const name = '../lookup λ.dx'
  const script = join(work, 'lookup λ')
  const main = '(fn main [] unit/T ())'
  writeFileSync(sibling, '(fn answer [] i32/T 42)', {flag: 'wx'})
  writeFileSync(script, main, {flag: 'wx'})
  try {
    assert.equal(invoke(['type', script, '1', '5'], {selected: '', status: 1}),
      'expected a relative path to a .dx, .json or .csv file or script: lookup λ\n')
    writeFileSync(script, '#!/usr/bin/env dx\n' + main)
    assert.equal(invoke(['type', script, '2', '5'], {selected: ''}), '(-> unit/T)\n')
    assert.equal(invoke(['definition', name, '1', '5'], {selected: ''}), sibling + ':1:5\n')
    assert.equal(invoke(['type', '--compiler', '../trusted compiler.wasm', '--workspace', '..', name, '1', '5'],
      {selected: 'invalid'}), '(-> i32/T)\n')
    assert.equal(invoke(['type', name, '1', '1'], {status: 1}), name + ':1:1: no type at this position\n')
    assert.equal(invoke(['effects', name, 'absent'], {status: 1}), 'unknown function absent\n')
    const other = mkdtempSync(join(app, 'inspection '))
    const alias = join(app, 'alias')
    mkdirSync(join(other, 'nested'))
    symlinkSync(join(other, 'nested'), alias)
    try {
      const source = 'source.dx'
      write(source, '(fn answer [] i32/T 42)')
      writeFileSync(join(other, source), '(fn answer [] bool/T true)', {flag: 'wx'})
      for (const selected of ['', compiler]) {
        const options = {selected}
        const invalid = {selected, status: 1}
        const granted = ['--workspace', 'alias/..']
        const interior = 'alias/../source.dx'
        assert.equal(invoke(['type', interior, '1', '5'], options), '(-> i32/T)\n')
        assert.equal(invoke(['type', interior, '1', '1'], invalid), interior + ':1:1: no type at this position\n')
        assert.equal(invoke(['type', ...granted, interior, '1', '5'], invalid), 'Expected an entry inside the granted workspace\n')
        assert.equal(invoke(['type', ...granted, join(other, source), '1', '5'], options), '(-> bool/T)\n')
        for (const mode of ['bindings', 'calls']) {
          const expected = invoke([mode, source], options)
          assert.equal(invoke([mode, interior], options), expected)
          assert.equal(invoke([mode, '././source.dx'], options), expected)
          assert.match(invoke([mode, ...granted, interior], invalid), /inside the granted workspace/)
          assert.match(invoke([mode, '--workspace', 'absent', source, 'extra'], {selected, status: 2}), /^Usage: dx /)
        }
        // Validation after a failed grant must leave piped source available to the caller.
        for (const [line, status, diagnostic] of [['1', 1, /absent/], ['0', 2, /^Usage: dx type /]]) {
          const fd = openSync(sibling, 'r')
          try {
            const result = spawnSync(dx, ['type', '--workspace', 'absent', '-', line, '5'], {
              cwd: app, env: {...env, DX_COMPILER: selected}, stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8',
            })
            assert.equal(result.status, status, result.stderr)
            assert.equal(result.stdout, '')
            assert.match(result.stderr, diagnostic)
            assert.deepEqual(readFileSync(fd), readFileSync(sibling))
          } finally {
            closeSync(fd)
          }
        }
        assert.match(invoke(['type', 'absent/file.dx', '0', '1'], {selected, status: 2}), /^Usage: dx type /)
        assert.match(invoke(['type', 'absent/file.dx', '1', '5'], invalid), /absent\/file.dx/)
      }
    } finally {
      rmSync(join(app, 'source.dx'))
      rmSync(alias)
      rmSync(other, {recursive: true})
    }
    writeFileSync(sibling, '(fn bad [] i32/T a\0b)')
    assert.equal(invoke(['type', name, '1', '5'], {status: 1}), sibling + ":1:18: unbound name 'a\0b'\n")
  } finally {
    rmSync(sibling)
    rmSync(script)
  }

  const args = ['eval', '--type']
  assert.equal(invoke([...args, '(lambda [(x i32/T)]\n  (i32// x 0))'], {selected: ''}), '(-> i32/T i32/T)\n')
  const flags = ['--import', 'std/option', '--type', '--import', 'std/path']
  const expression = '(option/value-or (path/maybe-relative "a" "b") "%s")'
  assert.equal(invoke(['eval', '--compiler', compiler, ...flags, expression], {selected: 'invalid'}), 'text/T\n')
  assert.equal(invoke([...args, ''], {status: 1}), 'expected one expression\n')
  assert.equal(invoke([...args, '\n('], {status: 1}), '<eval>:2:1: unclosed delimiter, expected )\n')
  assert.equal(invoke([...args, '%s'], {status: 1}), "<eval>:1:1: unbound name '%s'\n")
  const file = join(checkout, 'std/format-name.dx')
  const source = name => `(export/struct ${name} [(n i32/T)]) (export/fn make [] ${name} (new ${name} 1))`
  writeFileSync(file, source('%s'), {flag: 'wx'})
  try {
    utimesSync(file, 123456789, 123456789)
    const query = [...args, '--import', 'std/format-name']
    assert.equal(invoke([...query, '(format-name/make)']), 'format-name/%s\n')
    const child = spawn(dx, [...query, '--stdio'], {cwd: app, env: {...env, DX_COMPILER: ''}, timeout: 15000})
    const closed = once(child, 'close')
    const replies = protocolLines(child.stdout)
    try {
      child.stdin.write('(format-name/make)\r')
      assert.deepEqual(JSON.parse((await replies.next()).value), {ok: true, type: 'format-name/%s'})
      const choose = name => '(export/import/fn poll "host" "poll" [] i32/T) (export/fn safe [] i32/T 42) ' +
        '(export/fn make [] i32/T (' + name + '))'
      const ask = async () => {
        child.stdin.write('\n(format-name/make)\r')
        return JSON.parse((await replies.next()).value)
      }
      const replace = name => {
        writeFileSync(file, choose(name))
        utimesSync(file, 123456789, 123456789)
      }
      replace('safe')
      assert.deepEqual(await ask(), {ok: true, type: 'i32/T'})
      assert.deepEqual(await ask(), {ok: true, type: 'i32/T'})
      replace('poll')
      assert.match((await ask()).diagnostic, /cannot verify :effects \[\]/)
      assert.match((await ask()).diagnostic, /cannot verify :effects \[\]/)
      rmSync(file)
      assert.match((await ask()).diagnostic, /format-name.dx: not found/)
      replace('safe')
      assert.deepEqual(await ask(), {ok: true, type: 'i32/T'})
      writeFileSync(file, source('%d'))
      utimesSync(file, 123456789, 123456789)
      child.stdin.end(Buffer.concat([Buffer.from('\n(format-name/make)\r\n(\r'), Buffer.from([226, 130, 10]), Buffer.from('true')]))
      assert.deepEqual(await Array.fromAsync(replies, line => JSON.parse(line)), [
        {ok: true, type: 'format-name/%d'},
        {ok: false, diagnostic: '<eval>:1:1: unclosed delimiter, expected )'},
        {ok: false, diagnostic: "<eval>:1:1: unbound name '�'"},
        {ok: true, type: 'bool/T'},
      ])
      assert.deepEqual(await closed, [0, null])
    } finally {
      child.stdin.end()
      await closed
    }
  } finally {
    rmSync(file)
  }
}

function checkExpressionTypes() {
  const fn = '(lambda [(x i32/T)] (+ x 1))'
  const args = ['eval', '--type']
  assert.equal(invoke([...args, fn]), '(-> i32/T i32/T)\n')
  assert.equal(invoke([...args, '(i32// 1 0)']), 'i32/T\n')
  assert.equal(invoke(args, {input: '(let x 1\n  (+ x 2))\n(\n:cancel\ntrue\n'}), 'i32/T\nbool/T\n')
  const invalid = '(+ 1\n false)'
  assert.equal(invoke([...args, invalid], {status: 1}), invoke(['eval', invalid], {status: 1}))
  assert.match(invoke([...args, '--timeout', '50', '1'], {status: 2}), /Usage: dx eval/)
  for (const flags of [['--type', '--STDIO'], ['--TYPE', '--stdio']]) {
    const invalid = spawnSync('bash', ['-O', 'nocasematch', dx, 'eval', ...flags], {
      cwd: app, env: {...env, DX_COMPILER: ''}, input: 'true\n', encoding: 'utf8',
    })
    assert.equal(invalid.status, 2, invalid.stderr)
    assert.equal(invalid.stdout, '')
    assert.match(invalid.stderr, /^Usage: dx eval/)
  }
  const input = ['(while true ())', '(', '', '(if false unknown 42)', fn, '(ref/null eq/T)'].join('\n')
  const replies = invoke([...args, '--stdio'], {input, timeout: 15000})
  assert.deepEqual(replies.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, type: 'unit/T'},
    {ok: false, diagnostic: '<eval>:1:1: unclosed delimiter, expected )'},
    {ok: false, diagnostic: 'expected one expression'},
    {ok: false, diagnostic: "<eval>:1:11: unbound name 'unknown'"},
    {ok: true, type: '(-> i32/T i32/T)'},
    {ok: true, type: '(Nullable eq/T)'},
  ])
}

// Keep failures from signals and timeouts distinct from a checked diagnostic.
const launchEvaluation = promisify(execFile)
async function evaluationOutput(command, args, environment) {
  const pending = launchEvaluation(command, args, {cwd: app, env: environment, encoding: 'utf8', timeout: 15000})
  pending.child.stdin.end()
  try {
    const {stdout, stderr} = await pending
    return {status: 0, stdout, stderr}
  } catch (error) {
    if (error.code !== 1 || error.killed || error.signal) throw error
    return {status: 1, stdout: error.stdout, stderr: error.stderr}
  }
}

function checkEvaluationOutput(args, actual, status, expected) {
  assert.equal(actual.status, status, args.join(' ') + '\n' + actual.stdout + actual.stderr)
  assert.equal(actual.stdout, status ? '' : expected, args.at(-1))
  assert.equal(actual.stderr, status ? expected : '', args.at(-1))
}

// Both processes see the same files and only the installed command sees the trace wrapper.
async function compareEvaluation(expression, path, flags = []) {
  const args = ['eval', ...flags, expression]
  let reference, actual
  await runPool([
    async () => {
      const hosted = [join(checkout, 'tools/eval.mjs'), '--compiler', compiler, ...flags, expression]
      reference = await evaluationOutput(process.execPath, hosted, {...env, PATH: path})
    },
    async () => { actual = await evaluationOutput(dx, args, env) },
  ], Math.min(2, bootstrapJobs()), run => run())
  checkEvaluationOutput(args, actual, reference.status, reference.status ? reference.stderr : reference.stdout)
}

// Count every compiler start, including any retry after the runtime reports a trap.
async function checkPreviewExecution() {
  // The compiler itself imports WASI and must be rejected before instantiation.
  const denied = spawnSync(process.execPath, [join(checkout, 'tools/eval-runtime.mjs')], {
    cwd: app, env, encoding: 'utf8', input: JSON.stringify({wasm: readFileSync(compiler, 'base64')}),
  })
  assert.equal(denied.status, 1)
  assert.equal(denied.stdout, '')
  assert.equal(denied.stderr, 'expression requires host access\n')
  const monitor = mkdtempSync(join(work, 'preview '))
  const trace = join(monitor, 'wasmtime.calls')
  const path = env.PATH
  writeFileSync(join(monitor, 'wasmtime'), [
    '#!/bin/bash',
    'case " $* " in *" --invoke "*|*" --preload "*) [[ " $* " != *" --dir "* ]] || exit 92 ;; esac',
    'printf x >> "$0.calls"',
    'exec "$ENGINE" "$@"',
    '',
  ].join('\n'), {flag: 'wx', mode: 0o755})
  env.ENGINE = realpathSync(join(bin, 'wasmtime'))
  env.PATH = monitor + ':' + path
  try {
    for (const expression of ['(array/literal _ (i32x4/splat 0))', '(if true (trap) (array/literal v128/T))',
      '(array/literal _ (array/literal _ (array/literal _ ())))',
      '(if true (trap) (array/literal (array/T (array/T i31/T))))',
      '(array/literal _ (array/literal _ (ref/null i31/T)))',
      '(immutable-array/literal _ (array/literal _ ()))',
      '(if true (trap) (array/literal (array/T (Nullable i31/T))))',
      '(if true (trap) (array/literal _ (array/literal _ true)))',
      '(array/literal _ (array/literal _ false true))', '(immutable-array/literal _ (array/literal _ (f32/from-bits 1)))',
      '(array/literal _ (immutable-array/literal _ (f64/literal -0.0)))',
      '(array/literal _ (array/literal _ (ref/null text/T)))',
      '(array/literal _ (immutable-array/literal _ (ref/null text/T) (ref/nullable "π")))',
      '(array/repeat (array/repeat 7 8) 3)', '(if true (trap) (array/literal (array/T i32/T)))',
      '(immutable-array/literal _ (array/literal _ (i31/from-i32 -1)))',
      '(array/literal _ "a" "b")', '(if true (trap) (immutable-array/literal text/T))',
      '(array/literal _ (ref/null text/T))', '(if true (trap) (immutable-array/literal (Nullable text/T)))',
      '(i32x4/splat 67305985)', '(if true (trap) (i32x4/splat 1))', '(if true (trap) (array/literal unit/T))',
      '(f32/from-bits 1)', '(if true (trap) (f64/literal 0.0))',
      '(ref/nullable (i31/from-i32 0))', '(if true (trap) (array/literal i31/T))']) {
      await compareEvaluation(expression, path)
      assert.equal(readFileSync(trace, 'utf8'), 'xx')
      rmSync(trace)
    }
    const args = ['eval', '--import', 'std/path', '--import', 'std/text']
    const resolved = '(path/resolve "lib" "../main.dx")'
    const option = ['--import', 'std/option']
    const result = ['--import', 'std/result']
    const pair = ['--import', 'std/pair', ...option]
    const vectorFlags = ['--import', 'std/vector']
    for (const expression of ['(vector/single 42)', '(if true (trap) (vector/single false))',
      '(vector/single "' + 'x'.repeat(127) + '🌱")', '(vector/single (ref/null text/T))']) {
      await compareEvaluation(expression, path, vectorFlags)
      assert.equal(readFileSync(trace, 'utf8'), 'xx')
      rmSync(trace)
    }
    const listFlags = ['--import', 'std/list']
    const jsonFlags = ['--import', 'std/json']
    const invalidNumber = '(variant json/WriteError InvalidNumber 7)'
    for (const [expression, calls] of [
      [invalidNumber, 'xx'], ['(if true (trap) ' + invalidNumber + ')', 'xx'],
      ['(variant json/T Null)', 'xx'], ['(ref/null json/WriteError)', 'xx'],
    ]) {
      await compareEvaluation(expression, path, jsonFlags)
      assert.equal(readFileSync(trace, 'utf8'), calls)
      rmSync(trace)
    }
    // Check inactive payloads as well as the constructor chosen at runtime.
    for (const [expression, calls] of [
      ['(variant (result/T i32/T (Nullable (array/T i32/T))) Ok 42)', 'xx'],
      ['(variant (result/T (Nullable (array/T text/T)) bool/T) Err false)', 'xx'],
      ['(variant (result/T i32/T (Nullable (array/T v128/T))) Ok 42)', 'xx'],
    ]) {
      await compareEvaluation(expression, path, result)
      assert.equal(readFileSync(trace, 'utf8'), calls)
      rmSync(trace)
    }
    const somePair = '(variant (option/T (pair/T text/T text/T)) Some (pair/make "left" "right"))'
    const ok = '(variant (result/T text/T i32/T) Ok "ready")'
    const err = '(variant (result/T i32/T text/T) Err "missing")'
    for (const [flags, before, after, expression] of [
      [option, '(None) (Some Item)', '(Some Item) (None)', '(variant (option/T text/T) None)'],
      [listFlags, '(Empty) (Link Item (T Item))', '(Link Item (T Item)) (Empty)', '(list/prepend false (list/empty))'],
      [listFlags, '(Empty) (Link Item (T Item))', '(Link Item (T Item)) (Empty)', '(list/prepend 42 (list/empty))'],
      [pair, '(first A) (second B)', '(second A) (first B)', somePair],
      [pair, '(first A) (second B)', '(second A) (first B)', '(pair/make "left" "right")'],
      [result, '(Ok Item) (Err E)', '(Err E) (Ok Item)', ok],
      [result, '(Ok Item) (Err E)', '(Err E) (Ok Item)', err],
      [result, '(Ok Item) (Err E)', '(Err E) (Ok Item)', nullableResults[0]],
    ]) {
      const trap = '(if true (trap) ' + expression + ')'
      await compareEvaluation(trap, path, flags)
      assert.equal(readFileSync(trace, 'utf8'), 'xx')
      rmSync(trace)
      // Changed constructor or field order must reach the general runtime before executing the expression.
      const module = join(checkout, flags[1] + '.dx')
      const original = readFileSync(module, 'utf8')
      try {
        const changed = original.replace(before, after)
        assert.notEqual(changed, original)
        writeFileSync(module, changed)
        for (const input of [trap, expression]) {
          await compareEvaluation(input, path, flags)
          assert.equal(readFileSync(trace, 'utf8'), 'x')
          rmSync(trace)
        }
      } finally {
        writeFileSync(module, original)
      }
    }
    // Removing a listed name must disable even a still-installed binary.
    const list = join(checkout, 'tools/eval-helpers.txt')
    const saved = readFileSync(list, 'utf8')
    try {
      writeFileSync(list, saved.replace(/^byte-array\n/m, ''))
      await compareEvaluation('(byte-array/literal 128)', path)
      assert.equal(readFileSync(trace, 'utf8'), 'x')
      rmSync(trace)
    } finally {
      writeFileSync(list, saved)
    }
    for (const [name, expression, flags] of [
      ['option-unit', '(variant (option/T unit/T) Some ())', option],
      ['option-bool', '(variant (option/T bool/T) Some false)', option],
      ['option-f32', '(variant (option/T f32/T) Some (f32/from-bits 1))', option],
      ['option-f64', '(variant (option/T f64/T) Some (f64/literal -0.0))', option],
      ['option-bytes', byteOptions[2], option],
      ['option-immutable-bytes', '(variant (option/T immutable-byte-array/T) None)', option],
      ['option-nullable-i31', '(variant (option/T (Nullable i31/T)) Some (ref/null i31/T))', option],
      ['option-nullable-text', '(variant (option/T (Nullable text/T)) None)', option],
      ['option-i31', '(variant (option/T i31/T) None)', option],
      ['option-i32', '(variant (option/T i32/T) Some 0)', option],
      ['option-i64', '(variant (option/T i64/T) None)', option],
      ['option-text', '(variant (option/T text/T) None)', option],
      ['option-text-pair', somePair, pair],
      ['option-pair-values', '(variant (option/T (pair/T i32/T bool/T)) Some (pair/make 1 true))', pair],
      ['pair-values', '(pair/make 42 "hi")', pair],
      ['pair-values', nullablePairs[0], pair],
      ['text-pair', '(pair/make "left" "right")', pair],
      ['bool-list', '(list/prepend false (list/empty))', listFlags],
      ['unit-list', '((list/empty unit/T))', listFlags],
      ['i64-list', '((list/empty i64/T))', listFlags],
      ['f32-list', '((list/empty f32/T))', listFlags],
      ['f64-list', '((list/empty f64/T))', listFlags],
      ['i31-list', '((list/empty i31/T))', listFlags],
      ['nullable-i31-list', '((list/empty (Nullable i31/T)))', listFlags],
      ['nullable-text-list', '((list/empty (Nullable text/T)))', listFlags],
      ['i32-list', '((list/empty i32/T))', listFlags],
      ['text-list', '((list/empty text/T))', listFlags],
      ['record', '(new line-index/Position 3 7)', ['--import', 'std/line-index']],
      ['enum', invalidNumber, jsonFlags],
      ['result-text-i32', ok, result],
      ['result-i32-text', err, result],
      ['result-payloads', '(variant (result/T i32/T i64/T) Ok 42)', result],
      ['result-payloads', byteResults[1], ['--import', 'std/utf8']],
      ['result-payloads', nullableResults[1], result],
      ['byte-array', '(byte-array/literal 128)'], ['nullable-text', '(ref/nullable "null")'],
      ['simd', '(i32x4/splat 67305985)'],
      ['unit-array', '(array/literal _ ())'], ['immutable-unit-array', '(immutable-array/literal unit/T)'],
      ['i31', '(i31/from-i32 -1)'], ['nullable-i31', '(ref/null i31/T)'],
      ['i31-array', '(array/literal i31/T)'], ['immutable-i31-array', '(immutable-array/literal i31/T)'],
      ['nullable-i31-array', '(array/literal _ (ref/null i31/T))'],
      ['immutable-nullable-i31-array', '(immutable-array/literal (Nullable i31/T))'],
      ['f32', '(f32/from-bits 1)'], ['f64', '(f64/literal -0.0)'],
      ['f32-array', '(array/literal f32/T)'], ['immutable-f32-array', '(immutable-array/literal f32/T)'],
      ['f64-array', '(array/literal f64/T)'], ['immutable-f64-array', '(immutable-array/literal f64/T)'],
      ['nullable-text-array', '(array/literal _ (ref/null text/T))'],
      ['immutable-nullable-text-array', '(immutable-array/literal _ (ref/nullable "null"))'],
      ['text-array', '(array/literal _ "a" "b")'], ['immutable-text-array', '(immutable-array/literal text/T)'],
      ['bool-array', '(array/literal _ false)'], ['immutable-bool-array', '(immutable-array/literal _ true)'],
      ['i64-array', '(array/literal i64/T)'], ['immutable-i64-array', '(immutable-array/literal i64/T)'],
      ['vector', '(vector/single 42)', vectorFlags],
      ['map', mapExpressions[1], ['--import', 'std/map']],
      ['tree-array', nestedMembers[0], ['--import', 'std/set', '--import', 'std/iter']],
      ['members', setExpressions[1], ['--import', 'std/set']],
      ['tree', recursiveExpressions[0], ['--import', 'std/json']],
      ['formatted', '(text/builder)', ['--import', 'std/text']],
      ['formatted', '(ref/null duration/T)', ['--import', 'std/duration']],
      ['tree-array', nestedSequences[0], vectorFlags],
      ['tree-array', treeExpressions[0]],
      ['tree-array', '(array/literal _ (i32x4/splat 0))'],
      ['tree-array', '(if true (trap) (array/literal v128/T))'],
      ['nested-array', '(array/literal (array/T i32/T))'],
      ['nested-text-array', '(array/literal (array/T text/T))'],
      ['i32-array', '(array/literal _ -1)'], ['immutable-i32-array', '(immutable-array/literal _ -1)'],
    ]) {
      const helper = join(checkout, 'lib/eval-' + name + '.wasm')
      renameSync(helper, helper + '.saved')
      try {
        await compareEvaluation(expression, path, flags)
        assert.equal(readFileSync(trace, 'utf8'), 'x')
        rmSync(trace)
      } finally {
        renameSync(helper + '.saved', helper)
      }
    }
    const reader = join(checkout, 'lib/eval-text.wasm')
    renameSync(reader, reader + '.saved')
    try {
      assert.equal(invoke([...args, resolved]), '"main.dx" : text/T\n')
      assert.equal(readFileSync(trace, 'utf8'), 'x')
    } finally {
      renameSync(reader + '.saved', reader)
    }
    rmSync(trace)
    assert.equal(invoke([...args, resolved]), '"main.dx" : text/T\n')
    assert.equal(readFileSync(trace, 'utf8'), 'xx')
    rmSync(trace)
    assert.equal(invoke([...args, '(text/code-unit-length ' + resolved + ')']), '7 : i32/T\n')
    assert.equal(readFileSync(trace, 'utf8'), 'xx')
  } finally {
    env.PATH = path
    delete env.ENGINE
  }
}

// Share only the reference compiler while every installed command still starts with Node blocked.
async function compareEvaluationBatch(expressions, flags = []) {
  for (const expression of expressions) assert.doesNotMatch(expression, /[\r\n]/)
  const reference = spawnSync(process.execPath, [join(checkout, 'tools/eval.mjs'), '--compiler', compiler, ...flags, '--stdio'],
    {cwd: app, env, input: expressions.join('\n') + '\n', encoding: 'utf8', timeout: 15000})
  assert.equal(reference.status, 0, reference.stderr)
  assert.equal(reference.stderr, '')
  const lines = reference.stdout.split('\n')
  assert.equal(lines.pop(), '')
  assert.equal(lines.length, expressions.length)
  const replies = lines.map(line => JSON.parse(line))
  const jobs = Math.min(8, bootstrapJobs())
  await runPool(Array.from(expressions.entries()), jobs, async ([index, expression]) => {
    const reply = replies[index]
    assert.equal(typeof reply.ok, 'boolean', expression)
    const expected = reply.ok ? reply.value + ' : ' + reply.type : reply.diagnostic
    const args = ['eval', ...flags, expression]
    const actual = await evaluationOutput(dx, args, env)
    checkEvaluationOutput(args, actual, reply.ok ? 0 : 1, expected + '\n')
  })
  return replies
}

// Compare the packaged compiler with the hosted protocol, including both output streams.
function checkTypeInput() {
  const flags = ['--type', '--import', 'std/path']
  const input = '\n; ignored\r(path/resolve "a"\r\n "b")\n(\n\ufeff:cancel\u00a0\nunknown\ntrue\n('
  for (const [args, source, status] of [
    [flags, input, 1],
    [flags, '\n(\n:cancel\nunknown\rtrue', 0],
    [flags, '(\n\u0085:cancel\n', 1],
    [[...flags, '--stdio'], input, 0],
    [[...flags, '--stdio'], '(path/resolve "a" "b")\n(\ntrue', 0],
  ]) {
    const options = {cwd: app, env: {...env, DX_COMPILER: ''}, input: source, encoding: 'utf8', timeout: 15000}
    const hosted = spawnSync(process.execPath, [join(checkout, 'tools/eval.mjs'), '--compiler', compiler, ...args], options)
    const direct = spawnSync(dx, ['eval', ...args], options)
    assert.equal(hosted.status, status, hosted.stderr)
    assert.equal(direct.status, status, direct.stderr)
    assert.equal(direct.stdout, hosted.stdout)
    assert.equal(direct.stderr, hosted.stderr)
  }
}

// Alternate requests and runtime replies over one compiler process, including trap recovery.
async function checkScalarStream() {
  const flags = ['--import', 'std/text', '--import', 'std/cli']
  const requests = ['42', 'false', '()', '(i64/literal "-9223372036854775808")', '(text/code-unit-length "a🌱")',
    '(i32// 1 0)', '(i32// 12 3)', '(+ 1 true)', '(', '', '(cli/println "blocked")',
    '(text/split-once "a=b" "=")', '42']
  const expected = invoke(['eval', ...flags, '--stdio'], {input: requests.join('\n') + '\n'}).trimEnd().split('\n')
  const args = ['run', '-W', compilerFeatures, '-O', 'gc-heap-initial-size=33554432',
    '--dir', join(checkout, 'std') + '::std', compiler, '--std', 'eval-once', '--', '--stream', 'std/text', 'std/cli']
  const child = spawn('wasmtime', args, {cwd: app, env, timeout: 15000})
  const closed = once(child, 'close')
  let diagnostic = ''
  child.stderr.setEncoding('utf8').on('data', part => { diagnostic += part })
  const chunks = child.stdout[Symbol.asyncIterator]()
  let buffer = Buffer.alloc(0)
  async function take(size) {
    while (size ? buffer.length < size : !buffer.includes(10)) {
      const chunk = await chunks.next()
      assert.ok(!chunk.done, 'incomplete evaluation stream')
      buffer = Buffer.concat([buffer, chunk.value])
    }
    const end = size || buffer.indexOf(10) + 1
    const part = buffer.subarray(0, end)
    buffer = buffer.subarray(end)
    return part
  }
  try {
    let calls = 0
    for (const [i, request] of requests.entries()) {
      child.stdin.write(request + '\n')
      let line = (await take()).toString().trimEnd()
      if (line.startsWith('scalar ')) {
        assert.match(line, /^scalar [1-9][0-9]*$/)
        const module = new WebAssembly.Module(await take(Number(line.slice(7))))
        assert.deepEqual(WebAssembly.Module.imports(module), [])
        const instance = new WebAssembly.Instance(module)
        calls++
        try {
          child.stdin.write('value ' + instance.exports.value() + '\n')
        } catch (error) {
          assert.ok(error instanceof WebAssembly.RuntimeError)
          child.stdin.write('trap ' + error.message + '\n')
        }
        line = (await take()).toString().trimEnd()
      }
      if (line.startsWith('preview ')) line = JSON.stringify(execute(JSON.parse(line.slice(8))))
      assert.equal(line, expected[i], request)
    }
    assert.equal(calls, 8)
    // EOF during a scalar exchange must fail instead of publishing a fabricated result.
    child.stdin.end('42\n')
    const frame = (await take()).toString()
    assert.match(frame, /^scalar [1-9][0-9]*\n$/)
    await take(Number(frame.slice(7)))
    assert.equal(buffer.length, 0)
    assert.ok((await chunks.next()).done)
    assert.deepEqual(await closed, [3, null])
    assert.equal(diagnostic, 'missing evaluation reply\n')
  } finally {
    child.kill()
    await closed
  }
}

async function checkOneShotEvaluation() {
  if (process.platform !== 'linux' || process.arch !== 'x64') return
  const tools = ['head', 'od']
  if (Number(execFileSync('bash', ['-c', 'echo "${BASH_VERSINFO[0]}"'])) < 5) tools.push('mkfifo')
  tools.forEach(tool => linkTool(tool))
  try {
    await checkScalarStream()
    await checkPreviewExecution()
    await withScriptCache(async blockNode => {
      blockNode()
      // An immediate diagnostic and a rejected header must both release the compiler pipes.
      const stub = mkdtempSync(join(work, 'early compiler '))
      writeFileSync(join(stub, 'wasmtime'), [
        '#!/bin/bash',
        'if [[ ${!#} == early ]]; then echo "early error" >&2; exit 3; fi',
        'printf "unsupported\\n%200000s" " "',
        'exit 2',
      ].join('\n'), {flag: 'wx', mode: 0o755})
      const original = env.PATH
      env.PATH = stub + ':' + original
      try {
        assert.equal(invoke(['eval', 'early'], {status: 1, timeout: 5000}), 'early error\n')
        assert.equal(invoke(['eval', 'older'], {status: 91, timeout: 5000}), 'node fallback\n')
      } finally {
        env.PATH = original
      }
      checkTypeInput()
      const signed = i31Inputs.map(n => '(i31/from-i32 ' + n + ')')
      const nullable = ['(ref/null i31/T)', ...signed.map(expr => '(ref/nullable ' + expr + ')')]
      const expressions = [...signed, ...nullable, '(if true (trap) (i31/from-i32 0))', '(if true (trap) (ref/null i31/T))']
      expressions.push(...sequenceExpressions())
      expressions.push('(+ 20 22)', '-2147483648', '(= 1 2)', 'true', '', '(', '(+ 1 false)',
        '(f32/literal "0.1")', '(f32/from-bits 1)', '(f32/from-bits 2139095039)', '(f32/from-bits -2147483648)',
        '(f32/from-bits -1)', '(f32/from-bits 2139095040)', '(f32/from-bits -8388608)', '(if true (trap) (f32/from-bits 0))',
        '(f64/literal -0.0)', '(f64/from-bits 0 1)', '(f64/from-bits 2146435071 -1)', '(f64/from-bits -1 -1)',
        '(f64/from-bits 2146435072 0)', '(f64/from-bits -1048576 0)', '(if true (trap) (f64/literal 0.0))',
        '(f64/literal 1e-7)', '(f64/literal 1e-6)', '(f64/literal 1e20)', '(f64/literal 1e21)',
        '(ref/null text/T)', '(ref/nullable "")', '(ref/nullable "null")', '(ref/nullable "π🌱")',
        '(if true (trap) (ref/null text/T))', '(ref/nullable (ref/cast text/T (u16-array/literal 55296)))',
        '""', '"π🌱"', '(if true (trap) "unused")', '(if (= (i32/% 1 0) 0) "x" "")',
        '(ref/cast text/T (u16-array/literal 0 8 9 10 12 13 31 34 92 55296 97 56320 55357 56898))',
        '(ref/cast text/T (u16-array/repeat 120 65537))',
        '()', '(if true (trap) ())', '(i64/literal "-9223372036854775808")', '(i64/literal "9223372036854775807")',
        '(i64/% (i64/literal "1") (i64/literal "0"))', '(i64// (i64/literal "-9223372036854775808") (i64/literal "-1"))',
        '(i32// 1 0)', '(i32/% 1 0)', '(i32// -2147483648 -1)', '(if true (trap) 42)',
        '(array/get (array/literal i32/T) 1)')
      await compareEvaluationBatch(expressions)
      await compareEvaluationBatch(listExpressions(), ['--import', 'std/list'])
      await compareEvaluationBatch(mapExpressions, ['--import', 'std/map', '--import', 'std/iter'])
      await compareEvaluationBatch(['(text/builder)', '(ref/null text/Builder)', '(array/literal _ (text/builder))',
        '(if true (trap) (text/builder))', '(ref/nullable (duration/of-milliseconds 1500))'],
        ['--import', 'std/text', '--import', 'std/duration'])
      await compareEvaluationBatch(treeExpressions)
      await compareEvaluationBatch(packedRows, ['--import', 'std/list', '--import', 'std/pair'])
      await compareEvaluationBatch(nullableRoots, ['std/list', 'std/pair', 'std/option', 'std/line-index', 'std/json']
        .flatMap(path => ['--import', path]))
      await compareEvaluationBatch(nullableTrees, ['std/list', 'std/pair', 'std/result', 'std/line-index', 'std/json', 'std/shrink']
        .flatMap(path => ['--import', path]))
      await compareEvaluationBatch(linkedExpressions, ['std/list', 'std/pair', 'std/json', 'std/option'].flatMap(path => ['--import', path]))
      await compareEvaluationBatch(recursiveExpressions, ['--import', 'std/json', '--import', 'std/reader'])
      await compareEvaluationBatch(aggregateExpressions, aggregateImports.flatMap(path => ['--import', path]))
      await compareEvaluationBatch(nestedEntries, [...orderedImports, 'std/map', 'std/set'].flatMap(path => ['--import', path]))
      await compareEvaluationBatch(orderedExpressions, orderedImports.flatMap(path => ['--import', path]))
      await compareEvaluationBatch(nestedSequences, [...indexedImports, 'std/vector', 'std/iter'].flatMap(path => ['--import', path]))
      await compareEvaluationBatch(indexedExpressions, indexedImports.flatMap(path => ['--import', path]))
      await compareEvaluationBatch(nestedMembers, [...memberImports, 'std/set', 'std/option'].flatMap(path => ['--import', path]))
      await compareEvaluationBatch(memberExpressions, memberImports.flatMap(path => ['--import', path]))
      await compareEvaluationBatch(setExpressions, ['--import', 'std/set', '--import', 'std/iter'])
      await compareEvaluationBatch(byteOptions, ['--import', 'std/option'])
      await compareEvaluationBatch(inferredByteOptions, ['--import', 'std/array'])
      await compareEvaluationBatch(byteResults, ['--import', 'std/utf8', '--import', 'std/utf16'])
      await compareEvaluationBatch(packedVariants, ['--import', 'std/result'])
      await compareEvaluationBatch(nullablePairs, ['--import', 'std/pair', '--import', 'std/option'])
      // Reading the two fields must not evaluate the factory twice.
      const recordSource = join(checkout, 'std/preview-record.dx')
      const fields = Array.from({length: 17}, (_, i) => `(f${i} i32/T)`)
      writeFileSync(recordSource, `
(export/struct Empty [])
(export/struct Full [${fields.slice(0, 16).join(' ')}])
(export/struct Extra [${fields.join(' ')}])
(export/struct Mixed [(mut name text/T) (n i64/T) (a f32/T) (b f64/T) (u unit/T) (v i31/T)])
(global (mut calls) i32/T 0)
(export/fn counted [] Mixed
  (do (global/set calls (+ (global/get calls) 1))
    (if (= (global/get calls) 1)
      (new Mixed "π" (i64/literal "-9223372036854775808") (f32/from-bits 1) (f64/literal -0.0) () (i31/from-i32 -1))
      (trap))))
`, {flag: 'wx'})
      try {
        const flags = ['--import', 'std/preview-record']
        const numbers = fields.map((_, i) => i)
        await compareEvaluationBatch([
          '(new preview-record/Empty)', '(if true (trap) (new preview-record/Empty))',
          `(new preview-record/Full ${numbers.slice(0, 16).join(' ')})`,
          `(new preview-record/Extra ${numbers.join(' ')})`, '(preview-record/counted)',
        ], flags)
        assert.match(invoke(['eval', ...flags, '(preview-record/counted)']), /^\{:name "π" :n -9223372036854775808 /)
      } finally {
        rmSync(recordSource)
      }
      const enumSource = join(checkout, 'std/preview-enum.dx')
      const slots = Array(16).fill('i32/T').join(' ')
      writeFileSync(enumSource, `
(export/enum (Event A) (Empty) (Data A (Nullable i31/T) bool/T unit/T) (Full ${slots}) (Extra ${slots} text/T))
(global (mut calls) i32/T 0)
(export/fn counted [] (Event (Nullable text/T))
  (do (global/set calls (+ (global/get calls) 1))
    (if (= (global/get calls) 1)
      (variant _ Data (ref/nullable "null") (ref/null i31/T) false ())
      (trap))))
`, {flag: 'wx'})
      try {
        const type = '(preview-enum/Event (Nullable text/T))'
        const numbers = Array.from({length: 16}, (_, i) => i).join(' ')
        const replies = await compareEvaluationBatch([
          `(variant ${type} Empty)`, `(if true (trap) (variant ${type} Empty))`,
          `(variant ${type} Data (ref/null text/T) (ref/nullable (i31/from-i32 -1073741824)) true ())`,
          '(preview-enum/counted)', `(variant ${type} Full ${numbers})`, `(variant ${type} Extra ${numbers} "hidden")`,
          ...[128, 129].map(n => `(variant ${type} Data (ref/nullable "${'x'.repeat(n)}") (ref/null i31/T) true ())`),
        ], ['--import', 'std/preview-enum'])
        assert.deepEqual(replies.filter(r => !r.ok).map(r => r.diagnostic), ['unreachable'])
        assert.ok(replies.filter(r => r.ok).every(r => r.type === type))
        assert.deepEqual(replies.slice(0, 6).map(r => r.value), [
          '(Empty)', undefined, '(Data null -1073741824 true ())', '(Data "null" null false ())',
          `(Full ${numbers})`, `(Extra ${numbers} …)`,
        ])
        assert.deepEqual(replies.slice(4).map(r => r.truncated), [false, true, false, true])
      } finally {
        rmSync(enumSource)
      }
      const pairSource = join(checkout, 'std/pair.dx')
      const originalPair = readFileSync(pairSource, 'utf8')
      try {
        writeFileSync(pairSource, originalPair + `
(global (mut calls) i32/T 0)
(export/fn counted [] (T (Nullable i31/T) (Nullable text/T))
  (do (global/set calls (+ (global/get calls) 1))
    (if (= (global/get calls) 1) (make (ref/nullable (i31/from-i32 7)) (ref/null text/T)) (trap))))
`)
        const args = ['eval', '--import', 'std/pair', '--import', 'std/option']
        const type = '(pair/T (Nullable i31/T) (Nullable text/T))'
        assert.equal(invoke([...args, '(pair/counted)']), `(Pair 7 null) : ${type}\n`)
        assert.equal(invoke([...args, `(variant (option/T ${type}) Some (pair/counted))`]),
          `(Some (Pair 7 null)) : (option/T ${type})\n`)
      } finally {
        writeFileSync(pairSource, originalPair)
      }
      await compareEvaluationBatch([
        '(path/maybe-relative "a" "b")', '(path/maybe-relative "/" "b")',
        '(text/parse-i32 "-2147483648")', '(text/parse-i32 "2147483647")', '(text/parse-i32 "not a number")',
        '(text/split-once "=value" "=")', '(text/split-once "key=" "=")', '(text/split-once "a=b=c" "=")',
        '(text/split-once "π🌱" "")', '(text/split-once "missing" "=")', '(text/split-once "a🌱b" "🌱")',
        '(text/split-once (ref/cast text/T (u16-array/literal 55296 61 56320 34 92)) "=")',
        ...[126, 127, 128].map(n => '(text/split-once "' + 'x'.repeat(n) + '🌱!=' + 'y'.repeat(n) + '🌱!" "=")'),
        '(text/parse-i64 "-9223372036854775808")', '(text/parse-i64 "9223372036854775807")',
        '(text/parse-i64 "9223372036854775808")', '(text/parse-u64 "18446744073709551615")',
      ], ['--import', 'std/path', '--import', 'std/text'])
      await compareEvaluationBatch([
        '(rb-tree/maybe-at (rb-tree/put (rb-tree/empty) 3 "three") 0)',
        '(rb-tree/maybe-at (rb-tree/put (rb-tree/empty) 3 "three") 1)',
      ], ['--import', 'std/rb-tree'])
      await compareEvaluationBatch([
        '(pair/make false ())', '(pair/make () (i31/from-i32 1073741824))',
        '(pair/make (i64/literal "-9223372036854775808") "hi")',
        '(pair/make (f64/literal -0.0) (f32/from-bits 1))', '(pair/make "hi" (i32// 1 0))',
        '(pair/make "" "π🌱")', '(pair/make (ref/cast text/T (u16-array/literal 55296 34 92)) "end")',
        ...[126, 127, 128].map(n => '(pair/make "' + 'x'.repeat(n) + '🌱!" "' + 'y'.repeat(n) + '🌱")'),
      ], ['--import', 'std/pair'])
      await compareEvaluationBatch([
        '(f32/of-text "0.1")', '(f32/of-text "bad")', '(f64/of-text "-0")', '(f64/of-text "bad")',
      ], ['--import', 'std/f32', '--import', 'std/f64'])
      await compareEvaluationBatch([
        ...referenceOptions, '(if true (trap) (variant (option/T i31/T) None))',
        ...['i64', 'f32', 'f64'].flatMap(type => [
          '(variant (option/T ' + type + '/T) None)',
          '(if true (trap) (variant (option/T ' + type + '/T) None))',
        ]),
        '(variant (option/T i64/T) Some (i64/literal "-9223372036854775808"))',
        ...[0, -2147483648, 1, 2139095039, 2139095040, -8388608, -1]
          .map(bits => '(variant (option/T f32/T) Some (f32/from-bits ' + bits + '))'),
        ...['0 0', '-2147483648 0', '0 1', '2146435071 -1', '2146435072 0', '-1048576 0', '-1 -1']
          .map(bits => '(variant (option/T f64/T) Some (f64/from-bits ' + bits + '))'),
        '(variant (option/T text/T) None)', '(variant (option/T text/T) Some "")',
        '(variant (option/T text/T) Some (ref/cast text/T (u16-array/literal 0 92 55296)))',
        ...[126, 127, 128].map(n => '(variant (option/T text/T) Some "' + 'x'.repeat(n) + '🌱!")'),
        '(variant (option/T unit/T) Some ())', '(variant (option/T unit/T) None)',
        '(variant (option/T unit/T) Some (trap))',
        '(variant (option/T bool/T) Some false)', '(variant (option/T bool/T) Some true)',
        '(variant (option/T bool/T) None)',
        '(variant (option/T i32/T) Some 0)', '(variant (option/T i32/T) None)',
        '(variant (option/T i32/T) Some (i32// 1 0))', '(if true (trap) (variant (option/T text/T) None))',
      ], ['--import', 'std/option'])
      await compareEvaluationBatch([
        '(array/maybe-get (array/literal unit/T ()) 0)', '(array/maybe-get (array/literal unit/T ()) 1)',
        '(array/maybe-get (array/literal bool/T false) 0)', '(array/maybe-get (array/literal bool/T true) 1)',
        '(array/maybe-get (array/literal i32/T 0) 0)', '(array/maybe-get (array/literal text/T "x") 0)',
      ], ['--import', 'std/array'])
      await compareEvaluationBatch([
        ...['', '0 34 92', '240 159 140 177', '65 255', '65 226 130', '192 128', '237 160 128', '244 144 128 128']
          .map(bytes => '(utf8/decode (byte-array/literal ' + bytes + '))'),
        '(utf8/decode (byte-array/repeat 65 65537))',
      ], ['--import', 'std/utf8'])
      await compareEvaluationBatch([
        ...[126, 127, 128].map(n => '(variant (result/T text/T i32/T) Ok "' + 'x'.repeat(n) + '🌱!")'),
        '(variant (result/T bool/T unit/T) Err ())', '(variant (result/T i31/T bool/T) Ok (i31/from-i32 -1))',
        ...nullableResults,
        '(variant (result/T f64/T i64/T) Err (i64/literal "9223372036854775807"))',
        '(variant (result/T i32/T f32/T) Err (f32/from-bits 1))',
        '(variant (result/T text/T text/T) Ok "")',
        '(variant (result/T text/T i64/T) Ok (ref/cast text/T (u16-array/literal 0 34 92 55296)))',
        '(variant (result/T f64/T text/T) Err "' + 'x'.repeat(127) + '🌱")',
        '(variant (result/T text/T f32/T) Err (f32/from-bits 1))',
        '(variant (result/T i64/T text/T) Ok (i64/literal "-9223372036854775808"))',
        '(variant (result/T i32/T f64/T) Ok (i32// 1 0))',
        '(variant (result/T text/T i32/T) Err -2147483648)',
        '(variant (result/T text/T i32/T) Err 2147483647)',
        '(variant (result/T text/T i32/T) Err (i32// 1 0))',
        '(result/map (variant (result/T i32/T text/T) Ok 42) (lambda [(x i32/T)] x))',
        '(result/map-error (variant (result/T text/T i32/T) Err 1) (lambda [(x i32/T)] (+ x 1)))',
        '(variant (result/T i32/T text/T) Ok -2147483648)',
        '(variant (result/T i32/T text/T) Ok 2147483647)',
        '(variant (result/T i32/T text/T) Ok (i32// 1 0))',
        '(variant (result/T i32/T text/T) Err "")',
        '(variant (result/T i32/T text/T) Err (ref/cast text/T (u16-array/literal 0 34 92 55296)))',
        ...[126, 127, 128].map(n => '(variant (result/T i32/T text/T) Err "' + 'x'.repeat(n) + '🌱!")'),
      ], ['--import', 'std/result'])
      for (const args of [[], ['std/../answer', '42']]) {
        assert.match(invoke(['eval', '--import', ...args], {status: 2}), /--import expects/)
      }
      assert.equal(invoke(['eval', '--import', 'std/text', '(text/split "a:b" ":")']), '["a" "b"] : (array/T text/T)\n')
      assert.equal(invoke(['eval', '--import', 'std/text', '(text/= "a" "b")']), 'false : bool/T\n')
      assert.match(invoke(['eval', '--import', 'std/missing', '42'], {status: 1}), /std\/missing\.dx: not found/)
      assert.match(invoke(['eval', '--import', 'std/cli', '(cli/println "blocked")'], {status: 1}),
        /cannot verify :effects \[\]: .*cli\/println/)
      assert.equal(invoke(['eval', '(array/literal _ (array/literal _ true))']), '[[true]] : (array/T (array/T bool/T))\n')
      assert.equal(invoke(['eval', '--timeout', '100', '42']), '42 : i32/T\n')
      assert.equal(invoke(['eval', '--import', 'std/text', '--timeout', '100', '(text/code-unit-length "abc")']), '3 : i32/T\n')
      assert.equal(invoke(['eval', '--timeout', '50', '(while true ())'], {status: 1, timeout: 5000}),
        'execution timed out after 50 ms\n')
      const tree = join(checkout, 'lib/eval-tree-array.wasm')
      renameSync(tree, tree + '.saved')
      try {
        assert.equal(invoke(['eval', '(array/literal _ (i32x4/splat 0))'], {status: 91}), 'node fallback\n')
      } finally {
        renameSync(tree + '.saved', tree)
      }
      for (const args of [['--stdio'], [], ['--import', 'std/path', '--stdio']]) {
        assert.equal(invoke(['eval', ...args], {status: 91}), 'node fallback\n')
      }
    })
  } finally {
    for (const tool of tools) rmSync(join(bin, tool))
  }
}

function checkEvaluation() {
  assert.equal(invoke(['eval', '(+ 20 22)'], {selected: ''}), '42 : i32/T\n')
  assert.equal(invoke(['eval', '--compiler', compiler], {input: 'true\n()\n'}), 'true : bool/T\n() : unit/T\n')
  assert.match(invoke(['eval', '(+ 1\n false)'], {status: 1}), /^<eval>:2:2:/)
  const multiline = [
    '; ignored', '', '(let/* [', '  (n 40) ; )]', '  (m 2)]', '  (+ n m))',
    '(text/code-unit-length', '  "]);")', '(+ 1', '  :cancel', 'true',
  ].join('\r\n')
  assert.equal(invoke(['eval'], {input: multiline}), '42 : i32/T\n3 : i32/T\ntrue : bool/T\n')
  assert.match(invoke(['eval'], {input: '(+ 1\n  (*', status: 1}), /^<eval>:2:3: unclosed delimiter/)
  const recovered = spawnSync(dx, ['eval'], {cwd: app, env, encoding: 'utf8',
    input: '(+ 1\n  true)\n[)\n"oops\n1 (\n42\n'})
  assert.equal(recovered.status, 0)
  assert.equal(recovered.stdout, '42 : i32/T\n')
  assert.match(recovered.stderr, /<eval>:2:3: .*expects i32\/T/)
  assert.match(recovered.stderr, /<eval>:1:2: unexpected closing/)
  assert.match(recovered.stderr, /<eval>:1:1: invalid string/)
  assert.match(recovered.stderr, /<eval>:1:3: expected one expression/)
  // Exercise readline's terminal key handling on a pipe without requiring a pseudo-terminal.
  const terminal = execFileSync(process.execPath, ['--input-type=module', '-e',
    "process.stdin.isTTY = process.stdout.isTTY = true; await import('./tools/eval.mjs')",
    '--', 'eval', '--compiler', compiler], {
    cwd: checkout, env: {...env, TERM: 'dumb'}, encoding: 'utf8', input: '(* 3\n  (+ 4\x0342\n',
  })
  assert.match(terminal, /42 : i32\/T\n$/)
  const quoted = '"L\u2028P\u2029🙂"'
  const strict = invoke(['eval', '--stdio'], {input: '(\n\n' + quoted + '\r\n42\n'}).trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(strict, [
    {ok: false, diagnostic: '<eval>:1:1: unclosed delimiter, expected )'},
    {ok: false, diagnostic: 'expected one expression'},
    {ok: true, type: 'text/T', value: quoted},
    {ok: true, type: 'i32/T', value: '42'},
  ])
  const integers = [
    '2147483648', '-2147483649', '1.5', '(+ 1)', '(+ 1 2 3)', '(+ 1 x)',
    '(+ -2147483648 (+ 0 2147483647))',
  ].join('\n')
  const invalid = {ok: false, diagnostic: '<eval>:1:1: expected an i32/T literal'}
  assert.deepEqual(invoke(['eval', '--stdio'], {input: integers}).trimEnd().split('\n').map(line => JSON.parse(line)), [
    invalid, invalid, invalid,
    {ok: false, diagnostic: "<eval>:1:2: '+' expects 2 arguments, got 1"},
    {ok: false, diagnostic: "<eval>:1:2: '+' expects 2 arguments, got 3"},
    {ok: false, diagnostic: "<eval>:1:6: unbound name 'x'"},
    {ok: true, type: 'i32/T', value: '-1'},
  ])
  const input = [
    '(', '1 2', '(if 2 3 4)', '(i32// 1 0)', '(array/literal _ (array/literal _ (lambda [(x i32/T)] x)))',
    '(dx-eval-value)', '(import std/cli)', '(let x 42 x)', 'x',
    '(i64/literal "9223372036854775807")', '(f64/literal -0.0)', '(f32/literal "3.5")',
    '"π🌱\\n"', '(let f (lambda [(n i32/T)] (+ n 1)) (apply f 41)) ; done',
  ].join('\n')
  const replies = invoke(['eval', '--stdio'], {input}).trimEnd().split('\n').map(line => JSON.parse(line))
  for (const [i, error] of [/unclosed/, /one expression/, /expects bool/, /zero/, /cannot display/, /unbound/, /import/].entries()) {
    assert.equal(replies[i].ok, false)
    assert.match(replies[i].diagnostic, error)
  }
  assert.deepEqual(replies[7], {ok: true, type: 'i32/T', value: '42'})
  assert.match(replies[8].diagnostic, /unbound name 'x'/)
  assert.deepEqual(replies.slice(9), [
    {ok: true, type: 'i64/T', value: '9223372036854775807'},
    {ok: true, type: 'f64/T', value: '-0'},
    {ok: true, type: 'f32/T', value: '3.5'},
    {ok: true, type: 'text/T', value: '"π🌱\\n"'},
    {ok: true, type: 'i32/T', value: '42'},
  ])
}

// Keep the runtime available so a cache hit must still execute the program.
const cacheEngine = `#!/bin/bash
for arg in "$@"; do
  if [[ $arg == --entry ]]; then
    if [[ -n $READY ]]; then
      # Both launchers must miss the cache before either compiler can publish.
      set -Ce
      echo ready > "$READY"
      for ((i=0; i<1000; i++)); do
        if [[ -f $PEER ]]; then exec "$REAL_ENGINE" "$@"; fi
        sleep 0.01
      done
      echo "second compiler never reached the barrier" >&2
      exit 1
    fi
    if [[ -n $FAIL_AFTER_BUILD ]]; then
      "$REAL_ENGINE" "$@" || exit 1
      echo "compiler failed after emitting bytes" >&2
      exit 72
    fi
    if [[ -n $REPLACE_COMPILER ]]; then
      echo 'replacement compiler' > "$DX_COMPILER" || exit 1
      exec "$REAL_ENGINE" "$@"
    fi
    if [[ -n $EDIT_AFTER_BUILD ]]; then
      "$REAL_ENGINE" "$@" || exit 1
      echo '(export/fn get [] i32/T 43)' > "$EDIT_AFTER_BUILD"
      exit
    fi
    echo "compiler invoked" >&2
    exit 1
  fi
done
if [[ -n $GUEST_ARGS ]]; then
  set -C
  printf '%s\\0' "$@" > "$GUEST_ARGS" || exit 1
fi
exec "$REAL_ENGINE" "$@"
`

// The stub distinguishes a direct cache hit from a second lookup in Node.
function withScriptCache(check) {
  if (process.platform !== 'linux') return
  const sum = spawnSync('bash', ['-c', 'type -P sha256sum'], {encoding: 'utf8'})
  if (sum.status !== 0) return
  const cache = mkdtempSync(join(work, 'script cache '))
  const node = join(bin, 'node')
  const checksum = join(bin, 'sha256sum')
  env.DX_CACHE_DIR = cache
  symlinkSync(sum.stdout.trim(), checksum)
  const blockNode = () => {
    rmSync(node)
    writeFileSync(node, '#!/bin/bash\necho "node fallback" >&2\nexit 91\n', {flag: 'wx', mode: 0o755})
  }
  function restore() {
    delete env.DX_CACHE_DIR
    rmSync(checksum)
    rmSync(node)
    symlinkSync(process.execPath, node)
  }
  let result
  try {
    result = check(blockNode, cache)
  } finally {
    if (!(result instanceof Promise)) restore()
  }
  if (result instanceof Promise) return result.finally(restore)
}

function checkWarmInputs(mode) {
  withScriptCache((blockNode, cache) => {
    const args = [mode, 'main.dx']
    const output = mode === 'run' ? '42\n' : ''
    const fallback = () => {
      // A native refresh could repair the damaged record and hide the lookup miss.
      rmSync(join(bin, 'mv'))
      try {
        assert.equal(invoke(args, {status: 91}), 'node fallback\n')
      } finally {
        linkTool('mv')
      }
    }
    assert.equal(invoke(args), output)
    const dir = join(cache, 'dx-' + mode + '-v1')
    if (mode === 'check' && !lstatSync(dir, {throwIfNoEntry: false})) {
      const help = compileStandalone(compiler, join(app, 'main.dx'), '--help')
      assert.doesNotMatch(help.toString(), /\bcheck-inputs\b/)
      return
    }
    const records = readdirSync(dir).sort().map(name => join(dir, name))
    assert.equal(records.length, mode === 'run' ? 2 : 1)
    blockNode()
    assert.equal(invoke([mode, './main.dx']), output)
    if (mode === 'check') {
      // A bundled compiler can check a new file before any successful check has created the cache.
      linkTool('mkdir')
      try {
        assert.equal(invoke(args, {selected: '', cold: true}), '')
        // A script and its same-stem import must invalidate the check independently.
        const folder = mkdtempSync(join(cache, 'loose script '))
        const script = join(folder, 'probe')
        const source = '#!/usr/bin/env dx\n(import probe)\n(export/fn main [] i32/T (probe/value))'
        const verify = (status = 0) => invoke(['check', '--workspace', cache, script], {selected: '', status})
        writeFileSync(script, source, {flag: 'wx'})
        writeFileSync(script + '.dx', '(export/fn value [] i32/T 42)', {flag: 'wx'})
        assert.equal(verify(), '')
        writeFileSync(script + '.dx', '(export/fn value [] i32/T 4x)')
        utimesSync(script + '.dx', 1, 1)
        assert.equal(verify(1), script + ".dx:1:27: unbound name '4x'\n")
        writeFileSync(script + '.dx', '(export/fn value [] i32/T 43)')
        assert.equal(verify(), '')
        writeFileSync(script, source.replace('#!', ';!'))
        utimesSync(script, 1, 1)
        assert.equal(verify(1), 'expected a relative path to a .dx, .json or .csv file or script: probe\n')
        writeFileSync(script, source)
        utimesSync(script, 1, 1)
        writeFileSync(join(folder, 'lib.dx'), '(library "app")', {flag: 'wx'})
        assert.equal(verify(), '')
        writeFileSync(join(folder, 'lib.dx'), '(library')
        assert.match(verify(1), /lib\.dx/)
        const name = join(cache, 'nul.dx')
        writeFileSync(name, '(fn bad [] i32/T missing\0name)', {flag: 'wx'})
        assert.equal(invoke(['check', name], {selected: '', cold: true, status: 1}),
          name + ":1:18: unbound name 'missing\0name'\n")
      } finally {
        rmSync(join(bin, 'mkdir'))
      }
      const input = '(import std/array) (fn size [] i32/T (array/length (array/literal i32/T 1)))'
      assert.equal(invoke(['check', '-'], {input, selected: ''}), '')
      assert.equal(invoke(['check', '--compiler', compiler, '-'], {input, selected: 'invalid'}), '')
      assert.equal(invoke(['check', '-'], {input: '(import answer)', status: 1}), '<stdin>:1:1: answer.dx: not found\n')
      const query = ['--with-definition', '-', '--offsets', '23']
      const details = [{type: '(-> i32/T)', definition: '<stdin>:1:24'}]
      assert.deepEqual(JSON.parse(invoke(['type', ...query], {input, selected: ''})), details)
      assert.deepEqual(JSON.parse(invoke(['type', '--compiler', compiler, ...query], {input, selected: 'invalid'})), details)
      assert.equal(invoke(['type', ...query], {input: '(import answer)', status: 1}), '<stdin>:1:1: answer.dx: not found\n')
      const localInput = '(import answer) (fn main [] i32/T (answer/get))'
      assert.equal(invoke(['check', '--workspace', '.', '-'], {input: localInput, selected: ''}), '')
      // The same proof is valid only after checking containment in the requested workspace.
      assert.equal(invoke(['check', '--workspace', work, 'main.dx']), '')
      assert.equal(invoke(['check', '--workspace', checkout, 'main.dx'], {status: 91}), 'node fallback\n')
      assert.equal(invoke(['type', '--workspace', '.', '-', '1', '36'], {input: localInput}), '(-> i32/T)\n')
      // Inspect the installed standard namespace and a manifest dependency without a layout subprocess.
      const equality = invoke(['type', join(checkout, 'std/bool.dx'), '--select', '(inside (form export/fn =) (atom =))'])
      assert.deepEqual(JSON.parse(equality).map(hit => hit.type), ['(-> bool/T bool/T bool/T)'])
      const project = mkdtempSync(join(cache, 'library '))
      const dependency = join(project, 'provider')
      const library = join(project, 'lib.dx')
      const client = join(project, 'client.dx')
      const target = join(dependency, 'sample.dx')
      mkdirSync(dependency)
      writeFileSync(library, '(library "application" (depend dep (path "provider")))', {flag: 'wx'})
      writeFileSync(join(dependency, 'lib.dx'), '(library "provider" (expose sample))', {flag: 'wx'})
      writeFileSync(target, '(export/fn answer [] i32/T 42)', {flag: 'wx'})
      const call = '(export/fn main [] i32/T (sample/answer))'
      writeFileSync(client, '(import dep/sample :as sample)\n' + call, {flag: 'wx'})
      const locate = ['definition', client, '2', String(call.indexOf('sample/answer') + 1)]
      assert.equal(invoke(locate), target + ':1:12\n')
      const manifest = join(project, 'linked')
      renameSync(library, manifest)
      symlinkSync(manifest, library)
      assert.match(invoke(locate, {status: 1}), /lib\.dx: cannot read file/)
      rmSync(library)
      symlinkSync(basename(manifest), library)
      assert.equal(invoke(locate), target + ':1:12\n')
    }
    // An unfinished last path must not disappear when the saved list is read.
    const index = records.find(path => path.endsWith('.inputs'))
    const saved = readFileSync(index, 'utf8')
    assert.ok(saved.endsWith('\n'))
    for (const invalid of ['answer.dx', 'std/cli.dx.extra', 'compiler/../answer.dx', 'std/.dx', 'π.dx']) {
      writeFileSync(index, saved + invalid)
      fallback()
    }
    writeFileSync(index, saved)
    assert.equal(invoke(args), output)
    for (const path of [...records, compiler, join(app, 'main.dx'), join(app, 'answer.dx'), join(checkout, 'std/cli.dx')]) {
      const bytes = readFileSync(path)
      const changed = Buffer.from(bytes)
      changed[0] ^= 1
      // An old timestamp must not conceal a same-size edit.
      writeFileSync(path, changed)
      if (path.endsWith('.dx')) utimesSync(path, 1, 1)
      fallback()
      writeFileSync(path, bytes)
      if (path.endsWith('.dx')) utimesSync(path, 1, 1)
    }
    const manifest = join(app, 'lib.dx')
    writeFileSync(manifest, '(library "sample")', {flag: 'wx'})
    if (mode === 'check') {
      assert.equal(invoke(args), '')
      writeFileSync(manifest, '(library')
      assert.match(invoke(args, {status: 1}), /lib\.dx/)
    } else fallback()
    rmSync(manifest)
    const dep = join(app, 'answer.dx')
    const outside = join(cache, 'same bytes.dx')
    cpSync(dep, outside, {errorOnExist: true, force: false})
    rmSync(dep)
    symlinkSync(outside, dep)
    fallback()
    rmSync(dep)
    cpSync(outside, dep, {errorOnExist: true, force: false})
    utimesSync(dep, 1, 1)
    assert.equal(invoke(args), output)
  })
}

function checkScriptEdits() {
  const validator = spawnSync('bash', ['-c', 'type -P wasm-tools'], {encoding: 'utf8'})
  if (validator.status !== 0) return
  withScriptCache((blockNode, cache) => {
    const tool = join(bin, 'wasm-tools')
    symlinkSync(resolve(validator.stdout.trim()), tool)
    const tools = ['grep', 'mkdir']
    for (const name of tools) linkTool(name)
    try {
      const script = join(cache, 'answer')
      const library = join(cache, 'reader')
      const output = join(cache, 'result.wasm')
      const header = '#!/usr/bin/env dx\n(import answer)\n'
      const source = header + `(import std/cli)
(import std/text)
(fn main [] unit/T
  (do
    (cli/println (answer/get))
    (cli/println (match (cli/args)
      ((:array a b) (text/format a " " b))
      (_ (trap))))))`
      const read = header + '(export/fn read [] i32/T (+ (answer/get) 0))'
      writeFileSync(script, source, {flag: 'wx'})
      writeFileSync(library, read, {flag: 'wx'})
      writeFileSync(script + '.dx', '(export/fn get [] i32/T 42)', {flag: 'wx'})
      const execute = () => invoke(['run', script, 'a b', '--help'], {selected: ''})
      const build = (file, ...flags) => invoke(['build', ...flags, file, '-o', output], {selected: ''})
      const checkWat = (file, ...flags) => {
        const expected = execFileSync(tool, ['print', '--name-unnamed', output], {encoding: 'utf8'})
        assert.equal(invoke(['build', ...flags, file, '--format', 'wat', '-o', '-'], {selected: ''}), expected)
      }
      const moduleValue = () => {
        build(library, '--module')
        return new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports.read()
      }
      // A previous host build can have a module record without a direct proof.
      const previous = join(cache, 'previous.dx')
      writeFileSync(previous, '(export/fn value [] i32/T 42)', {flag: 'wx'})
      const recorded = ['build', '--module', previous, '-o', output]
      const installed = join(checkout, 'lib/dx.wasm')
      const checksum = join(bin, 'sha256sum')
      const hidden = join(cache, 'hidden-checksum')
      const command = join(cache, 'command.dx')
      writeFileSync(command, '(fn main [] unit/T ())', {flag: 'wx'})
      const wat = ['build', command, '--format', 'wat', '-o', '-']
      let expected
      renameSync(checksum, hidden)
      try {
        assert.equal(invoke([...recorded, '--format', 'wat'], {selected: installed}), '')
        expected = invoke(wat, {selected: installed})
      } finally {
        renameSync(hidden, checksum)
      }
      assert.match(expected, /\(export "_start"/)
      blockNode()
      assert.equal(invoke(wat, {selected: ''}), expected)
      assert.equal(invoke(['run', command], {selected: ''}), '')
      assert.equal(invoke(wat, {selected: ''}), expected)
      // An older module record must not send a new direct build through Node.
      writeFileSync(previous, '(export/fn value [] i32/T 43)')
      utimesSync(previous, 1, 1)
      const verifyRecorded = selected => {
        assert.equal(invoke(recorded, {selected}), '')
        assert.equal(new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports.value(), 43)
      }
      if (process.arch === 'x64') verifyRecorded(installed)
      verifyRecorded('')
      verifyRecorded('')
      if (process.arch === 'x64') {
        assert.equal(invoke(['build', '--module', library, '-o', output]), '')
        assert.equal(new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports.read(), 42)
        assert.equal(invoke(['run', script, 'a b', '--help']), '42\na b --help\n')
      }
      assert.equal(execute(), '42\na b --help\n')
      assert.equal(moduleValue(), 42)
      assert.equal(build('main.dx', '--workspace', app), '')
      const saved = readFileSync(output)
      assert.ok(WebAssembly.validate(saved))
      const broken = join(cache, 'broken.dx')
      writeFileSync(broken, '(export/fn bad [] i32/T unknown)', {flag: 'wx'})
      assert.equal(invoke(['build', '--module', broken, '-o', output], {selected: '', status: 1}),
        broken + ":1:25: unbound name 'unknown'\n")
      assert.deepEqual(readFileSync(output), saved)
      writeFileSync(script + '.dx', '(export/fn get [] i32/T 43)')
      utimesSync(script + '.dx', 1, 1)
      assert.equal(execute(), '43\na b --help\n')
      assert.equal(moduleValue(), 43)
      writeFileSync(library, read.replace(' 0)', ' 1)'))
      utimesSync(library, 1, 1)
      assert.equal(moduleValue(), 44)
      checkWat(library, '--module')
      writeFileSync(script, source.replace('(answer/get)', '(+ (answer/get) 2)'))
      utimesSync(script, 1, 1)
      assert.equal(build(script), '')
      assert.ok(WebAssembly.validate(readFileSync(output)))
      checkWat(script)
      assert.equal(execute(), '45\na b --help\n')
      // The compiler must detect a host requirement even when the entry does not mention it.
      const indirect = join(cache, 'indirect.dx')
      writeFileSync(indirect, source, {flag: 'wx'})
      writeFileSync(script + '.dx', '(import std/clock) (export/fn get [] i32/T (do (clock/now) 43))')
      assert.equal(invoke(['run', indirect], {selected: '', status: 1}), 'Monotonic clock access requires --allow-clock\n')
      writeFileSync(script + '.dx', '(export/fn get [] i32/T 43)')
      // A newly reachable clock import requires the host to check the grant.
      const timed = source.replace('(import std/text)', '(import std/text) (import std/clock)')
      writeFileSync(script, timed.replace('(do', '(do (clock/now)'))
      assert.equal(invoke(['run', script], {selected: '', status: 1}), 'Monotonic clock access requires --allow-clock\n')
      // The module alone cannot identify the supported clock operation.
      writeFileSync(script, '#!/usr/bin/env dx\n(export/import/fn read "wasi:clocks/monotonic-clock@0.2.0" "resolution" [] i64/T)\n' +
        '(fn main [] unit/T (do (read) ()))')
      assert.equal(invoke(['run', script], {selected: '', status: 91}), 'node fallback\n')
    } finally {
      for (const name of tools) rmSync(join(bin, name))
      rmSync(tool)
    }
  })
}

function checkWarmBuild() {
  withScriptCache((blockNode, cache) => {
    const output = join(app, 'repeated.wasm')
    const command = ['build', 'main.dx', '-o', output]
    const module = ['build', '--module', 'main.dx', '-o', output]
    invoke(command)
    const program = readFileSync(output)
    invoke(module)
    const library = readFileSync(output)
    assert.notDeepEqual(program, library)
    // The printer runs once and never publishes partial output.
    const tool = join(bin, 'wasm-tools')
    writeFileSync(tool, `#!/bin/bash
echo "$1" >>"$DX_CACHE_DIR/attempts"
echo partial >"$5"
echo 'main.dx:1:2: printer failed' >&2
exit 7
`, {flag: 'wx', mode: 0o755})
    try {
      for (const args of [command, module]) {
        const diagnostic = invoke([...args, '--format', 'wat'], {status: 1})
        assert.equal(diagnostic, join(app, 'main.dx') + ':1:2: printer failed\n')
        assert.deepEqual(readFileSync(output), library)
      }
      assert.equal(readFileSync(join(cache, 'attempts'), 'utf8'), 'print\nprint\n')
    } finally {
      rmSync(tool)
    }
    blockNode()
    for (const [args, bytes] of [[command, program], [module, library]]) {
      assert.equal(invoke(args), '')
      assert.deepEqual(readFileSync(output), bytes)
    }
    assert.equal(invoke(['run', 'main.dx']), '42\n')
    // A wider workspace or a leading parent still selects the same loose entry.
    const parent = '../app/main.dx'
    const scoped = ['--workspace', '..']
    const run = ['run', ...scoped, parent]
    const build = ['build', ...scoped, 'main.dx', '-o', output]
    const libraryBuild = ['build', ...scoped, '--module', parent, '-o', output]
    assert.equal(invoke(['run', parent]), '42\n')
    assert.equal(invoke(run), '42\n')
    assert.equal(invoke(build), '')
    assert.deepEqual(readFileSync(output), program)
    assert.equal(invoke(libraryBuild), '')
    assert.deepEqual(readFileSync(output), library)
    for (const mode of ['run', 'build']) {
      assert.equal(invoke([mode, '--workspace', checkout, parent], {status: 91}), 'node fallback\n')
    }
    const input = join(app, 'answer.dx')
    const saved = readFileSync(input)
    writeFileSync(input, saved.toString().replace('42', '43'))
    utimesSync(input, 1, 1)
    for (const args of [command, module, run, build, libraryBuild]) {
      assert.equal(invoke(args, {status: 91}), 'node fallback\n')
    }
    writeFileSync(input, saved)
    utimesSync(input, 1, 1)
    // Damaged module bytes cannot replace the destination or affect the command.
    const dir = join(cache, 'dx-module-v1')
    const path = join(dir, readdirSync(dir).find(file => file.endsWith('.wasm')))
    writeFileSync(path, 'damaged')
    assert.equal(invoke(module, {status: 91}), 'node fallback\n')
    assert.deepEqual(readFileSync(output), library)
    assert.equal(invoke(command), '')
    assert.deepEqual(readFileSync(output), program)
  })
}

function checkWarmRecovery(expected) {
  withScriptCache((blockNode, cache) => {
    const input = readFileSync(join(app, 'answer.wasm'))
    const args = ['recover', 'answer.wasm', 'answer']
    blockNode()
    for (const selected of ['', compiler]) {
      const usage = invoke(['recover', '--compiler', compiler, '-h'], {selected}).match(/^Usage: dx recover .*\n(?:    .*\n)*/)[0]
      assert.equal(invoke(args, {selected, cold: true}), expected)
      assert.equal(invoke(['recover', '-', 'answer'], {input, selected}), expected)
      for (const flags of [[], ['--wat'], ['--custom-descriptors', '--custom-descriptors', '-'],
        ['--wat', '--wat', '-'], ['--unknown', '-'], ['-h', 'answer']]) {
        assert.equal(invoke(['recover', ...flags], {selected, status: 2}), usage)
      }
      assert.equal(invoke(['recover', 'absent.wasm'], {selected, status: 1}),
        'Cannot open recovery input: absent.wasm\n')
      assert.equal(invoke(['recover', '--wat', '-'], {selected, status: 1}),
        'Recovering WAT requires wasm-tools on PATH.\n')
    }
    // Publish a real proof before editing the reader without changing its size or timestamp.
    mkdirSync(join(cache, 'dx-run-v1'))
    linkTool('grep')
    linkTool('wasm-tools')
    try {
      assert.equal(invoke(args), expected)
      assert.ok(readdirSync(join(cache, 'dx-run-v1')).some(file => file.endsWith('.inputs')))
    } finally {
      rmSync(join(bin, 'wasm-tools'))
      rmSync(join(bin, 'grep'))
    }
    for (const name of ['missing', '--wat', '--help', 'two words', 'π']) {
      assert.equal(invoke(['recover', '-', 'answer', name], {input, status: 1}), 'unknown export ' + name + '\n')
    }
    assert.equal(invoke(['recover', '-'], {input: 'bad', status: 1}), 'unexpected end of Wasm input at byte 0\n')
    // A failed assembler can leave a complete binary behind.
    // Keep it away from the reader and never retry a consumed stream.
    const parser = join(bin, 'wasm-tools')
    writeFileSync(parser, `#!/bin/bash
echo "$*" >>"$DX_CACHE_DIR/parsed"
cat answer.wasm
if [[ $3 == - ]]; then
  IFS= read -r text
  if [[ $text != '(module)' ]]; then printf 'assembly\\0failed  \\n' >&2; exit 7; fi
fi
`, {flag: 'wx', mode: 0o755})
    try {
      assert.equal(invoke(['recover', 'answer.wat', 'answer']), expected)
      const stream = ['recover', '--custom-descriptors', '--wat', '-', 'answer']
      assert.equal(invoke(stream, {input: '(module)\n'}), expected)
      assert.equal(invoke(stream, {input: 'broken\n', status: 1}), 'assembly\0failed\n')
      assert.equal(readFileSync(join(cache, 'parsed'), 'utf8'), 'parse -- answer.wat\nparse -- -\nparse -- -\n')
    } finally {
      rmSync(parser)
    }
    const helper = join(checkout, 'tools/recovery.dx')
    const bytes = readFileSync(helper)
    const time = lstatSync(helper)
    try {
      const changed = Buffer.from(bytes)
      changed[0] ^= 1
      writeFileSync(helper, changed)
      utimesSync(helper, 1, 1)
      assert.match(invoke(args, {status: 1}), /recovery.dx/)
    } finally {
      writeFileSync(helper, bytes)
      utimesSync(helper, time.atime, time.mtime)
    }
    assert.equal(invoke(args), expected)
  })
}

function checkCommandCache() {
  const cache = join(checkout, '_build', 'dx-standalone-v2')
  const main = join(app, 'main.dx')
  const dependency = join(app, 'answer.dx')
  const standard = join(checkout, 'std/cli.dx')
  const bytes = readFileSync(join(app, 'main.wasm'))
  assert.deepEqual(bytes, compileStandalone(compiler, main, 'build'))
  assert.deepEqual(WebAssembly.Module.customSections(new WebAssembly.Module(bytes), 'dx.inputs'), [])
  // Both modes use the same source, compiler and workspace but different exports.
  const plain = ['build', '--module', 'main.dx', '-o', 'plain.wasm']
  invoke(plain)
  const module = readFileSync(join(app, 'plain.wasm'))
  assert.deepEqual(module, compileStandalone(compiler, main, 'module'))
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(module))
  assert.deepEqual(exports.filter(e => e.kind === 'function').map(e => e.name), [])
  const records = readdirSync(cache)
  assert.equal(records.length, 1)
  const record = join(cache, records[0])
  // A case-insensitive volume can resolve a different spelling of the same entry.
  const alternate = ['build', 'MAIN.dx', '-o', 'alternate.wasm']
  const insensitive = existsSync(join(app, 'MAIN.dx'))
  if (insensitive) invoke(alternate)
  const engine = join(bin, 'wasmtime')
  env.REAL_ENGINE = realpathSync(engine)
  rmSync(engine)
  writeFileSync(engine, cacheEngine, {mode: 0o755, flag: 'wx'})
  const miss = (...flags) => assert.match(invoke(['build', ...flags, 'main.dx'], {status: 1}), /compiler invoked/)
  env.DX_CACHE_DIR = 'relative'
  assert.match(invoke(['build', 'main.dx'], {status: 2}), /DX_CACHE_DIR must be an absolute path/)
  env.DX_CACHE_DIR = join(work, 'cold cache')
  miss()
  delete env.DX_CACHE_DIR
  // A cache hit must still configure the guest heap independently of the compiler heap.
  env.GUEST_ARGS = join(work, 'guest arguments')
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  const args = readFileSync(env.GUEST_ARGS, 'utf8').split('\0')
  delete env.GUEST_ARGS
  assert.deepEqual(args.filter(arg => arg.startsWith('gc-heap-initial-size=')), ['gc-heap-initial-size=' + 8 * 2 ** 20])
  invoke(['build', 'main.dx', '-o', 'warm.wasm'])
  assert.deepEqual(readFileSync(join(app, 'warm.wasm')), bytes)
  if (insensitive) {
    const saved = readFileSync(join(app, 'alternate.wasm'))
    rmSync(join(app, 'alternate.wasm'))
    invoke(alternate)
    assert.deepEqual(readFileSync(join(app, 'alternate.wasm')), saved)
    rmSync(join(app, 'alternate.wasm'))
  }
  rmSync(join(app, 'plain.wasm'))
  invoke(plain)
  assert.deepEqual(readFileSync(join(app, 'plain.wasm')), module)
  miss('--source-map')
  for (const path of [main, dependency, standard, compiler]) {
    const original = readFileSync(path)
    const changed = Buffer.from(original)
    changed[changed.length - 1] ^= 1
    writeFileSync(path, changed)
    miss()
    assert.match(invoke(plain, {status: 1}), /compiler invoked/)
    writeFileSync(path, original)
  }
  const original = readFileSync(dependency)
  rmSync(dependency)
  miss()
  const outside = join(work, 'external.dx')
  writeFileSync(outside, original, {flag: 'wx'})
  symlinkSync(outside, dependency)
  miss()
  rmSync(dependency)
  writeFileSync(dependency, original, {flag: 'wx'})
  const manifest = join(app, 'lib.dx')
  writeFileSync(manifest, '(library "sample")', {flag: 'wx'})
  miss()
  rmSync(manifest)
  const damaged = readFileSync(record)
  assert.deepEqual(damaged.subarray(-bytes.length), bytes)
  damaged[damaged.length - 1] ^= 1
  writeFileSync(record, damaged)
  miss()
  writeFileSync(record, '{')
  miss()
  // Replace the selected compiler after cache lookup but before Wasmtime opens its input.
  // This build must use the original snapshot and the next one must see the replacement.
  const selected = readFileSync(compiler)
  env.REPLACE_COMPILER = '1'
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  delete env.REPLACE_COMPILER
  assert.equal(readFileSync(compiler, 'utf8'), 'replacement compiler\n')
  miss()
  writeFileSync(compiler, selected)
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  rmSync(record)
  // Change a dependency after compilation but before the launcher can publish its record.
  env.EDIT_AFTER_BUILD = dependency
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  delete env.EDIT_AFTER_BUILD
  miss()
  rmSync(engine)
  symlinkSync(env.REAL_ENGINE, engine)
  assert.equal(invoke(['run', 'main.dx']), '43\n')
  writeFileSync(dependency, original)
  writeFileSync(manifest, '(library "sample")', {flag: 'wx'})
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  rmSync(engine)
  writeFileSync(engine, cacheEngine, {mode: 0o755, flag: 'wx'})
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  const lock = join(app, 'dx.lock')
  writeFileSync(lock, 'invalid', {flag: 'wx'})
  miss()
  rmSync(lock)
  rmSync(manifest)
  miss()
  rmSync(engine)
  symlinkSync(env.REAL_ENGINE, engine)
  delete env.REAL_ENGINE
  // A broken cache directory must not prevent the next build.
  rmSync(record)
  rmSync(cache, {recursive: true})
  writeFileSync(cache, 'unavailable', {flag: 'wx'})
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  rmSync(cache)
}

async function checkTransitiveCache() {
  const entry = join(app, 'transitive.dx')
  const leaf = join(app, 'leaf.dx')
  const output = join(app, 'transitive.wasm')
  const build = ['build', 'transitive.dx', '-o', 'transitive.wasm']
  writeFileSync(entry, `(import wrapper)
(import std/cli)
(import std/option)
(fn main [] unit/T
  (let args (cli/args)
    (do
      (cli/println (wrapper/value))
      (if (= (array/length args) 0) ()
        (do
          (cli/println (option/value-or (cli/env "DX_RUN_SAMPLE") (option/value-or (cli/env "check_compiler") "hidden")))
          (cli/println (array/get args 0)))))))`, {flag: 'wx'})
  writeFileSync(join(app, 'wrapper.dx'), '(import leaf) (export/fn value [] i32/T (leaf/number))', {flag: 'wx'})
  const valid = '(export/fn (id A) [(x A)] A x) (export/fn (wrap B) [(x B)] B (id x))'
  const timestamp = Math.floor(Date.now() / 1000)
  utimesSync(entry, timestamp, timestamp)
  function update(value, generic = valid, flag = 'w') {
    const source = `(export/enum (Box T) (Wrap T)) (export/trait Show (show [Self] i32/T))
(export/fn number [(n i32/T :default ${value})] i32/T n)
${generic}`
    writeFileSync(leaf, source, {flag})
    utimesSync(leaf, timestamp, timestamp)
  }
  update(41, valid, 'wx')
  invoke(build)
  assert.equal(invoke(['run', 'transitive.dx']), '41\n')
  update(42)
  assert.equal(invoke(['run', 'transitive.dx']), '42\n')
  const source = readFileSync(entry, 'utf8')
  for (const fallback of ['masked', 'hidden']) {
    writeFileSync(entry, source.replace('"hidden"', '"' + fallback + '"'))
    utimesSync(entry, timestamp, timestamp)
    assert.equal(invoke(['run', 'transitive.dx', 'arg']), `42\n${fallback}\narg\n`)
  }
  invoke(build)
  const previous = readFileSync(output)
  assert.deepEqual(previous, compileStandalone(compiler, entry, 'build'))
  function failedBuild() {
    const diagnostic = invoke(build, {status: 1})
    assert.deepEqual(readFileSync(output), previous)
    assert.equal(invoke(build, {status: 1, cold: true}), diagnostic)
    assert.deepEqual(readFileSync(output), previous)
    return diagnostic
  }
  // An invalid unused declaration must invalidate a warm build without replacing its output.
  for (const [generic, message] of [
    [valid.replace('A x)', 'A 42)'), '3:29: function result expects A, got i32/T'],
    [valid.replace('(id A)', '(id (A Show))'), "3:70: 'id' requires B to implement Show"],
    ['(export/fn (grow A) [(x A)] unit/T (grow (variant (Box A) Wrap x)))', '3:36: expanding generic call is unsupported'],
  ]) {
    update(42, generic)
    const diagnostic = leaf + ':' + message + '\n'
    assert.equal(failedBuild(), diagnostic)
    assert.equal(invoke(['run', 'transitive.dx'], {status: 1}), diagnostic)
  }
  rmSync(leaf)
  assert.match(failedBuild(), /leaf/)
  update(42, valid, 'wx')
  const unrelated = join(app, 'unrelated.dx')
  writeFileSync(unrelated, '(', {flag: 'wx'})
  const engine = join(bin, 'wasmtime')
  env.REAL_ENGINE = realpathSync(engine)
  rmSync(engine)
  writeFileSync(engine, cacheEngine, {mode: 0o755, flag: 'wx'})
  // Restoring the last good inputs must reuse the record even beside a broken unrelated file.
  rmSync(output)
  invoke(build)
  assert.deepEqual(readFileSync(output), previous)
  rmSync(unrelated)
  update(43)
  const expected = compileStandalone(compiler, entry, 'build')
  assert.notDeepEqual(expected, previous)
  try {
    // A complete reply followed by a failed exit must publish neither the output nor the cache entry.
    env.FAIL_AFTER_BUILD = '1'
    assert.equal(invoke(build, {status: 1}), 'compiler failed after emitting bytes\n')
    delete env.FAIL_AFTER_BUILD
    assert.deepEqual(readFileSync(output), previous)
    assert.match(invoke(build, {status: 1}), /compiler invoked/)
    const outputs = [output, join(app, 'concurrent.wasm')]
    const ready = outputs.map(path => path + '.ready')
    const launch = promisify(execFile)
    const jobs = outputs.map((path, i) => launch(dx, ['build', 'transitive.dx', '-o', path], {
      cwd: app, env: {...env, READY: ready[i], PEER: ready[1 - i]}, timeout: 30000,
    }))
    for (const job of await Promise.allSettled(jobs)) {
      if (job.status === 'rejected') throw job.reason
      assert.equal(job.value.stderr, '')
    }
    for (const marker of ready) assert.equal(readFileSync(marker, 'utf8'), 'ready\n')
    for (const path of outputs) {
      assert.deepEqual(readFileSync(path), expected)
      rmSync(path)
    }
    // The shim rejects any further compilation but still executes the guest.
    const reads = await Promise.allSettled([
      launch(dx, build, {cwd: app, env}),
      launch(dx, ['run', 'transitive.dx'], {cwd: app, env}),
    ])
    for (const job of reads) {
      if (job.status === 'rejected') throw job.reason
      assert.equal(job.value.stderr, '')
    }
    assert.equal(reads[1].value.stdout, '43\n')
    assert.deepEqual(readFileSync(output), expected)
    env.DX_RUN_SAMPLE = 'granted'
    // A shell marker for check must not replace the value a program receives from run.
    env.check_compiler = 'application'
    const literal = '--env=unchanged * 🙂'
    assert.equal(invoke(['run', '--env', 'DX_RUN_SAMPLE', 'transitive.dx', literal]), `43\ngranted\n${literal}\n`)
    assert.equal(invoke(['run', '--env', 'check_compiler', 'transitive.dx', 'next']), '43\napplication\nnext\n')
    assert.equal(invoke(['run', 'transitive.dx', 'next']), '43\nhidden\nnext\n')
  } finally {
    delete env.DX_RUN_SAMPLE
    delete env.check_compiler
    rmSync(engine)
    symlinkSync(env.REAL_ENGINE, engine)
    delete env.REAL_ENGINE
  }
}

async function checkSession() {
  const child = spawn(dx, ['check', '--stdio', 'main.dx'], {cwd: app, env, timeout: 90000})
  const closed = once(child, 'close')
  const lines = protocolLines(child.stdout)
  let errors = ''
  child.stderr.on('data', chunk => { errors += chunk })
  async function request(line = 'check') {
    child.stdin.write(line + '\n')
    const {value, done} = await lines.next()
    assert.equal(done, false, 'checker exited early ' + errors)
    return JSON.parse(value)
  }
  async function expect(ok, diagnostic) {
    assert.deepEqual(await request(), ok ? {ok} : {ok, diagnostic})
  }
  async function compare(ok) {
    const diagnostic = invoke(['check', 'main.dx'], {status: ok ? 0 : 1}).trimEnd()
    await expect(ok, diagnostic)
    return diagnostic
  }
  const dep = join(app, 'answer.dx')
  const original = readFileSync(dep)
  try {
    await compare(true)
    assert.deepEqual(await request('type 3 34'), {ok: true, type: '(-> i32/T)'})
    assert.deepEqual(await request('definition 3 34'), {ok: true, definition: dep + ':1:12'})
    assert.deepEqual(await request('type 99 1'), {ok: true, type: null})
    assert.equal((await request('type 0 1')).ok, false)
    writeFileSync(dep, '(export/fn get [] i32/T true)')
    assert.ok((await compare(false)).startsWith(dep + ':1:'))
    rmSync(dep)
    await compare(false)
    writeFileSync(dep, '(export/fn get [] text/T "hello")', {flag: 'wx'})
    assert.deepEqual(await request('type 3 34'), {ok: true, type: '(-> text/T)'})
    writeFileSync(dep, original)
    const manifest = join(app, 'lib.dx')
    writeFileSync(manifest, '(library "demo" (unknown))', {flag: 'wx'})
    await compare(false)
    rmSync(manifest)
    await compare(true)
    const entry = join(app, 'main.dx')
    const originalEntry = readFileSync(entry)
    const imported = join(app, 'dep.dx')
    writeFileSync(imported, '', {flag: 'wx'})
    await checkImportEdits(entry, imported, compare)
    // The callback-edits group also compares these replies with fresh compiler instances.
    await checkCallbackEdits(entry, imported, expect, request)
    rmSync(imported)
    writeFileSync(entry, originalEntry)
    await compare(true)
  } finally {
    child.stdin.end()
    const [status] = await closed
    assert.equal(status, 0, errors)
    assert.equal(errors, '')
  }
}

function checkShebang() {
  const source = `#!/usr/bin/env dx
(import std/cli)
(import answer)
(fn main [] unit/T
  (match (cli/args)
    ((:array) (cli/println (answer/get)))
    ((:array first second) (do (cli/println first) (cli/println second)))
    (_ (cli/exit 42))))
`
  const options = {cwd: work, env: {...env, DX_COMPILER: '', PATH: checkout + ':' + bin}, encoding: 'utf8'}
  for (const name of ['script.dx', 'my script']) {
    const path = join(app, name)
    writeFileSync(path, source, {flag: 'wx', mode: 0o755})
    assert.equal(execFileSync(path, [], options), '42\n')
    assert.equal(execFileSync(path, ['--env', 'two words 🙂'], options), '--env\ntwo words 🙂\n')
    assert.equal(spawnSync(path, ['--help'], options).status, 42)
    assert.equal(invoke(['run', name]), '42\n')
    invoke(['check', name])
    invoke(['build', name, '-o', name + '.wasm'])
    assert.ok(WebAssembly.validate(readFileSync(path + '.wasm')))
    invoke(['fmt', '--check', name])
    assert.match(invoke(['select', '(form fn main)', name]), /:4:1: \(fn main/)
    writeFileSync(path, '#!/usr/bin/env dx\n(fn main [] unit/T missing)\n')
    assert.equal(invoke(['check', name], {status: 1}), path + ":2:20: unbound name 'missing'\n")
    for (const prefix of ['', '#', '\0#!', '#\0!', '\ufeff#!', '\n#!']) {
      writeFileSync(path, prefix)
      assert.match(invoke([path], {status: 2}), /^Usage: dx /)
    }
    rmSync(path)
  }
}

// Exercise installed module help before Node joins the path.
function checkModuleHelp() {
  const file = 'array.dx'
  const input = '; 🦊 Keeps the value.\r\n(export/fn keep [] i32/T 42)\n'
  const options = {selected: join(work, 'missing.wasm'), input}
  const library = join(checkout, 'std')
  const names = readdirSync(library).filter(name => name.endsWith('.dx') && !name.endsWith('.test.dx'))
    .map(name => name.slice(0, -3))
  const list = modules => 'Use dx help std/MODULE or dx help std/MODULE/SYMBOL.\n\n' +
    modules.sort().map(name => 'std/' + name + '\n').join('')
  const added = []
  try {
    for (const source of ['sample-entry.dx', 'sample.dx', 'sample.test.dx']) {
      const path = join(library, source)
      writeFileSync(path, '; Sample.\n; More about 🌿ΟΣ.\n(export/fn mark [] unit/T ())\n', {flag: 'wx'})
      added.push(path)
    }
    const all = [...names, 'sample', 'sample-entry'].sort()
    assert.equal(invoke(['help', 'std'], options), list(all))
    const catalog = invoke(['help', '--sexp', 'std'], options)
    assert.deepEqual([...catalog.matchAll(/^\(module "std\/(.+)"$/gm)].map(match => match[1]), all)
    assert.equal(invoke(['help', '--search', '🌿ος'], options),
      'std/sample/mark  Sample.\nstd/sample-entry/mark  Sample.\n')
    assert.equal(invoke(['help', '--search', '🌿οσ'], {...options, status: 2}),
      'No standard library documentation matches 🌿οσ.\n')
    assert.match(invoke(['help', '--sexp', '--search', 'std/array/get'], options), /\(builtin \(array\/get /)
  } finally {
    for (const path of added) rmSync(path)
  }
  assert.equal(invoke(['help', 'std'], options), list(names))
  write(file, input)
  try {
    assert.equal(invoke(['help', '--file', file, 'keep'], options), '(fn keep [] i32/T)\n\n🦊 Keeps the value.\n')
    assert.match(invoke(['help', '--sexp', '--file', '-'], options), /\(location 2 23 34\)/)
    assert.equal(invoke(['help', '--file', file, '--search', 'VALUE'], options),
      'array.dx/keep  🦊 Keeps the value.\n')
    assert.equal(invoke(['help', '--sexp', '--file', '-', '--search', '🦊'], options),
      invoke(['help', '--sexp', '--file', '-', 'keep'], options))
    assert.equal(invoke(['help', '--file', file, '--search', 'array'], {...options, status: 2}),
      'No documentation in array.dx matches array.\n')
    assert.equal(invoke(['help', '--file', file, 'get'], {...options, status: 2}),
      'Unknown symbol get. Try dx help --file "array.dx".\n')
    assert.equal(invoke(['help', '--file', '-'], {...options, input: Buffer.from([0xff]), status: 2}),
      '<stdin>: invalid UTF-8\n')
    assert.match(invoke(['help', 'std/array/set'], options), /Built-in operation \(no import required\)/)
    assert.match(invoke(['help', '--sexp', 'std/f64//'], options), /\(builtin \(f64\/\/ left right\)/)
    assert.match(invoke(['help', 'std/text', 'format'], options), /requires .*import std\/text/)
  } finally {
    rmSync(join(app, file))
  }
}

function checkCatalog() {
  // Compare all source signatures, summaries and built-ins without running a compiler.
  const help = ['help', '--sexp', 'std']
  const missing = join(work, 'missing.wasm')
  const expected = execFileSync(join(repo, 'dx'), help, {encoding: 'utf8', env: {...env, DX_COMPILER: missing}})
  assert.equal(invoke(help, {selected: missing}), expected)
  // Standard pages replace malformed bytes without repeating earlier matches.
  const search = ['help', '--search', 'std/array/get']
  const earlier = invoke(search, {selected: missing})
  const late = join(checkout, 'std/zzz.dx')
  const source = Buffer.concat([Buffer.from('; std/array/get '), Buffer.from([0xff]), Buffer.from('\n(export/fn hit [] unit/T ())')])
  writeFileSync(late, source, {flag: 'wx'})
  try {
    assert.match(invoke(['help', 'std/zzz'], {selected: missing}), /std\/array\/get \ufffd/)
    assert.equal(invoke(search, {selected: missing}), earlier + 'std/zzz/hit  std/array/get \ufffd\n')
  } finally {
    rmSync(late)
  }
}

// A single stream must not depend on the directory and batch helpers.
function checkStreamLoading() {
  const path = join(checkout, 'tools/stream.sh')
  const saved = path + '.saved'
  const input = '(export/fn one [] i32/T 1)'
  const options = {selected: '', input}
  renameSync(path, saved)
  try {
    writeFileSync(path, 'exit 91\n', {flag: 'wx'})
    assert.equal(invoke(['fix', '-'], options), input)
    assert.equal(invoke(['fmt', '--check', '-'], options), '')
    assert.equal(invoke(['search', '-l', 'one', '-'], options), '-\n')
    assert.equal(invoke(['select', '--forms', '(atom one)', '-'], options), 'one\n')
    assert.equal(invoke(['search', 'one', '.'], {...options, status: 91}), '')
  } finally {
    renameSync(saved, path)
  }
}

// Multi-file writes need dynamic descriptors and empty arrays under nounset.
function canBatchFormat() {
  return process.platform === 'linux' && existsSync('/proc/self/fd') &&
    spawnSync('bash', ['-uc', 'a=(); : "${a[@]}"; exec {fd}</dev/null'], {env}).status === 0
}

// Run before Node joins the path so a fallback cannot hide a missing preview.
async function checkSourcePreviews() {
  const auto = {selected: ''}
  const name = 'source 🙂.dx'
  const input = '\ufeff(export/fn f [] i32/T 1\r\n'
  const fixed = '\ufeff(export/fn f [] i32/T 1)\r\n'
  write(name, input)
  // Single-file and stdin searches have no directory grant or Node fallback here.
  assert.equal(invoke(['search', 'i32', './' + name], auto), './' + name + ':1:\ufeff(export/fn f [] i32/T 1\n')
  assert.equal(invoke(['search', '-l', '--ignore-case', 'STRASSE', '-'], {...auto, input: 'Straße'}), '-\n')
  assert.equal(invoke(['search', '--', '-i', '-'], {...auto, input: '-I\r\n-i'}), '-:2:-i\n')
  assert.equal(invoke(['search', '-i', '�', '-'], {...auto, input: Buffer.from([0xf0, 0x90])}), '-:1:�\n')
  assert.equal(invoke(['search', '-l', 'x', '-'], {...auto, input: 'x\n\0', status: 1}), '')
  assert.equal(invoke(['fix', name], auto), fixed)
  assert.equal(invoke(['fix', '--edits', name], auto), name + ":1:25: insert ')'\n")
  assert.equal(invoke(['fix', '--edits', '-'], {...auto, input}), "<stdin>:1:25: insert ')'\n")
  assert.equal(invoke(['fix', '--edits', '-'], {...auto, input: fixed}), '')
  assert.equal(readFileSync(join(app, name), 'utf8'), input)
  assert.equal(invoke(['fix', '-'], {...auto, input}), fixed)
  const greeting = '(fn main [] unit/T (cli/println "hello"))\r\n'
  const addCli = ['fix', '--import', 'std/cli']
  const withCli = '(import std/cli)\r\n\r\n' + greeting
  assert.equal(invoke([...addCli, '-'], {...auto, input: greeting}), withCli)
  assert.equal(invoke([...addCli, '--stdin-file', name], {...auto, input: greeting}), withCli)
  assert.equal(readFileSync(join(app, name), 'utf8'), input)
  assert.match(invoke([...addCli, name], {...auto, status: 1}), /unexpected byte order mark/)
  assert.equal(invoke(['fmt', '-'], {...auto, input: '\ufeff(export/fn f [] i32/T\n1)\r\n'}), '\ufeff(export/fn f [] i32/T\n  1)\r\n')
  const invalid = {...auto, status: 1}
  const unformatted = '(export/fn f [] i32/T\n1)\n'
  assert.equal(invoke(['fmt', '--check', '-'], {...auto, input: fixed}), '')
  assert.equal(invoke(['fmt', '--check', '-'], {...invalid, input: unformatted}), '<stdin>\n')
  writeFileSync(join(app, name), unformatted)
  assert.equal(invoke(['fmt', '--check', name], invalid), name + '\n')
  // Format checks keep reporting errors after a failure and still fail after a clean file.
  write('formatted.dx', fixed)
  write('invalid.dx', Buffer.from([0xff]))
  assert.equal(invoke(['fmt', '--check', name, 'invalid.dx', './' + name, 'formatted.dx'], invalid),
    name + '\ninvalid.dx: The encoded data was not valid for encoding utf-8\n./' + name + '\n')
  {
    // Explicit project files and scripts share the formatter even without Node.
    const folder = join(app, 'preview-format')
    const manifest = 'preview-format/lib.dx'
    const script = 'preview-format/run'
    const form = 'preview-format/query.sexp'
    const header = '#!/usr/bin/env dx\n'
    const library = '\ufeff(library "app"\r\n(target main (command "main.dx")))\r\n'
    mkdirSync(folder)
    try {
      write(manifest, library)
      write(script, header + unformatted)
      write(form, '(task\nstart)')
      assert.equal(invoke(['fmt', '--check', manifest], invalid), manifest + '\n')
      assert.equal(invoke(['fmt', '--check', script, manifest, form], invalid), [script, manifest, form, ''].join('\n'))
      if (process.platform === 'linux' && existsSync('/proc/self/fd')) {
        assert.equal(invoke(['fmt', manifest], auto), '')
        assert.equal(readFileSync(join(app, manifest), 'utf8'), library.replace('(target', '  (target'))
        if (canBatchFormat()) {
          assert.equal(invoke(['fmt', script, form], auto), '')
          assert.equal(readFileSync(join(app, script), 'utf8'), header + '(export/fn f [] i32/T\n  1)\n')
          assert.equal(readFileSync(join(app, form), 'utf8'), '(task\n  start)')
        }
      }
    } finally {
      rmSync(folder, {recursive: true, force: true})
    }
  }
  {
    // Check only closed examples and keep the order of failures in a mixed batch.
    const guide = 'notes 🙂.mD'
    const path = join(app, guide)
    const prose = '\ufeff]\r\n~~~dx demo\r\n(f\r\nx)\r\n~~~\n~~~lisp\n(g\ny)\n~~~\n~~~js\n(h\nz)\n~~~\n~~~dx\n(i\nz)'
    const formatted = prose.replace('f\r\nx', 'f\r\n  x').replace('g\ny', 'g\n  y')
    write(guide, prose)
    write('clean.md', formatted)
    write('bad.MD', Buffer.from([0xff]))
    write('repair.md', input)
    assert.equal(invoke(['fmt', '--check', guide], invalid), guide + '\n')
    assert.equal(invoke(['fmt', '--check', 'clean.md', 'formatted.dx'], auto), '')
    assert.equal(invoke(['fmt', '--check', guide, name, 'bad.MD', './' + guide, 'clean.md'], invalid),
      guide + '\n' + name + '\nbad.MD: The encoded data was not valid for encoding utf-8\n./' + guide + '\n')
    assert.equal(readFileSync(path, 'utf8'), prose)
    assert.equal(invoke(['fix', 'repair.md'], auto), fixed)
    if (process.platform === 'linux' && existsSync('/proc/self/fd')) {
      const {ino} = lstatSync(path)
      assert.equal(invoke(['fmt', guide], auto), '')
      assert.equal(readFileSync(path, 'utf8'), formatted)
      assert.equal(lstatSync(path).ino, ino)
      assert.equal(invoke(['fmt', '--check', guide], auto), '')
      assert.equal(invoke(['fmt', 'bad.MD'], invalid), 'bad.MD: The encoded data was not valid for encoding utf-8\n')
      assert.deepEqual(readFileSync(join(app, 'bad.MD')), Buffer.from([0xff]))
      if (canBatchFormat()) {
        const file = join(app, 'batch.dx')
        const backup = join(app, 'batch.dx~')
        const keep = join(app, 'clean.md')
        const original = '\ufeff(export/fn f [] text/T\r\n       "🙂")\r\n\n'
        write('batch.dx', original)
        write('broken.dx', ']')
        writeFileSync(path, prose)
        chmodSync(file, 0o751)
        linkSync(file, backup)
        utimesSync(keep, 1, 1)
        const files = [guide, 'clean.md', 'batch.dx']
        assert.equal(invoke(['fmt', ...files, 'bad.MD', 'broken.dx'], invalid),
          "bad.MD: The encoded data was not valid for encoding utf-8\nbroken.dx:1:1: unexpected ']'\n")
        assert.equal(readFileSync(path, 'utf8'), prose)
        assert.equal(readFileSync(file, 'utf8'), original)
        assert.equal(invoke(['fmt', ...files], auto), '')
        assert.equal(readFileSync(path, 'utf8'), formatted)
        assert.equal(readFileSync(backup, 'utf8'), original.replace('       ', '  '))
        assert.equal(lstatSync(file).ino, lstatSync(backup).ino)
        assert.equal(lstatSync(file).mode & 0o777, 0o751)
        utimesSync(file, 1, 1)
        assert.equal(invoke(['fmt', ...files], auto), '')
        assert.equal(lstatSync(file).mtimeMs, 1000)
        assert.equal(lstatSync(keep).mtimeMs, 1000)
        for (const name of ['batch.dx', 'batch.dx~', 'broken.dx']) rmSync(join(app, name))
      }
    }
    for (const file of [guide, 'clean.md', 'bad.MD', 'repair.md']) rmSync(join(app, file))
  }
  {
    // Adjacent inputs must never complete each other's UTF-8 sequences.
    write('first.dx', Buffer.from([0xf0, 0x9f]))
    write('last.dx', Buffer.from([0x99, 0x82]))
    write('-bom.dx', fixed)
    const error = ': The encoded data was not valid for encoding utf-8\n'
    write('empty.dx', '')
    if (process.platform === 'darwin') {
      // Check that one formatter handles repeated paths and empty files in order.
      const engine = join(bin, 'wasmtime')
      env.REAL_ENGINE = realpathSync(engine)
      rmSync(engine)
      try {
        writeFileSync(engine, '#!/bin/bash\necho run >> formatter.log\nexec "$REAL_ENGINE" "$@"\n',
          {flag: 'wx', mode: 0o755})
        assert.equal(invoke(['fmt', '--check', name, 'empty.dx', '-bom.dx', './' + name], invalid),
          name + '\n./' + name + '\n')
        assert.equal(readFileSync(join(app, 'formatter.log'), 'utf8'), 'run\n')
      } finally {
        rmSync(join(app, 'formatter.log'), {force: true})
        rmSync(engine, {force: true})
        symlinkSync(env.REAL_ENGINE, engine)
        delete env.REAL_ENGINE
      }
    }
    if (process.platform === 'linux') {
      // Reach both read-only limits with repeated empty files and an input larger than 64 KiB.
      const suffix = '\n(export/fn wide [] i32/T 2)\n'
      const padding = 524288 - Buffer.byteLength(unformatted + unformatted + suffix) - 1
      write('wide.dx', ';' + 'x'.repeat(padding) + suffix)
      const paths = [name, ...Array(61).fill('empty.dx'), 'wide.dx', './' + name]
      assert.equal(invoke(['search', '-l', 'i32/T', ...paths], auto), name + '\nwide.dx\n./' + name + '\n')
      assert.equal(invoke(['select', '--forms', '(nth (form export/fn) 1)', ...paths], auto), 'f\nwide\nf\n')
      assert.equal(invoke(['fmt', '--check', ...paths], invalid), name + '\n./' + name + '\n')
      // Cross both group boundaries and include an oversized source between repeated paths.
      const more = [...paths, 'first.dx', 'last.dx', name, 'wide.dx', 'broken.dx', './' + name]
      write('broken.dx', ']')
      assert.equal(invoke(['fmt', '--check', ...more], invalid),
        name + '\n./' + name + '\nfirst.dx' + error + 'last.dx' + error + name +
        "\nbroken.dx:1:1: unexpected ']'\n./" + name + '\n')
      writeFileSync(join(app, 'wide.dx'), ';' + 'x'.repeat(524288) + '\n' + unformatted)
      assert.equal(invoke(['fmt', '--check', ...Array(65).fill('empty.dx'), 'wide.dx', 'formatted.dx'], invalid),
        'wide.dx\n')
      rmSync(join(app, 'broken.dx'))
      rmSync(join(app, 'wide.dx'))
    }
    const files = [name, 'first.dx', 'last.dx', '-bom.dx', 'empty.dx', './' + name, 'empty.dx', 'first.dx', '-bom.dx']
    assert.equal(invoke(['fmt', '--check', ...files], invalid),
      name + '\nfirst.dx' + error + 'last.dx' + error + './' + name + '\nfirst.dx' + error)
    // An embedded NUL forces a retry and must leave later forms visible.
    write('nul.dx', '; comment\0continues\n' + unformatted)
    assert.equal(invoke(['fmt', '--check', name, 'empty.dx', 'nul.dx', name], invalid),
      name + '\nnul.dx\n' + name + '\n')
    // A long retry still works with only the bundled dX formatter and Wasmtime.
    const retry = [name, 'empty.dx', 'nul.dx', ...Array(5).fill('formatted.dx'), name]
    assert.equal(invoke(['fmt', '--check', ...retry], invalid), name + '\nnul.dx\n' + name + '\n')
    if (process.platform === 'linux') {
      const split = [name, ...Array(63).fill('empty.dx'), 'nul.dx', 'last.dx', ...Array(64).fill('empty.dx')]
      assert.equal(invoke(['fmt', '--check', ...split], invalid), name + '\nnul.dx\nlast.dx' + error)
    }
    for (const file of ['first.dx', 'last.dx', '-bom.dx', 'empty.dx', 'nul.dx']) rmSync(join(app, file))
  }
  assert.equal(readFileSync(join(app, name), 'utf8'), unformatted)
  writeFileSync(join(app, name), fixed)
  assert.equal(invoke(['fmt', '--check', name], auto), '')
  assert.equal(invoke(['fmt', '--check', name, 'formatted.dx'], auto), '')
  if (process.platform === 'linux' && existsSync('/proc/self/fd')) {
    const path = join(app, name)
    checkPatchWrite(name)
    checkTypedPatch()
    checkRepairWrite(name, input, fixed)
    // Shorten the original inode, including the last bytes after an embedded NUL.
    const source = '\ufeff(export/fn f [] text/T\r\n        "🙂\0")\r\n'
    writeFileSync(path, source)
    const {ino} = lstatSync(path)
    assert.equal(invoke(['fmt', name], auto), '')
    assert.equal(readFileSync(path, 'utf8'), source.replace('        ', '  '))
    assert.equal(lstatSync(path).ino, ino)
    utimesSync(path, 1, 1)
    assert.equal(invoke(['fmt', name], auto), '')
    assert.equal(lstatSync(path).mtimeMs, 1000)
    assert.equal(invoke(['fmt', 'invalid.dx'], invalid), 'invalid.dx: The encoded data was not valid for encoding utf-8\n')
  }
  rmSync(join(app, 'formatted.dx'))
  rmSync(join(app, 'invalid.dx'))
  writeFileSync(join(app, name), '#!dx\r\n(🙂]')
  assert.match(invoke(['fmt', '--check', name], invalid), /^source 🙂\.dx:2:3: expected/)
  assert.match(invoke(['fix', name], invalid), /^source 🙂\.dx:2:3: expected/)
  assert.equal(invoke(['fix', '--edits', name], invalid), invoke(['fix', name], invalid))
  assert.match(invoke(['fix', '--edits', '-'], {...invalid, input: Buffer.from([0xc0])}), /not valid for encoding utf-8/)
  for (const mode of ['fix', 'fmt']) {
    assert.match(invoke([mode, '-'], {...invalid, input: Buffer.from([0xc0, 0xaf])}), /not valid for encoding utf-8/)
    assert.match(invoke([mode, '-'], {...invalid, input: '(f [x)'}), /^<stdin>:1:6: expected/)
  }
  writeFileSync(join(app, name), '; 🙂\r\n(🙂  hi)\n')
  assert.equal(invoke(['select', '(atom hi)', name], auto), name + ':2:5: hi\n')
  assert.equal(invoke(['select', '--spans', '(atom hi)', name], auto), '(span "source 🙂.dx" 11 13)\n')
  assert.equal(invoke(['select', '--forms', '(atom hi)', '-'], {...auto, input: '(hi)'}), 'hi\n')
  assert.equal(invoke(['select', '--forms', '(exact ((get walk read) file))', '-'],
    {...auto, input: '((get walk read) other) ((get walk read) ; skip\n file)'}), '((get walk read) ; skip\n file)\n')
  assert.equal(invoke(['select', '--json', '(atom hi)', name], auto),
    JSON.stringify({path: name, line: 2, column: 5, start: 11, end: 13, text: 'hi'}) + '\n')
  const details = invoke(['select', '--json', '(form)', '-'], {...auto, input: '🙂 (fn (id T) []) (d) ("a\\tb")\r\n'})
  assert.equal(details, [
    {path: '-', line: 1, column: 3, start: 3, end: 17, text: '(fn (id T) [])', head: 'fn', name: 'id'},
    {path: '-', line: 1, column: 7, start: 7, end: 13, text: '(id T)', head: 'id', name: 'T'},
    {path: '-', line: 1, column: 14, start: 14, end: 16, text: '[]'},
    {path: '-', line: 1, column: 18, start: 18, end: 21, text: '(d)', head: 'd'},
    {path: '-', line: 1, column: 22, start: 22, end: 30, text: '("a\\tb")'},
  ].map(hit => JSON.stringify(hit) + '\n').join(''))
  assert.equal(invoke(['select', '(atom absent)', name], invalid), '')
  const error = {...auto, status: 2}
  assert.match(invoke(['select', '(atom absent)', '-'], {...error, input: '(x'}), /^-:1:1: unclosed/)
  // Missing literals still require a valid stream and a check of any positive edit count.
  assert.equal(invoke(['select', '(form export/fn missing)', '-'], {...error, input: '; 🙂\r\n(new T {:true})'}),
    "-:2:9: expected a name after ':'\n")
  assert.equal(invoke(['select', '(remove (atom absent) :expect 1)', '-'], {...error, input: '(f x)'}),
    '-: edit 1 expected 1 match, found 0\n')
  assert.equal(invoke(['select', '--forms', '(form test "a")', '-'], {...auto, input: '(test "\\u0061" true)'}),
    '(test "\\u0061" true)\n')
  assert.match(invoke(['select', '(atom x)', '-'], {...error, input: Buffer.from([0xff])}), /not valid for encoding utf-8/)
  const edit = '(patch (remove (atom b)) (replace (atom x) y))'
  const stream = {...auto, input: '(x b  x)'}
  assert.equal(invoke(['select', edit, '-'], stream), '-:1:2: x => y\n-:1:4: b => <removed>\n-:1:7: x => y\n')
  assert.equal(invoke(['select', '--source', edit, '-'], stream), '(y   y)')
  assert.equal(invoke(['select', '--source', '(rewrite (form old) (new x (:use 1 .. -1)))', '-'],
    {...auto, input: '(old a) (old b ; preserve\r\n c)'}), '(new x a) (new x b ; preserve\r\n c)')
  assert.equal(invoke(['select', '--source', '(splice (form old) [(:use 1 .. -1)])', '-'],
    {...auto, input: '[(old a) (old b ; preserve\r\n c)]'}), '[a b ; preserve\r\n c]')
  assert.match(invoke(['select', '(splice (form old) [x y])', '-'], {...error, input: '(old)z'}),
    /merge with adjacent syntax/)
  const rewrite = '(rewrite (form old) (! (new (:use 1))) :expect 2)'
  assert.equal(invoke(['select', '--source', rewrite, '-'], {...auto, input: '(old x) (old (f   y))'}),
    '(! (new x)) (! (new (f   y)))')
  assert.match(invoke(['select', rewrite, '-'], {...error, input: '(old ok) (old)'}), /missing child in rewrite/)
  assert.equal(invoke(['select', '--json', '(remove (atom b))', '-'], stream),
    JSON.stringify({path: '-', line: 1, column: 4, start: 3, end: 4, text: 'b', replacement: ''}) + '\n')
  assert.equal(invoke(['select', '--source', '(patch (remove (atom b)) (replace (form) y))', '-'],
    {...stream, status: 2}), 'Overlapping matches in -\n')
  assert.equal(invoke(['select', '--source', '(remove (atom q))', '-'], {...stream, status: 1}), '')
  const ignored = {...auto, input: Buffer.from([0xff])}
  assert.equal(invoke(['select', '--json', '(file "-")', '-'], ignored), '{"path":"-"}\n')
  assert.equal(invoke(['select', '(inside (file "other") (atom x))', '-'], {...ignored, status: 1}), '')
  assert.equal(invoke(['select', '--forms', '(inside (file "source 🙂.dx") (atom hi))', './' + name], auto), 'hi\n')
  // Check multiple batches and an early pipe closure before Node is available.
  const row = '(f "🙂 (file demo)" 42)\n'
  const rows = row.repeat(4096)
  writeFileSync(join(app, name), rows)
  const list = ['select', '--forms', '(form f)', name]
  assert.equal(invoke(list, auto), rows)
  assert.equal(invoke(['select', '--forms', '(text "🙂 (file demo)")', '-'], {...auto, input: row}),
    '"🙂 (file demo)"\n')
  for (const [args, expected] of [[list, 0], [['search', '42', name], 0], [['search', '42', '.'], 0],
    [['select', '--source', '(replace (atom 42) 43)', name], 1]]) {
    const child = spawn(dx, args, {cwd: app, env: {...env, DX_COMPILER: ''}})
    child.stdout.destroy()
    let errors = ''
    child.stderr.on('data', data => { errors += data })
    const [status] = await once(child, 'close')
    assert.equal(status, expected, errors)
    assert.equal(errors, '')
  }
  rmSync(join(app, name))
}

// JSON views report positions in the generated document and never accept edits.
function checkDataViews() {
  const auto = {selected: ''}
  const error = {...auto, status: 2}
  writeFileSync(join(app, 'prices.json'), '{"p":1.00,"p":9007199254740993}', {flag: 'wx'})
  assert.equal(invoke(['select', '--forms', '(form number)', 'prices.json'], auto),
    '(number "1.00")\n(number "9007199254740993")\n')
  writeFileSync(join(app, 'prices.json'), '["🙂",]')
  assert.equal(invoke(['select', '(form)', 'prices.json'], {...auto, status: 2}),
    'prices.json: invalid JSON at UTF-16 offset 6\n')
  assert.equal(invoke(['select', '(remove (form))', 'prices.json'], error), 'JSON views are read-only\n')
  rmSync(join(app, 'prices.json'))
  const name = 'data/value.json'
  const scope = '(inside (file "value.json") (form number))'
  mkdirSync(join(app, 'data'))
  try {
    write(name, '{"x":9007199254740993}')
    write('data/other.json', Buffer.from([0xff]))
    write('data/code.dx', '(number "local")')
    assert.equal(invoke(['select', scope, 'data'], auto), name + ':1:20: (number "9007199254740993")\n')
    assert.equal(invoke(['select', '--spans', scope, 'data'], auto), '(span "data/value.json#sexp" 19 46)\n')
    assert.equal(JSON.parse(invoke(['select', '--json', scope, 'data'], auto)).path, name + '#sexp')
    assert.equal(invoke(['select', '--forms', '(form number)', 'data'], auto), '(number "local")\n')
    assert.equal(invoke(['select', '--forms', '(form number)', name, 'data/code.dx'], auto),
      '(number "9007199254740993")\n(number "local")\n')
    assert.equal(invoke(['select', '(replace ' + scope + ' x)', 'data'], error), 'JSON views are read-only\n')
    assert.equal(invoke(['select', '(replace (inside (file "absent.json") (atom x)) y)', 'data'],
      {...auto, status: 1}), '')
    assert.equal(readFileSync(join(app, name), 'utf8'), '{"x":9007199254740993}')
    const guide = 'data/guide.md'
    const code = '(inside (form heading "Read this 🍋") (form fence "dx"))'
    const chapter = '(inside (file "guide.md") ' + code + ')'
    const example = "(fence \"dx\" \"3\" \"(trap)\\n\")\n"
    write(guide, "# Read `this` 🍋\r\n### Nested\n~~~dx\n(trap)\n~~~\n# Other\n~~~dx\n(ok)\n~~~")
    write('data/skipped.md', Buffer.from([0xff]))
    assert.equal(invoke(['select', '--forms', code, guide], auto), example)
    assert.equal(invoke(['select', '--forms', chapter, 'data'], auto), example)
    assert.equal(invoke(['select', '--forms', '(form heading)', 'data'], {...auto, status: 1}), '')
    assert.equal(invoke(['select', '--forms', '(form trap)', guide], {...auto, status: 1}), '')
    assert.equal(invoke(['select', '--spans', code, guide], auto), '(span "data/guide.md#sexp" 68 95)\n')
    assert.equal(JSON.parse(invoke(['select', '--json', code, guide], auto)).path, guide + '#sexp')
    assert.equal(invoke(['select', '--forms', code, guide, 'data/code.dx', name, guide], auto), example.repeat(2))
    assert.equal(invoke(['select', '(remove ' + chapter + ')', 'data'], error), 'Markdown views are read-only\n')
    assert.equal(invoke(['select', '(remove ' + code + ')', guide], error), 'Markdown views are read-only\n')
    const csv = 'data/labels.csv'
    const rows = 'code,label\r\n0012,🍋\n\n"red\napple",'
    const target = '(inside (file "labels.csv") (form row "0012"))'
    write(csv, rows)
    write('data/skip.csv', Buffer.from([0xff]))
    assert.equal(invoke(['select', '--forms', target, 'data'], auto), '(row "0012" "🍋")\n')
    assert.equal(invoke(['select', '--forms', '(form row)', 'data'], {...auto, status: 1}), '')
    assert.equal(invoke(['select', '--forms', '(form row)', csv], auto),
      '(row "code" "label")\n(row "0012" "🍋")\n(row)\n(row "red\\napple" "")\n')
    assert.equal(invoke(['select', '--forms', '(any (form number) (form row "0012"))', name, csv], auto),
      '(number "9007199254740993")\n(row "0012" "🍋")\n')
    assert.equal(invoke(['select', '(remove ' + target + ')', 'data'], error), 'CSV views are read-only\n')
    assert.equal(invoke(['select', '(remove (form))', csv], error), 'CSV views are read-only\n')
    assert.equal(readFileSync(join(app, csv), 'utf8'), rows)
    assert.equal(invoke(['select', '(where (rows csv) code "absent")', csv], error),
      'Expected 2 CSV fields in record 3, got 0\n')
    const column = '(column (where (rows csv) code "0012") label)'
    writeFileSync(join(app, csv), 'code,label\n0012,🍋\n0021,apple')
    assert.equal(invoke(['select', '--forms', column, csv], auto), '"🍋"\n')
    assert.equal(invoke(['select', '--forms', '(inside (file "labels.csv") ' + column + ')', 'data'], auto), '"🍋"\n')
    writeFileSync(join(app, csv), '🍋,"a"!')
    assert.equal(invoke(['select', '(atom missing)', csv], error), csv + ': invalid CSV at UTF-16 offset 6\n')
    assert.equal(invoke(['select', '(inside (file "other.json") (form))', 'data'], error),
      'The encoded data was not valid for encoding utf-8\n')
  } finally {
    rmSync(join(app, 'data'), {recursive: true, force: true})
  }
}

// Directory listings must work without Node and publish earlier files before a later error.
function checkDirectoryListings() {
  const auto = {selected: ''}
  const tree = join(app, 'tree')
  const scope = './tree//.'
  const first = 'tree/a.dx'
  const second = 'tree/b/🙂.sexp'
  const third = 'tree/b/\ue000.dx'
  mkdirSync(tree)
  try {
    for (const name of ['b', '.hidden', 'node_modules', '_build']) mkdirSync(join(tree, name))
    write(first, '\ufeff(f a)\r\n')
    write(second, '(f b)')
    write(third, '(f c)')
    write('tree/lib.dx', '(f lib)')
    write('tree/other.dx.txt', '(')
    write('tree/data.json', Buffer.from([0xff]))
    for (const name of ['.hidden', 'node_modules', '_build']) write('tree/' + name + '/skip.dx', '(')
    symlinkSync('a.dx', join(tree, 'link.dx'))
    symlinkSync('b', join(tree, 'link'))
    const forms = ['select', '--forms', '(form f)', scope]
    const expected = '(f a)\n(f b)\n(f c)\n(f lib)\n'
    assert.equal(invoke(forms, auto), expected)
    // Each directory has its own grant and a repeated root repeats its matches.
    assert.equal(invoke([...forms, 'tree/b', scope], auto), expected + '(f b)\n(f c)\n' + expected)
    assert.equal(invoke(['select', '--spans', '(atom a)', 'tree/b', scope, 'tree/b'], auto),
      '(span "tree/a.dx" 4 5)\n')
    assert.equal(invoke(['select', '--spans', '(atom a)', '../app/tree'], auto),
      '(span "../app/tree/a.dx" 4 5)\n')
    assert.equal(invoke(['select', '(atom absent)', scope, 'tree/b'], {...auto, status: 1}), '')
    // File lists use the caller's order, spelling and repeated inputs.
    assert.equal(invoke(['select', '--forms', '(form f)', second, first, second, third, first], auto),
      '(f b)\n(f a)\n(f b)\n(f c)\n(f a)\n')
    assert.equal(invoke(['select', '--spans', '(atom a)', './' + first, third], auto), '(span "./tree/a.dx" 4 5)\n')
    assert.equal(invoke(['select', '(atom absent)', second, third], {...auto, status: 1}), '')
    // Explicit files retain their spelling on either side of a directory grant.
    const mixed = ['tree/b', './' + first, scope, third, 'tree/b']
    const nested = '(f b)\n(f c)\n'
    assert.equal(invoke(['select', '--forms', '(form f)', ...mixed], auto),
      nested + '(f a)\n' + expected + '(f c)\n' + nested)
    assert.equal(invoke(['select', '--spans', '(atom a)', ...mixed], auto),
      '(span "./tree/a.dx" 4 5)\n(span "tree/a.dx" 4 5)\n')
    assert.equal(invoke(['select', '(atom absent)', ...mixed], {...auto, status: 1}), '')
    const names = [first, second, third, 'tree/data.json', 'tree/lib.dx', 'tree/other.dx.txt']
    // The session keeps one directory open and accepts filenames only within its grant.
    const session = (...paths) => ['select', '--stdio', scope, '--', ...paths]
    const request = '(form f)\r\n(inside (file "data.json") (form))\r(file)\n(atom missing)'
    const batch = invoke(session('.'), {...auto, input: request}).trimEnd().split('\n').map(JSON.parse)
    assert.deepEqual(batch, [
      {ok: true, matches: invoke(['select', '--json', '(form f)', scope], auto).trimEnd().split('\n').map(JSON.parse)},
      {ok: false, diagnostic: 'The encoded data was not valid for encoding utf-8'},
      {ok: true, matches: names.map(path => ({path}))},
      {ok: true, matches: []},
    ])
    const list = {...auto, input: '(file)'}
    assert.deepEqual(JSON.parse(invoke(session('./a.dx', 'b', './a.dx'), list)),
      {ok: true, matches: ['tree/./a.dx', second, third, 'tree/./a.dx'].map(path => ({path}))})
    for (const file of ['link.dx', '../answer.dx', 'absent.dx', 'a.dx/child', 'a.dx/', 'a.dx/.', 'a.dx/..']) {
      const result = invoke(session('a.dx', file), {...auto, input: '(atom a)\n(file)'})
      const error = {ok: false, diagnostic: 'Cannot read tree/' + file}
      assert.deepEqual(result.trimEnd().split('\n').map(JSON.parse), [error, error])
    }
    for (const invalid of [[], ['-'], [''], ['/a.dx']]) {
      assert.match(invoke(session(...invalid), {...auto, status: 2}), /Expected relative paths/)
    }
    assert.equal(invoke(['select', '--json', '(file)', scope], auto),
      names.map(path => JSON.stringify({path}) + '\n').join(''))
    if (process.platform === 'linux') {
      // A long mixed batch still needs only the explicitly listed directories.
      const repeated = [first, 'tree/b', second, third]
      assert.equal(invoke(['select', '--forms', '(form f)', ...Array(4).fill(repeated).flat()], auto),
        ('(f a)\n' + nested + nested).repeat(4))
      // Only selected files need to decode, including repeated names around malformed inputs.
      const files = [...names, first]
      assert.equal(invoke(['select', '--forms', '(inside (file "a.dx") (form f))', ...files], auto),
        '(f a)\n(f a)\n')
      assert.equal(invoke(['select', '--json', '(file)', ...files], auto),
        files.map(path => JSON.stringify({path}) + '\n').join(''))
      assert.equal(invoke(['select', '--spans', '(atom a)', first, ...Array(15).fill(third)], auto),
        '(span "tree/a.dx" 4 5)\n')
    }
    assert.equal(invoke(['select', '--spans', '(inside (file "a.dx") (form f))', scope], auto),
      '(span "tree/a.dx" 1 6)\n')
    assert.equal(invoke(['select', '(atom absent)', scope], {...auto, status: 1}), '')
    // Different clauses match in different files and a later miss keeps both previews.
    const patch = ['select', '(patch (remove (atom b)) (replace (atom a) fresh))', scope]
    const changes = first + ':1:5: a => fresh\n' + second + ':1:4: b => <removed>\n'
    assert.equal(invoke(patch, auto), changes)
    assert.equal(invoke([...patch, 'tree/b'], auto), changes + second + ':1:4: b => <removed>\n')
    assert.equal(invoke(['select', '--json', '(remove (atom b))', scope], auto),
      JSON.stringify({path: second, line: 1, column: 4, start: 3, end: 4, text: 'b', replacement: ''}) + '\n')
    assert.equal(invoke(['select', '(remove (atom absent))', scope], {...auto, status: 1}), '')
    // The directory reader cannot skip an expected match when the required token is missing.
    assert.equal(invoke(['select', '(remove (atom absent) :expect 1)', scope], {...auto, status: 2}),
      first + ': edit 1 expected 1 match, found 0\n')
    assert.equal(invoke(['select', '(replace (inside (file "a.dx") (atom a)) fresh :expect 1)', scope], auto),
      first + ':1:5: a => fresh\n')
    assert.equal(invoke(['select', '(patch (remove (atom a)) (replace (form f) y))', scope],
      {...auto, status: 2}), 'Overlapping matches in tree/a.dx\n')
    assert.equal(readFileSync(join(app, first), 'utf8'), '\ufeff(f a)\r\n')
    assert.equal(readFileSync(join(app, second), 'utf8'), '(f b)')
    write('tree/z.dx', '(broken')
    const partial = spawnSync(dx, forms, {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    assert.equal(partial.status, 2, partial.stderr)
    assert.equal(partial.stdout, expected)
    assert.match(partial.stderr, /^tree\/z\.dx:1:1: unclosed delimiter/)
    const files = spawnSync(dx, ['select', '--forms', '(form f)', second, 'tree/z.dx', third, first, second],
      {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    assert.equal(files.status, 2)
    assert.equal(files.stdout, '(f b)\n')
    assert.equal(files.stderr, partial.stderr)
    const edits = spawnSync(dx, patch, {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    assert.equal(edits.status, 2)
    assert.equal(edits.stdout, changes)
    assert.equal(edits.stderr, partial.stderr)
    assert.equal(invoke(['select', '(replace (inside (file "lib.dx") (form f)) ok)', scope], auto),
      'tree/lib.dx:1:1: (f lib) => ok\n')
    assert.equal(invoke(['select', '(inside (file "lib.dx") (form f))', scope], auto), 'tree/lib.dx:1:1: (f lib)\n')
  } finally {
    rmSync(tree, {recursive: true, force: true})
  }
}

// The implicit skill files come after the ordinary tree and an explicit dot skips them.
function checkDirectorySearch() {
  const auto = {selected: ''}
  const skill = '.claude/skills/note'
  const names = ['lookup/a/🙂', 'lookup/a/\ue000', 'lookup/a.txt']
  mkdirSync(join(app, 'lookup'))
  mkdirSync(join(app, '.claude'))
  try {
    for (const name of ['lookup/a', 'lookup/_build', 'lookup/node_modules', '.claude/skills']) mkdirSync(join(app, name))
    for (const name of [...names, skill, 'lookup/.hidden', 'lookup/node_modules/a', 'lookup/_build/a']) {
      write(name, 'other\r\nStraße')
    }
    symlinkSync('a.txt', join(app, 'lookup/link'))
    write('lookup/binary', 'Straße\n\0')
    const query = ['search', '-i', '-l', 'STRASSE']
    const visible = names.join('\n') + '\n'
    assert.equal(invoke(query, auto), visible + skill + '\n')
    const paths = ['lookup/binary', names[1], './' + names[0], names[1], names[2]]
    assert.equal(invoke([...query, ...paths], auto), paths.slice(1).join('\n') + '\n')
    assert.equal(invoke(['search', 'Straße', skill, 'lookup/binary'], auto), skill + ':2:Straße\n')
    assert.equal(invoke(['search', 'absent', ...names], {...auto, status: 1}), '')
    assert.equal(invoke([...query, '.'], auto), visible)
    assert.equal(invoke([...query, './../app/lookup', '../app/lookup/a.txt'], auto),
      [...names, names[2]].map(name => '../app/' + name + '\n').join(''))
    const roots = ['lookup/a', '.claude/skills', 'lookup', 'lookup/a']
    const nested = names.slice(0, 2).join('\n') + '\n'
    assert.equal(invoke([...query, ...roots], auto), nested + skill + '\n' + visible + nested)
    assert.equal(invoke(['search', 'absent', ...roots], {...auto, status: 1}), '')
    // An explicit file keeps its label and bypasses the directory filters.
    const mixed = ['./lookup/.hidden', './lookup//a', 'lookup/binary', 'lookup/a', 'lookup/binary']
    assert.equal(invoke([...query, ...mixed], auto), mixed[0] + '\n' + nested + nested)
    assert.equal(invoke(['search', 'absent', ...mixed], {...auto, status: 1}), '')
    assert.equal(invoke(['search', 'Straße', 'lookup/a', 'lookup/binary'], auto),
      names.slice(0, 2).map(name => name + ':2:Straße\n').join(''))
    assert.equal(invoke(['search', '-i', 'STRASSE', './lookup//.'], auto),
      names.map(name => name + ':2:Straße\n').join(''))
    assert.equal(invoke(['search', 'absent'], {...auto, status: 1}), '')
    if (process.platform === 'linux') {
      const ordered = [skill, 'lookup', names[0], 'lookup/a']
      assert.equal(invoke([...query, ...Array(4).fill(ordered).flat()], auto),
        (skill + '\n' + visible + names[0] + '\n' + nested).repeat(4))
      // Search each file independently even when a UTF-8 sequence straddles a batch boundary.
      write('lookup/start', Buffer.from([0xf0, 0x90]))
      write('lookup/end', Buffer.from([0x90, 0x80]))
      const parts = ['lookup/start', 'lookup/end', ...names, skill, names[0]]
      assert.equal(invoke(['search', '𐐀', ...parts], {...auto, status: 1}), '')
      assert.equal(invoke(['search', '�', ...parts], {...auto, status: 1}), '')
      assert.equal(invoke(['search', '-i', '�', ...parts], auto), 'lookup/start:1:�\nlookup/end:1:��\n')
      assert.equal(invoke([...query, ...parts], auto), parts.slice(2).join('\n') + '\n')
      assert.equal(invoke(['search', 'Straße', ...Array(16).fill(skill)], auto), (skill + ':2:Straße\n').repeat(16))
    }
  } finally {
    for (const name of ['lookup', '.claude']) rmSync(join(app, name), {recursive: true, force: true})
  }
}

// Publish the complete listing only after applying a patch to the original file.
function checkPatchWrite(name) {
  const path = join(app, name)
  const apply = (query, status = 0, file = name) =>
    invoke(['select', '--write', query, file], {selected: '', status})
  writeFileSync(path, '(f x y)\r\n')
  chmodSync(path, 0o751)
  const {ino} = lstatSync(path)
  assert.equal(apply('(patch (remove (atom y)) (replace (atom x) longer))'),
    name + ':1:4: x => longer\n' + name + ':1:6: y => <removed>\n')
  assert.notEqual(lstatSync(path).ino, ino)
  assert.equal(lstatSync(path).mode & 0o777, 0o751)
  assert.equal(readFileSync(path, 'utf8'), '(f longer )\r\n')
  utimesSync(path, 1, 1)
  assert.equal(apply('(replace (atom longer) longer)'), name + ':1:4: longer => longer\n')
  assert.equal(apply('(remove (atom absent))', 1), '')
  assert.match(apply('(remove (atom absent) :expect 1)', 2), /expected 1 match, found 0/)
  assert.equal(apply('(form f)', 2, 'invalid.dx'), '--write requires a patch\n')
  assert.equal(apply('(remove (atom x))', 2, 'invalid.dx'), 'The encoded data was not valid for encoding utf-8\n')
  assert.equal(lstatSync(path).mtimeMs, 1000)
  const link = join(app, 'alias.dx')
  linkSync(path, link)
  assert.equal(apply('(remove (atom longer))', 2), 'Refusing to replace a link or special file\n')
  assert.equal(readFileSync(link, 'utf8'), '(f longer )\r\n')
  rmSync(link)

  const replace = '(replace (form f) (g "🙂"))'
  const details = flags => invoke(['select', '--json', ...flags, replace, name], {selected: ''})
  const preview = details([])
  assert.equal(details(['--write']), preview)
  assert.equal(readFileSync(path, 'utf8'), '(g "🙂")\r\n')
}

// Check the complete revision against current imports before publishing any rows.
function checkTypedPatch() {
  const name = 'checked.dx'
  const path = join(app, name)
  const dep = join(app, 'checked-dep.dx')
  const input = '(import checked-dep)\r\n(fn answer [] i32/T (checked-dep/n))\r\n'
  const edited = input.replace('answer', 'changed')
  const query = '(replace (atom answer) changed)'
  const apply = (flags, patch = query, status = 0) =>
    invoke(['select', '--check', ...flags, patch, name], {selected: '', status})
  const rows = name + ':2:5: answer => changed\n'
  write(name, input)
  write('checked-dep.dx', '(export/fn n [] i32/T 1)')
  const inode = lstatSync(path).ino
  const usage = /^Usage: dx select /
  for (const [args, expected] of [
    [[], usage],
    [['--stdio', '-'], usage],
    [['--check', query], usage],
    [['--forms', '--json', '(', '-'], /^--forms requires/],
    [['--check', '--source', '(atom x)', '-'], /^--check requires/],
    [['--workspace', 'a', '--workspace', 'b', '--check', '(', '-'], usage],
    [['--write', query, '-'], /^Cannot write a directory/],
    [['--write', query, '.'], /^Cannot write a directory/],
    [['--source', query, '.'], /^Expected one regular file/],
    [['--write', query, 'missing.dx'], /^Cannot open select path: missing.dx/],
    [['--check', '--write', query, name, name], usage],
    [['--write', '--source', query, name], usage],
  ]) {
    const reader = openSync(path, 'r')
    try {
      const result = spawnSync(dx, ['select', ...args], {
        cwd: app, env: {...env, DX_COMPILER: ''}, stdio: [reader, 'pipe', 'pipe'], encoding: 'utf8',
      })
      assert.equal(result.status, 2, args.join(' ') + result.stderr)
      assert.equal(result.stdout, '')
      assert.match(result.stderr, expected)
      assert.equal(readFileSync(reader, 'utf8'), input)
    } finally {
      closeSync(reader)
    }
  }
  assert.equal(lstatSync(path).ino, inode)
  const reject = (...args) => invoke(['select', '--check', '--write', ...args], {selected: '', status: 2})
  assert.match(reject('--workspace', 'absent-root', query, name), /Cannot prepare selector workspace/)
  assert.match(invoke(['select', '--check', '--workspace', 'absent-root', query, '-'],
    {input, status: 2}), /Cannot prepare selector workspace/)
  assert.match(reject('--workspace', bin, query, name), /inside the granted workspace/)
  for (const [file, message] of [
    ['checked.json', /JSON views are read-only/],
    ['checked.md', /Markdown views are read-only/],
    ['checked.sexp', /expected a relative path/],
  ]) {
    write(file, input)
    assert.match(reject(query, file), message)
    assert.equal(readFileSync(join(app, file), 'utf8'), input)
    rmSync(join(app, file))
  }
  // A temporary name derived from the whole basename would exceed the directory entry limit.
  const long = 'x'.repeat(248) + '.dx'
  write(long, input)
  assert.equal(invoke(['select', '--check', '--write', query, long], {selected: ''}), long + ':2:5: answer => changed\n')
  assert.equal(readFileSync(join(app, long), 'utf8'), edited)
  rmSync(join(app, long))
  const link = join(app, 'checked-link.dx')
  symlinkSync(path, link)
  assert.match(reject(query, link), /Cannot write a directory, link or stream/)
  rmSync(link)
  linkSync(path, link)
  assert.match(reject(query, link), /Refusing to replace a link/)
  rmSync(link)
  const siblings = readdirSync(app).sort()
  for (const [tool, message] of [['mktemp', /Cannot stage selector edit/], ['mv', /Cannot publish selector edit/]]) {
    const blocked = mkdtempSync(join(work, 'blocked edit '))
    try {
      writeFileSync(join(blocked, tool), '#!/bin/sh\nexit 1\n', {flag: 'wx', mode: 0o755})
      const result = spawnSync(dx, ['select', '--write', query, name], {
        cwd: app, env: {...env, DX_COMPILER: '', PATH: blocked + ':' + bin}, encoding: 'utf8',
      })
      assert.equal(result.status, 2, result.stderr)
      assert.equal(result.stdout, '')
      assert.match(result.stderr, message)
      assert.deepEqual(readdirSync(app).sort(), siblings)
    } finally {
      rmSync(blocked, {recursive: true})
    }
  }
  assert.equal(lstatSync(path).ino, inode)
  assert.equal(readFileSync(path, 'utf8'), input)
  assert.equal(invoke(['select', '--json', '--json', query, name], {selected: ''}),
    invoke(['select', '--json', query, name], {selected: ''}))
  assert.equal(apply([]), rows)
  // Neither stage may silently use the bundled compiler or selector.
  const selected = ['select', '--compiler', compiler, '--check']
  const library = join(checkout, 'lib')
  const saved = mkdtempSync(join(work, 'bundled commands '))
  try {
    for (const file of ['dx.wasm', 'select.wasm']) renameSync(join(library, file), join(saved, file))
    assert.equal(invoke([...selected, '--source', query, name], {selected: 'missing', cold: true}), edited)
    assert.equal(invoke([...selected, '--workspace', app, '--source', query, '-'], {input}), edited)
    assert.equal(invoke(['select', '--check', query, name]), rows)
  } finally {
    for (const file of readdirSync(saved)) renameSync(join(saved, file), join(library, file))
    rmSync(saved, {recursive: true})
  }
  assert.equal(apply(['--source']), edited)
  assert.equal(invoke(['select', '--source', '--check', query, name], {selected: ''}), edited)
  assert.equal(apply(['--json']), invoke(['select', '--json', query, name], {selected: ''}))
  assert.equal(readFileSync(path, 'utf8'), input)
  assert.equal(apply(['--write'], '(atom answer)', 2), '--check requires a patch\n')
  assert.equal(apply(['--write'], '(remove (atom absent))', 1), '')
  const invalid = '(replace (atom i32/T) bool/T)'
  assert.match(apply(['--write'], invalid, 2), /function result expects bool\/T, got i32\/T/)
  assert.match(invoke([...selected, '--write', invalid, name], {status: 2}), /function result expects bool\/T, got i32\/T/)
  assert.match(invoke([...selected, '--workspace', app, '--source', invalid, '-'], {input, status: 2}),
    /<stdin>:2:.*function result expects bool\/T, got i32\/T/)
  assert.equal(readFileSync(path, 'utf8'), input)
  writeFileSync(dep, '(export/fn n [] bool/T true)')
  utimesSync(dep, 1, 1)
  for (const patch of [query, '(replace (atom answer) answer)']) {
    const error = apply(['--write'], patch, 2)
    assert.ok(error.startsWith(path + ':2:'), error)
    assert.match(error, /function result expects i32\/T, got bool\/T/)
  }
  assert.equal(readFileSync(path, 'utf8'), input)
  writeFileSync(dep, '(export/fn n [] i32/T 2)')
  assert.equal(apply(['--write']), rows)
  assert.equal(readFileSync(path, 'utf8'), edited)
  rmSync(path)

  // Keep an extensionless script distinct from its same-named import during inspection and editing.
  const script = 'checked-dep'
  const file = join(app, script)
  const header = '#!/usr/bin/env dx\r\n'
  write(script, header + input)
  chmodSync(file, 0o751)
  assert.equal(invoke(['definition', script, '3', '22'], {selected: ''}), dep + ':1:12\n')
  const change = ['select', '--check', '--write']
  assert.equal(invoke([...change, invalid, script], {selected: '', status: 2}),
    file + ':3:22: function result expects bool/T, got i32/T\n')
  assert.equal(readFileSync(file, 'utf8'), header + input)
  assert.equal(invoke([...change, query, script], {selected: ''}), script + ':3:5: answer => changed\n')
  assert.equal(readFileSync(file, 'utf8'), header + edited)
  assert.equal(lstatSync(file).mode & 0o777, 0o751)
  rmSync(file)
  rmSync(dep)

  // Resolve a sibling library against the same root for navigation and checked writes.
  const root = mkdtempSync(join(app, 'workspace '))
  const client = join(root, 'client')
  const api = join(root, 'api')
  mkdirSync(client)
  mkdirSync(api)
  const save = (file, source) => writeFileSync(file, source, {flag: 'wx'})
  save(join(client, 'lib.dx'), '(library "client" (depend dep (path "../api")))')
  save(join(api, 'lib.dx'), '(library "api" (expose data))')
  const data = join(api, 'data.dx')
  save(data, '(export/fn n [] i32/T 42)')
  const entry = join(client, 'main.dx')
  const original = '(import dep/data)\n(fn answer [] i32/T (data/n))'
  save(entry, original)
  const workspace = ['--workspace', root]
  assert.equal(invoke(['definition', ...workspace, entry, '2', '22'], {selected: ''}), data + ':1:12\n')
  const edit = ['select', '--check', ...workspace, '--write']
  writeFileSync(data, '(export/fn n [] i32/T true)')
  assert.equal(invoke([...edit, query, entry], {selected: '', status: 2}),
    data + ':1:23: function result expects i32/T, got bool/T\n')
  assert.equal(readFileSync(entry, 'utf8'), original)
  writeFileSync(data, '(export/fn n [] i32/T 42)')
  assert.match(invoke([...edit, invalid, entry], {selected: '', status: 2}), /function result expects bool\/T/)
  const details = ['select', '--json', '--check', ...workspace, '--write']
  assert.match(invoke([...details, invalid, entry], {selected: '', status: 2}), /function result expects bool\/T/)
  assert.equal(readFileSync(entry, 'utf8'), original)
  const preview = invoke(['select', '--json', query, entry], {selected: ''})
  assert.equal(invoke([...details, query, entry], {selected: ''}), preview)
  assert.equal(readFileSync(entry, 'utf8'), original.replace('answer', 'changed'))
  writeFileSync(entry, original)
  assert.equal(invoke([...selected, '--json', ...workspace, '--write', query, entry]), preview)
  assert.equal(readFileSync(entry, 'utf8'), original.replace('answer', 'changed'))
  writeFileSync(entry, original)
  assert.equal(invoke([...edit, query, entry], {selected: ''}), entry + ':2:5: answer => changed\n')
  assert.equal(readFileSync(entry, 'utf8'), original.replace('answer', 'changed'))
  rmSync(root, {recursive: true})
}

// Repairs replace a single file only after checking the original source again.
function checkRepairWrite(name, input, fixed) {
  const path = join(app, name)
  const args = ['fix', '--write', name]
  const auto = {selected: ''}
  const invalid = {...auto, status: 1}
  const siblings = readdirSync(app).sort()
  writeFileSync(path, input)
  chmodSync(path, 0o751)
  const {ino} = lstatSync(path)
  const wrong = spawnSync(dx, ['fix', '--WRITE', name], {cwd: app, encoding: 'utf8',
    env: {...env, DX_COMPILER: '', PATH: process.env.PATH, BASHOPTS: 'nocasematch'}})
  assert.equal(wrong.status, 1)
  assert.match(wrong.stderr, /^Usage: dx fix/)
  assert.equal(readFileSync(path, 'utf8'), input)
  assert.equal(invoke(args, auto), '')
  assert.equal(readFileSync(path, 'utf8'), fixed)
  assert.notEqual(lstatSync(path).ino, ino)
  assert.equal(lstatSync(path).mode & 0o777, 0o751)
  utimesSync(path, 1, 1)
  assert.equal(invoke(args, auto), '')
  assert.equal(lstatSync(path).mtimeMs, 1000)
  assert.equal(invoke(['fix', '--write', 'invalid.dx'], invalid), 'The encoded data was not valid for encoding utf-8\n')

  writeFileSync(path, input)
  const link = join(app, 'linked.dx')
  linkSync(path, link)
  assert.equal(invoke(args, invalid), 'Refusing to replace a link or special file\n')
  assert.equal(readFileSync(link, 'utf8'), input)
  rmSync(link)

  const compare = join(bin, 'cmp')
  env.COMPARE = realpathSync(compare)
  env.SOURCE_FILE = name
  rmSync(compare)
  try {
    writeFileSync(compare, `#!/bin/bash
if [[ $LINK_DURING_COMPARE ]]; then
  ln "$SOURCE_FILE" linked.dx
else
  printf '(newer' > "$SOURCE_FILE"
fi
exec "$COMPARE" "$@"`, {flag: 'wx', mode: 0o755})
    assert.equal(invoke(args, invalid), 'File changed during edit\n')
    assert.equal(readFileSync(path, 'utf8'), '(newer')
    env.LINK_DURING_COMPARE = '1'
    assert.equal(invoke(args, invalid), 'File changed during edit\n')
    delete env.LINK_DURING_COMPARE
    assert.equal(readFileSync(path, 'utf8'), '(newer')
    rmSync(link)
    writeFileSync(path, '(f x)')
    assert.equal(invoke(['select', '--write', '(replace (atom x) y)', name], {...auto, status: 2}),
      'File changed during edit\n')
    assert.equal(readFileSync(path, 'utf8'), '(newer')
    assert.deepEqual(readdirSync(app).sort(), siblings)
  } finally {
    rmSync(compare, {force: true})
    symlinkSync(env.COMPARE, compare)
    delete env.COMPARE
    delete env.SOURCE_FILE
  }
}

// Change the final file after both sources have been captured with Node unavailable.
function checkChangedBatch() {
  if (!canBatchFormat()) return
  const engine = join(bin, 'wasmtime')
  const second = join(app, 'late.dx')
  env.REAL_ENGINE = realpathSync(engine)
  env.BASHOPTS = 'nocasematch'
  rmSync(engine)
  try {
    writeFileSync(engine, `#!/bin/bash
case " $* " in
  *" stages "*) printf '(b\\nY)' >late.dx ;;
esac
exec "$REAL_ENGINE" "$@"`, {flag: 'wx', mode: 0o755})
    write('early.dx', '(a\nx)')
    write('late.dx', '(b\ny)')
    const files = ['early.dx', 'late.dx']
    assert.equal(invoke(['fmt', ...files], {selected: '', status: 1}), 'File changed during edit\n')
    assert.equal(readFileSync(second, 'utf8'), '(b\nY)')
    assert.equal(readFileSync(join(app, 'early.dx'), 'utf8'), '(a\nx)')
  } finally {
    for (const name of ['early.dx', 'late.dx']) rmSync(join(app, name), {force: true})
    rmSync(engine, {force: true})
    symlinkSync(env.REAL_ENGINE, engine)
    delete env.REAL_ENGINE
    delete env.BASHOPTS
  }
}

// Simulate a short final write after the formatter has published a complete revision.
function checkFormatRetry() {
  if (process.platform !== 'linux' || !existsSync('/proc/self/fd')) return
  const copy = join(bin, 'cat')
  const file = join(app, 'retry.dx')
  env.COPY = realpathSync(copy)
  rmSync(copy)
  try {
    writeFileSync(copy, `#!/bin/bash
if [[ /proc/self/fd/1 -ef retry.dx ]]; then
  printf 'partial'
  if [[ $UNLINK ]]; then rm retry.dx; fi
  exit 1
fi
exec "$COPY" "$@"`, {flag: 'wx', mode: 0o755})
    write('retry.dx', '(f\nx)')
    invoke(['fmt', 'retry.dx'])
    assert.equal(readFileSync(file, 'utf8'), '(f\n  x)')
    writeFileSync(file, '(f\ny)')
    env.UNLINK = '1'
    invoke(['fmt', 'retry.dx'])
    assert.ok(!existsSync(file))
    assert.match(invoke(['fmt', 'retry.dx'], {status: 1}), /^retry\.dx: .*ENOENT/)
    assert.ok(!existsSync(file))
  } finally {
    rmSync(file, {force: true})
    rmSync(copy, {force: true})
    symlinkSync(env.COPY, copy)
    delete env.COPY
    delete env.UNLINK
  }
}

// A link changes which parent the following step names.
function checkDirectoryParents() {
  const root = join(app, 'via')
  mkdirSync(root)
  try {
    for (const name of ['real', 'real/nested', 'real/src', 'src']) mkdirSync(join(root, name))
    symlinkSync('real/nested', join(root, 'link'))
    write('via/real/src/item.dx', '(item real)')
    write('via/src/item.dx', '(item other)')
    const path = './via/link//.././src/'
    const label = 'via/link/../src/item.dx'
    for (const selected of ['', compiler]) {
      const search = invoke(['search', 'item', path], {selected})
      assert.equal(search, label + ':1:(item real)\n')
      assert.equal(readFileSync(app + '/' + label, 'utf8'), '(item real)')
      assert.equal(invoke(['select', '--spans', '(atom real)', path], {selected}),
        '(span "' + label + '" 6 10)\n')
    }
  } finally {
    rmSync(root, {recursive: true, force: true})
  }
}

// Only an explicit dash consumes stdin, even when a directory contains that filename.
function checkSearchDash() {
  const first = '!earlier'
  write(first, 'match earlier')
  write('-', 'match in a file')
  try {
    const listing = ['search', 'match']
    const expected = first + ':1:match earlier\n-:1:match in a file\n'
    assert.equal(invoke(listing, {selected: '', input: 'absent'}), expected)
    assert.equal(invoke(listing, {selected: '', input: 'match stdin'}), expected)
    const folder = join(app, 'again')
    mkdirSync(folder)
    try {
      write('again/a', 'match later')
      const later = 'again/a:1:match later\n'
      assert.equal(invoke([...listing, 'again', '.', 'again'], {selected: '', input: 'match stdin'}),
        later + expected + later + later)
      assert.equal(invoke([...listing, 'again/a', '.', 'again/a'], {selected: '', input: 'match stdin'}),
        later + expected + later + later)
    } finally {
      rmSync(folder, {recursive: true, force: true})
    }
  } finally {
    for (const name of [first, '-']) rmSync(join(app, name))
  }
}

// An invalid directory entry stops traversal after earlier output has been published.
function checkDirectoryFailure() {
  if (process.platform !== 'linux') return
  const tree = join(app, 'resume')
  const bad = Buffer.concat([Buffer.from(tree + '/z/'), Buffer.from([0xff]), Buffer.from('.dx')])
  mkdirSync(tree)
  try {
    for (const name of ['a', 'z']) mkdirSync(join(tree, name))
    write('resume/a/quoted "\t\\\n.dx', '(f earlier)')
    write('resume/a.dx', '(f sibling)')
    write('resume/z/b.dx', '(f last)')
    writeFileSync(bad, '(f invalid)', {flag: 'wx'})
    const list = (...args) => spawnSync(dx, ['select', ...args, '--forms', '(form f)', 'resume'],
      {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    const direct = list()
    const live = list('--compiler', compiler)
    assert.equal(direct.status, 2)
    assert.equal(direct.stdout, '(f earlier)\n(f sibling)\n')
    assert.equal(direct.stderr, 'Cannot list directory: resume/z\n')
    assert.equal(live.status, 2)
    assert.equal(live.stdout, direct.stdout)
    assert.equal(direct.stderr, live.stderr)
    // A quoted filename can be the last successful match.
    rmSync(join(tree, 'a.dx'))
    const nested = list()
    assert.equal(nested.status, 2)
    assert.equal(nested.stdout, '(f earlier)\n')
    assert.equal(nested.stderr, live.stderr)
    const patch = (...args) => spawnSync(dx, ['select', ...args, '--json', '(remove (form f))', 'resume'],
      {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    const preview = patch()
    const reference = patch('--compiler', compiler)
    assert.equal(preview.status, 2)
    assert.equal(preview.stdout, reference.stdout)
    assert.equal(preview.stderr, reference.stderr)
    const search = (...args) => spawnSync(dx, ['search', ...args, '(f ', 'resume'],
      {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    const resumed = search()
    const original = search('--compiler', compiler)
    assert.equal(resumed.status, 2)
    assert.equal(resumed.stdout, 'resume/a/quoted "\t\\\n.dx:1:(f earlier)\n')
    assert.equal(resumed.stderr, 'Cannot list directory: resume/z\n')
    assert.equal(resumed.stdout, original.stdout)
    assert.equal(resumed.stderr, original.stderr)
    // A missing first argument stops a mixed list before the directory.
    const mixed = (...flags) => spawnSync(dx, ['search', ...flags, '(f ', 'resume/a.dx', 'resume', 'resume/a.dx'],
      {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
    const actual = mixed()
    const expected = mixed('--compiler', compiler)
    assert.equal(actual.status, 2)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
    // Repeated roots and explicit files publish matches only until the failing directory.
    const quoted = 'resume/a/quoted "\t\\\n.dx'
    for (const paths of [['resume/a', quoted, 'resume', quoted], [quoted, 'resume/z', quoted]]) {
      for (const args of [['select', '--forms', '(form f)'], ['search', '-l', '(f ']]) {
        const attempt = (...flags) => spawnSync(dx, [args[0], ...flags, ...args.slice(1), ...paths],
          {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
        const replay = attempt()
        const control = attempt('--compiler', compiler)
        assert.equal(replay.status, 2)
        const count = paths.length === 4 ? 3 : 1
        assert.equal(replay.stdout, (args[0] === 'select' ? '(f earlier)\n' : quoted + '\n').repeat(count))
        assert.equal(replay.stdout, control.stdout)
        assert.equal(replay.stderr, control.stderr)
      }
    }
    // A failure in the second root leaves both earlier matches intact.
    for (const [tool, ...options] of [['select', '--forms', '(form f)'], ['search', '-l', '(f ']]) {
      const attempt = (...flags) => spawnSync(dx, [tool, ...flags, ...options, 'resume/a', 'resume', 'resume/a'],
        {cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8'})
      const replay = attempt()
      const control = attempt('--compiler', compiler)
      assert.equal(replay.status, 2)
      assert.equal(replay.stdout, control.stdout)
      assert.equal(replay.stderr, control.stderr)
    }
  } finally {
    rmSync(bad, {force: true})
    rmSync(tree, {recursive: true, force: true})
  }
}

function linkTool(tool) {
  const path = execFileSync('bash', ['-c', 'type -P "$1"', 'find', tool], {encoding: 'utf8'}).trim()
  symlinkSync(resolve(path), join(bin, tool))
}

function checkInstalledTestDiscovery() {
  const suite = 'discovery'
  const files = ['a.test.dx', 'nested/b.test.dx', '😀.test.dx', '\ue000.test.dx']
  for (const dir of [suite, suite + '/nested', suite + '/.hidden', suite + '/node_modules', suite + '/_build']) {
    mkdirSync(join(app, dir))
  }
  try {
    for (const [index, file] of files.entries()) {
      write(suite + '/' + file, '(test "suite ' + index + '" true)')
    }
    for (const dir of ['.hidden', 'node_modules', '_build']) write(suite + '/' + dir + '/broken.test.dx', '(')
    symlinkSync('nested', join(app, suite, 'linked'))
    symlinkSync('a.test.dx', join(app, suite, 'ignored.test.dx'))
    const alias = './' + suite + '/a.test.dx'
    const args = ['test', '--list', suite, alias]
    const expected = files.map((file, i) => (i === 0 ? alias : suite + '/' + file) + ':1:17 suite ' + i + '\n').join('')
    assert.equal(invoke(args, {selected: ''}), expected)
    assert.equal(invoke(args), expected)
    assert.equal(invoke(['test', '--list', suite + '/linked'], {selected: ''}),
      suite + '/linked/b.test.dx:1:17 suite 1\n')
    assert.match(invoke(['test', '--list', suite + '/missing'], {selected: '', status: 1}), /^ENOENT: .*missing'/)
  } finally {
    rmSync(join(app, suite), {recursive: true})
  }
}

async function checkLauncher() {
  for (const dir of [app, bin]) mkdirSync(dir)
  const distribute = join(repo, 'tools/distribute.sh')
  const bundle = join(work, 'portable')
  execFileSync('bash', [distribute, resolve(seed), bundle])
  assert.deepEqual(readdirSync(bundle, {recursive: true}).filter(path => /\.[cm]?js$/i.test(path)).sort(),
    ['host/gpu/web/frame.mjs', 'host/gpu/web/voyage.mjs'])
  for (const name of ['documentation-reader.wasm', 'test-discovery.wasm']) {
    assert.equal(existsSync(join(bundle, 'lib', name)), false, name)
  }
  // Keep the independent hosted comparisons out of the directory installed by users.
  execFileSync('bash', [join(repo, 'tests/launcher-reference.sh'), bundle, checkout])
  for (const file of ['reader.mjs', 'select.mjs', 'span.dx', 'type.mjs', 'wasm-to-dx.mjs', 'wasm-to-dx.dx']) {
    assert.equal(existsSync(join(checkout, 'tools', file)), false, file)
  }
  execFileSync('bash', [join(repo, 'tests/help-examples.sh'), checkout, '--sources'], {stdio: 'inherit'})
  linkEngineCache(home)
  assert.deepEqual(readdirSync(join(checkout, 'compiler')).sort(), ['cache-record.dx', 'command-host.dx', 'test-import.dx', 'test-input.dx', 'test-output.dx', 'test-record.dx'])
  const list = readFileSync(join(checkout, 'tools/eval-helpers.txt'), 'utf8')
  assert.equal(list, readFileSync(join(repo, 'tools/eval-helpers.txt'), 'utf8'))
  const helpers = list.trimEnd().split('\n').map(name => 'eval-' + name)
  assert.deepEqual(readdirSync(join(repo, 'tools')).filter(name => /^eval-[a-z0-9-]+\.dx$/.test(name)).sort(),
    helpers.map(name => name + '.dx').sort())
  const binding = join(checkout, 'lib/resident-compiler.sha256')
  const companion = existsSync(binding) ? ['resident-compiler.sha256', 'resident-compiler.wasm'] : []
  if (companion.length) {
    const digests = ['dx.wasm', 'resident-compiler.wasm'].map(name =>
      createHash('sha256').update(readFileSync(join(checkout, 'lib', name))).digest('hex'))
    assert.equal(readFileSync(binding, 'utf8'), digests.join('\n') + '\n')
  }
  assert.deepEqual(readdirSync(join(checkout, 'lib')).sort(), ['check-flow.wasm', 'component-input.wasm', 'component-report.wasm',
    'dependency-report.wasm', 'documentation-reader.wasm', 'dx.wasm',
    ...helpers.map(name => name + '.wasm').sort(), 'fetch.wasm', 'help.wasm', 'lint-files.wasm', 'lint.wasm', 'mapped.wasm', 'preview.wasm', 'project.wasm', 'recover.wasm', ...companion, 'search.wasm', 'select.wasm',
    'session-line.wasm', 'target-entry.wasm', 'test-discovery.wasm', 'test-files.wasm', 'test-output.wasm', 'test-record.wasm', 'test-wrapper.wasm', 'trace.wasm'])
  assert.ok(!readdirSync(join(checkout, 'tools')).includes('checkout-catalog.mjs'))
  const walker = new WebAssembly.Module(readFileSync(join(checkout, 'lib/test-discovery.wasm')),
    {builtins: ['js-string']})
  assert.deepEqual(WebAssembly.Module.imports(walker).map(({module, name}) => [module, name]),
    [['discovery', 'list'], ['discovery', 'visit']])
  const names = ['\ue000.test.dx', '\ud800.test.dx', '😀.test.dx', 'a\n.test.dx', 'x'.repeat(70000) + '.test.dx']
  const visited = []
  const discovery = new WebAssembly.Instance(walker, {discovery: {
    list(path, entries) {
      assert.equal(path, '.')
      for (const name of [...names, 'plain.dx', 'matched.test.dx.txt', 'uppercase.TEST.DX']) {
        discovery['add-entry'](entries, name, false)
      }
    },
    visit(path) { visited.push(path) },
  }}).exports
  discovery.discover()
  assert.deepEqual(visited, names.toSorted())
  const documentation = new WebAssembly.Module(readFileSync(join(checkout, 'lib/documentation-reader.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(documentation), [])
  // A sealed input can no longer mutate the text returned by the bundled reader.
  const api = new WebAssembly.Instance(documentation).exports
  assert.equal(api.memory.buffer.byteLength, 65536)
  assert.throws(() => api.memory.grow(1), RangeError)
  const input = api['text-buffer'](2)
  const page = new DataView(api.memory.buffer)
  page.setUint16(0, 0xd83d, true)
  api['copy-units'](input, 0, 1)
  page.setUint16(0, 0xde42, true)
  api['copy-units'](input, 1, 1)
  const [failed, text] = api.checked(input, false)
  assert.equal(failed, 0)
  page.setUint16(0, 0, true)
  assert.throws(() => api['copy-units'](input, 0, 1), WebAssembly.RuntimeError)
  assert.throws(() => api['copy-units'](text, 0, 1), TypeError)
  api['copy-text'](text, 0, api.units(text))
  assert.equal(Buffer.from(api.memory.buffer, 0, 4).toString('utf16le'), '🙂')
  for (const file of ['LICENSE', 'AUTHORS.md']) {
    assert.deepEqual(readFileSync(join(checkout, file)), readFileSync(join(repo, file)))
  }
  const duplicate = spawnSync('bash', [distribute, resolve(seed), bundle], {encoding: 'utf8'})
  assert.notEqual(duplicate.status, 0)
  assert.match(duplicate.stderr, /Output already exists/)
  // The cache checks replace this file, so a symlink to the supplied compiler cannot serve as a copy.
  writeFileSync(compiler, readFileSync(seed), {flag: 'wx'})
  assert.ok(lstatSync(compiler).isFile())
  for (const tool of ['bash', 'cat', 'chmod', 'cmp', 'cp', 'git', 'ln', 'mktemp', 'mv', 'rm', 'sleep', 'stat', 'wasmtime', 'wc']) linkTool(tool)
  // macOS publishes staged output with Perl's rename because BSD mv treats directories as containers.
  if (process.platform === 'darwin') linkTool('perl')
  if (focus === '--previews') {
    if (previewHost) {
      // Leave Node out of the launcher's PATH for every value and stream.
      for (const tool of ['head', 'od', 'sha256sum', 'mkfifo']) linkTool(tool)
      cpSync(previewHost, join(checkout, 'lib/test-host'), {force: false, errorOnExist: true})
    } else symlinkSync(process.execPath, join(bin, 'node'))
    await checkPreviews()
    console.log('Standalone launcher preview checks passed')
    return
  }
  if (focus === '--evaluation') {
    assert.ok(process.platform === 'linux' && process.arch === 'x64', 'One-shot evaluation checks require Linux amd64')
    execFileSync('bash', ['-c', 'type -P sha256sum'])
    symlinkSync(process.execPath, join(bin, 'node'))
    prepareApplication()
    await checkOneShotEvaluation()
    console.log('Standalone one-shot evaluation checks passed')
    return
  }
  if (focus) return checkDirect()

  // Session edits change the installed library while cache checks replace the compiler and engine.
  function copy(name) {
    const directory = mkdtempSync(join(work, name + ' '))
    for (const path of [app, bin, checkout, compiler]) {
      cpSync(path, join(directory, basename(path)), {recursive: true, errorOnExist: true, force: false})
    }
    return directory
  }
  // Copy the direct commands before Node becomes available on the private path.
  const direct = copy('direct')
  symlinkSync(process.execPath, join(bin, 'node'))
  checkInstalledTestDiscovery()
  // Reserve capacity for the compilers and Wasmtime processes started by each worker.
  const jobs = bootstrapJobs()
  const split = jobs >= 6
  const separate = jobs >= 10
  const groups = ['direct']
  if (split) groups.push('programs')
  if (separate) groups.push('sessions', 'evaluation')

  // Start each worker with its own files before the command checks change the original.
  function start(index) {
    if (index === groups.length) return checkCommands(split)
    const group = groups[index]
    const work = group === 'direct' ? direct : copy(group)
    return runWorkerCheck(import.meta.url, {home, work, group, split, separate}, () => start(index + 1))
  }
  await start(0)
  console.log('Standalone distribution passed with automatic and explicit compiler selection')
}

// An unsaved listing uses the installed compiler without the Node runner.
function checkTestListings() {
  const list = (input, flags = [], status = 0) =>
    invoke(['test', '--list', ...flags, '-'], {input, selected: '', status})
  const source = '(test "skip" true)\r\n(test "name🌸" [seed] (= seed seed))'
  assert.equal(list(source), '<stdin>:1:14 skip\n<stdin>:2:22 name🌸\n')
  assert.equal(list(source, ['--filter', '🌸']), '<stdin>:2:22 name🌸\n')
  assert.equal(list('', [], 1), '<stdin>: empty source stream\n')
  assert.equal(list('\0' + source, [], 1), '<stdin>:1:1: expected a declaration\n')
  assert.equal(list('🌸' + source, [], 1), '<stdin>:1:1: expected a declaration\n')
  assert.equal(list(source, ['--filter', 'N"'], 1), 'No tests match "N\\""\n')
  assert.equal(list(source.replace('true', '1'), ['--filter', '🌸'], 1),
    '<stdin>:1:14: test expects bool/T, got i32/T\n')
  const malformed = Buffer.concat([Buffer.alloc(4095, 32), Buffer.from([0xf0, 0x9f, 0x8c])])
  assert.equal(list(malformed, [], 1), '<stdin>: invalid UTF-8\n')

  // The entry label survives library resolution while the source arrives on stdin.
  const root = join(app, '.list')
  mkdirSync(root)
  try {
    for (const name of ['app', 'provider']) mkdirSync(join(root, name))
    write('.list/provider/lib.dx', '(library "numbers" (expose math))')
    write('.list/provider/math.dx', '(export/fn two [] i32/T 2)')
    write('.list/app/lib.dx', '(library "app" (depend n (path "../provider")))')
    write('.list/app/local.dx', '(export/fn three [] i32/T 3)')
    const file = './.list/app/calculation.test.dx'
    const args = ['test', '--workspace', '.list', '--filter', 'sum', '--list', '--stdin-file', file]
    const named = (input, status = 0) => invoke(args, {selected: '', input, status})
    const code = '(import local)\n(import n/math)\n(test "sum" (= (+ (math/two) (local/three)) 5))'
    assert.equal(named(code), file + ':3:13 sum\n')
    assert.equal(existsSync(join(app, file)), false)
    write(file, '(test "saved" true)')
    assert.equal(named(code + '\n(test "skip" 1)', 1), join(app, file) + ':4:14: test expects bool/T, got i32/T\n')
    assert.equal(named(malformed, 1), '<stdin>: invalid UTF-8\n')
    assert.equal(readFileSync(join(app, file), 'utf8'), '(test "saved" true)')
  } finally {
    rmSync(root, {recursive: true})
  }
}

// A saved miss publishes the runner's complete listing even for a single matching name.
function checkSavedListings() {
  if (compilerHeaps(process.availableMemory()).checker !== projectHeap) return
  withScriptCache((blockNode, cache) => {
    const tools = ['base64', 'grep', 'mkdir']
    const file = './.saved list.test.dx'
    const path = join(app, file)
    const list = ['test', '--list', '--filter', 'sum', file]
    const source = '(test "sum" true)\n(test "hidden" true)'
    const edit = text => {
      writeFileSync(path, text)
      const later = new Date(Date.now() + 60000)
      utimesSync(path, later, later)
    }
    try {
      for (const tool of tools) linkTool(tool)
      write(file, source)
      const expected = invoke(list)
      const directory = join(cache, 'dx-tests-v4')
      const record = join(directory, readdirSync(directory)[0])
      const listing = readFileSync(record)
      edit('(test "old" true)')
      invoke(['test', file])
      const complete = readFileSync(record)
      blockNode()
      // A newer timestamp alone must leave the saved module available for execution.
      assert.equal(invoke(list, {selected: '', status: 91}), 'node fallback\n')
      assert.deepEqual(readFileSync(record), complete)
      edit(source)
      assert.equal(invoke(list, {selected: ''}), expected)
      assert.deepEqual(readFileSync(record), listing)
      edit(source.replace('hidden" true', 'hidden" 0'))
      assert.equal(invoke(list, {selected: '', status: 1}),
        file + ': .saved list.test.dx:2:16: test expects bool/T, got i32/T\n')
      edit('(export/fn value [] i32/T true)')
      assert.match(invoke(list, {selected: '', status: 1}), /function result expects i32\/T, got bool\/T/)
      assert.deepEqual(readFileSync(record), listing)
    } finally {
      rmSync(path, {force: true})
      for (const tool of tools) rmSync(join(bin, tool), {force: true})
    }
  })
}

// A write-only descriptor must report a read error even if the backing file is readable.
function checkTestDescriptor() {
  const path = join(work, 'write only')
  const result = spawnSync('bash', ['-C', '-c', 'exec "$1" test --list - 0>"$2"', 'dx', dx, path], {
    cwd: app, env: {...env, DX_COMPILER: ''}, encoding: 'utf8',
  })
  assert.equal(result.status, 1, result.stderr)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /^<stdin>: Failed to read file <stdin>:/)
  assert.equal(readFileSync(path).length, 0)
  const missing = invoke(['test', '--list', '--stdin-file', 'absent/unknown.dx'],
    {selected: '', input: '(test "valid" true)', status: 1})
  assert.match(missing, /^ENOENT: [^\n]+absent'\n$/)
}

async function checkDirect() {
  if (focus === '--builds') {
    checkDirectBuilds()
    console.log('Standalone direct build checks passed')
    return
  }
  checkTestListings()
  if (focus !== '--listings') {
    checkStreamLoading()
    checkModuleHelp()
    await checkSourcePreviews()
    checkChangedBatch()
    checkDataViews()
    checkDirectoryListings()
    await checkDirectTypes()
    checkDirectBuilds()
    checkDirectorySearch()
  }
  symlinkSync(process.execPath, join(bin, 'node'))
  checkTestDescriptor()
  // Exercise the saved listing cache used before a checkout has built its test helpers.
  const helpers = ['test-files.wasm', 'test-output.wasm']
  for (const name of helpers) renameSync(join(checkout, 'lib', name), join(work, name))
  try {
    checkSavedListings()
  } finally {
    for (const name of helpers) renameSync(join(work, name), join(checkout, 'lib', name))
  }
  if (focus === '--listings') return console.log('Standalone test listing checks passed')
  checkFormatRetry()
  checkDirectoryParents()
  checkSearchDash()
  checkDirectoryFailure()
  checkCatalog()
  if (focus === '--cache') return checkCommands()
  if (!workerData?.separate) await checkSessions()
}

function prepareApplication() {
  write('dx.wasm', 'a project file is not a compiler')
  write('answer.dx', '(export/fn get [] i32/T 42)\n')
  write('main.dx', '(import std/cli)\n(import answer)\n(fn main [] unit/T (cli/println (answer/get)))\n')
  write('answer.test.dx', '(import answer)\n(import std/bool)\n(test "answer" (bool/= (= (answer/get) 42) true))\n')
  // A source project cannot choose the compiler used by a separate launcher.
  mkdirSync(join(app, 'lib'))
  write('lib/dx.wasm', 'untrusted project file')
}

async function checkProtocolLines() {
  const inside = 'λ\u2028🙂\u2029β'
  const bytes = Buffer.from(inside + '\r\n\rx\n\ny\rz')
  for (let at = 0; at <= bytes.length; at++) {
    const input = Readable.from([bytes.subarray(0, at), bytes.subarray(at)], {objectMode: false, highWaterMark: 1})
    assert.deepEqual(await Array.fromAsync(protocolLines(input)), [inside, '', 'x', '', 'y', 'z'])
  }
  const input = new PassThrough()
  const lines = protocolLines(input)
  input.write('first\r')
  assert.deepEqual(await lines.next(), {value: 'first', done: false})
  input.end('\nlast\r\n')
  assert.deepEqual(await Array.fromAsync(lines), ['last'])
}

async function checkSessions() {
  prepareApplication()
  await checkProtocolLines()
  await checkExecutionLimits()
  checkShebang()
  if (!workerData?.separate) await checkOneShotEvaluation()
  checkEvaluation()
  checkEvaluationImports()
  if (!workerData?.split) await checkPreviews()
  await checkEvaluationEdits()
  checkExpressionTypes()
  await checkSession()
  checkDependencies()
}

function checkCompilerReplies() {
  if (!existsSync(join(bin, 'mkfifo'))) linkTool('mkfifo')
  const root = mkdtempSync(join(work, 'compiler replies '))
  const file = join(root, 'quiet.dx')
  const wasm = join(root, 'out.wasm')
  const lock = join(root, 'dx.lock')
  const command = join(root, 'replies.dx')
  const selected = join(root, 'replies.wasm')
  // Reproduce earlier reply shapes without downloading or running another release.
  const mapping = {wasm: '', positions: []}
  const plan = {name: 'sample', git: {}, paths: [], allowed: []}
  const literal = value => JSON.stringify(JSON.stringify(value))
  writeFileSync(command, '(import std/array) (import std/cli) (import std/text)\n' +
    '(fn main [] unit/T (let asked (lambda [(s text/T)] (array/any (cli/args) (lambda [arg] (text/= arg s))))\n' +
    '  (if (asked "inspect") (do (cli/eprintln "\\u0000problem\\u0000  ") (cli/exit (if (asked "type") 2 3)))\n' +
    '    (cli/println (if (asked "mapped-build") ' + literal(mapping) + ' ' + literal(plan) + ')))))\n', {flag: 'wx'})
  writeFileSync(selected, compileStandalone(compiler, command, 'build'), {flag: 'wx'})
  writeFileSync(file, '(fn main [] unit/T ())', {flag: 'wx'})
  // Feed unresolved positions to a selected compiler without requiring another release.
  const echo = join(root, 'diagnostic.dx')
  const diagnostic = join(root, 'diagnostic.wasm')
  const script = join(root, 'entry [1]')
  writeFileSync(script, '()', {flag: 'wx'})
  writeFileSync(echo, '(import std/cli)\n' +
    '(fn main [] unit/T (do (cli/eprintln (match (cli/read-stdin-text) ' +
    '((Ok "") "entry [1]:1:2: script") ((Ok value) value) (_ "failed"))) (cli/exit 1)))', {flag: 'wx'})
  writeFileSync(diagnostic, compileStandalone(compiler, echo, 'build'), {flag: 'wx'})
  const failure = {selected: diagnostic, status: 1}
  assert.equal(invoke(['type', script, '1', '5'], failure), script + ':1:2: script\n')
  const tail = ':2:4: "other.dx:3:4: quoted"\0\0end\0'
  for (const [label, expected] of [
    ['a/../file name.json', join(app, 'file name.json')],
    ['rows.csv', join(app, 'rows.csv')],
    ['std/text.dx', join(checkout, 'std/text.dx')],
    ['<stdin>', '<stdin>'],
    ['note: other.dx', 'note: other.dx'],
    ['first line\nother.dx', 'first line\nother.dx']
  ]) {
    assert.equal(invoke(['type', '--workspace', '.', '-', '1', '5'], {...failure, input: label + tail + '  '}), expected + tail + '\n')
  }
  // A NUL before the first visible character is still part of the compiler diagnostic.
  for (const mode of ['type', 'definition']) {
    assert.equal(invoke([mode, file, '1', '5'], {selected, status: 1}), '\0problem\0\n')
  }
  for (const path of [wasm, wasm + '.map', lock]) writeFileSync(path, 'original', {flag: 'wx'})
  // Inherited pattern matching must leave flags case-sensitive.
  for (const args of [['type', '--WORKSPACE', '..', file, '1', '5'], ['calls', '--BINDINGS', file]]) {
    const reply = spawnSync('bash', ['-O', 'nocasematch', dx, ...args], {env, cwd: app, encoding: 'utf8'})
    assert.equal(reply.status, 2, reply.stderr)
    assert.equal(reply.stdout, '')
    assert.match(reply.stderr, /^Usage: dx /)
  }
  const hint = 'Omit --compiler and unset DX_COMPILER to use the default compiler.\n'
  const mapped = 'The selected compiler returned an incompatible mapped build response. ' + hint
  assert.equal(invoke(['build', '--source-map', file, '-o', wasm], {selected, status: 1}), mapped)
  // A hosted run must never pass GNU flags to the system realpath on macOS.
  const probe = join(bin, 'realpath')
  if (process.platform === 'darwin') {
    writeFileSync(probe, '#!/bin/sh\necho unexpected-realpath >&2\nexit 1\n', {flag: 'wx', mode: 0o755})
  }
  try {
    assert.equal(invoke(['run', '--compiler', selected, '--source-map', file], {status: 1}), mapped)
  } finally {
    if (process.platform === 'darwin') rmSync(probe)
  }
  writeFileSync(join(root, 'lib.dx'), '(library "sample")', {flag: 'wx'})
  assert.equal(invoke(['fetch', root], {selected, status: 1}),
    'The selected compiler returned an incompatible fetch plan response. ' + hint)
  assert.equal(existsSync(join(root, '_build')), false)
  for (const path of [wasm, wasm + '.map', lock]) assert.equal(readFileSync(path, 'utf8'), 'original')
}

function checkDataImports() {
  const root = mkdtempSync(join(work, 'settings '))
  const entry = join(root, 'client.dx')
  const file = join(root, 'site 🌱.json')
  writeFileSync(entry, '(import "site 🌱.json" :as cfg)\n(export/fn port [] i32/T (cfg/port))', {flag: 'wx'})
  writeFileSync(file, '{\r\n  "port": null\r\n}', {flag: 'wx'})
  const diagnostic = file + ':2:11: expected a string, boolean, signed 32-bit integer, finite f64/T number, nonempty object or nonempty array'
  assert.equal(invoke(['check', file], {status: 1}), diagnostic + '\n')
  assert.equal(invoke(['type', entry, '2', '27'], {status: 1}), diagnostic + '\n')
  assert.equal(invoke(['check', entry], {status: 1}), diagnostic + '\n')
  const reply = invoke(['check', '--stdio', entry], {input: 'check\n'})
  assert.deepEqual(JSON.parse(reply), {ok: false, diagnostic})

  const data = '{"label":"🌱", "p\\u006frt": 4242}'
  writeFileSync(file, data)
  assert.equal(invoke(['definition', entry, '2', '27']), file + ':1:15\n')
  assert.equal(invoke(['definition', file, '1', '18']), file + ':1:15\n')
  assert.equal(invoke(['type', file, '1', '18']), '(-> i32/T)\n')
  const input = [
    'type --with-definition --select (atom port)',
    'check-source ' + JSON.stringify('{"port":[{"xs":[1]},{"\\u0078s":[]}]}') + ' type --with-definition --select (atom xs)',
    'check-source ' + JSON.stringify('{"port":{"xs":[0.5,1e2]}}') + ' type --with-definition --select (atom xs)',
    'check-source ' + JSON.stringify('{"port":{"xs":[0.5,1]}}'),
    'check-source ' + JSON.stringify('{"port":1E2}') + ' type --with-definition --select (atom port)',
    'check-source ' + JSON.stringify('{"port":1e309}'),
    'check-source ' + JSON.stringify('{"port":true}') + ' type 1 3',
    'check-source ' + JSON.stringify('{"port":true}') + ' type --select (atom port)',
    'check-source ' + JSON.stringify('{"port":[1,2]}') + ' type --select (atom port)',
    'check-source ' + JSON.stringify('{"port":{"\\u0078":80}}') + ' type --with-definition --select (atom x)',
    'check-source ' + JSON.stringify('{"port":{"x":false}}') + ' type --select (atom port)',
    'check-source ' + JSON.stringify('{"port":{"x":0,"\\u0078":1}}'),
    'check-source ' + JSON.stringify('{"port":[{"x":1},{"x":true}]}'),
    'check-source ' + JSON.stringify('{"port":[{"x":1},{"\\u0078":2}]}') + ' type --with-definition --select (atom x)',
    'check-source ' + JSON.stringify('{"port":["🍋", true]}'),
    'check-source ' + JSON.stringify('{\r\n  "port": null\r\n}'),
    'references --select (atom port)',
    'type 1 18',
  ].join('\n') + '\n'
  const session = invoke(['check', '--stdio', file], {input})
  assert.deepEqual(session.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, matches: [{start: 15, end: 26, type: '(-> i32/T)', definition: file + ':1:15'}]},
    {ok: true, matches: [
      {start: 10, end: 14, type: '(immutable-array/T i32/T)', definition: file + ':1:11'},
      {start: 21, end: 30, type: '(immutable-array/T i32/T)', definition: file + ':1:11'},
    ]},
    {ok: true, matches: [{start: 9, end: 13, type: '(immutable-array/T f64/T)', definition: file + ':1:10'}]},
    {ok: false, diagnostic: file + ':1:20: expected f64/T to match the first JSON array element'},
    {ok: true, matches: [{start: 1, end: 7, type: '(-> f64/T)', definition: file + ':1:2'}]},
    {ok: false, diagnostic: file + ':1:9: expected a finite f64/T JSON number'},
    {ok: true, type: '(-> bool/T)'},
    {ok: true, matches: [{start: 1, end: 7, type: '(-> bool/T)'}]},
    {ok: true, matches: [{start: 1, end: 7, type: '(-> (immutable-array/T i32/T))'}]},
    {ok: true, matches: [{start: 9, end: 17, type: 'i32/T', definition: file + ':1:10'}]},
    {ok: true, matches: [{start: 1, end: 7, type: '(-> Record-port)'}]},
    {ok: false, diagnostic: file + ':1:16: duplicate JSON record field "x"'},
    {ok: false, diagnostic: file + ':1:23: expected i32/T for JSON row field "x"'},
    {ok: true, matches: [
      {start: 10, end: 13, type: 'i32/T', definition: file + ':1:11'},
      {start: 18, end: 26, type: 'i32/T', definition: file + ':1:11'},
    ]},
    {ok: false, diagnostic: file + ':1:15: expected text/T to match the first JSON array element'},
    {ok: false, diagnostic},
    {ok: true, matches: [{start: 15, end: 26, definition: file + ':1:15'}]},
    {ok: true, type: '(-> i32/T)'},
  ])
  const direct = join(root, 'data.wasm')
  const build = (...flags) => {
    invoke(['build', '--module', ...flags, '-o', direct])
    return new WebAssembly.Module(readFileSync(direct))
  }
  const settings = build(file)
  assert.deepEqual(WebAssembly.Module.imports(settings), [])
  assert.deepEqual(WebAssembly.Module.exports(settings).map(e => e.name), ['label', 'port'])
  assert.equal(new WebAssembly.Instance(settings).exports.port(), 4242)
  assert.deepEqual(WebAssembly.Module.exports(build(entry)).map(e => e.name), ['port'])
  assert.match(invoke(['build', file, '-o', direct], {status: 2}), /Expected a \.dx file/)
  writeFileSync(file, '{"zero":-0.0,"scale":1e2,"tie":9007199254740993.0,"tiny":5e-324}')
  const numbers = new WebAssembly.Instance(build(file)).exports
  assert.ok(Object.is(numbers.zero(), -0))
  assert.equal(numbers.scale(), 100)
  assert.equal(numbers.tie(), 9007199254740992)
  assert.equal(numbers.tiny(), Number.MIN_VALUE)
  writeFileSync(file, '{"array-0":[1,2],"enabled":true,"labels":["🍋"],"flags":[false]}')
  const arrays = build(file)
  assert.deepEqual(WebAssembly.Module.imports(arrays), [])
  assert.deepEqual(WebAssembly.Module.exports(arrays).map(e => e.name), ['array-0', 'enabled', 'labels', 'flags'])
  const getters = new WebAssembly.Instance(arrays).exports
  for (const name of ['array-0', 'labels', 'flags']) assert.equal(getters[name](), getters[name]())
  const records = '{"sites":[{"port":80},{"port":443}],"rows-0":42,"server":{"p\\u006frt":443},"spare":{"port":80}}'
  writeFileSync(file, records)
  const refs = [
    {start: 11, end: 17, definition: file + ':1:12'},
    {start: 23, end: 29, definition: file + ':1:12'},
  ]
  assert.deepEqual(JSON.parse(invoke(['references', file, '1', '27'])), refs)
  assert.equal(invoke(['definition', file, '--offset', '23']), file + ':1:12\n')
  const rows = build(file)
  assert.deepEqual(WebAssembly.Module.imports(rows), [])
  assert.deepEqual(WebAssembly.Module.exports(rows).map(e => e.name), ['sites', 'rows-0', 'server', 'spare'])
  const first = new WebAssembly.Instance(rows).exports
  assert.equal(first['rows-0'](), 42)
  assert.equal(first.sites(), first.sites())
  assert.notEqual(first.sites(), new WebAssembly.Instance(rows).exports.sites())
  assert.equal(first.server(), first.server())
  const consumer = join(root, 'read.dx')
  writeFileSync(consumer, [
    '(import "site 🌱.json" :as cfg)',
    '(export/fn read [(s cfg/Record-server)] i32/T (get s port))',
    '(export/fn last [(rows (immutable-array/T cfg/Row-sites))] i32/T (get (immutable-array/get rows 1) port))',
  ].join('\n'), {flag: 'wx'})
  const client = new WebAssembly.Instance(build(consumer)).exports
  assert.equal(client.read(first.server()), 443)
  assert.equal(client.last(first.sites()), 443)
  assert.throws(() => client.read(first.spare()), TypeError)
  const second = join(root, 'second.json')
  writeFileSync(second, records, {flag: 'wx'})
  const other = new WebAssembly.Instance(build(second)).exports
  assert.throws(() => client.read(other.server()), TypeError)
  assert.throws(() => client.last(other.sites()), TypeError)
  const changed = data.replace('4242', '4343')
  writeFileSync(file, changed)
  assert.equal(new WebAssembly.Instance(build(file)).exports.port(), 4343)
  writeFileSync(file, data)
  writeFileSync(entry, '\n(fn main [] unit/T (if (= (port) 4242) () (trap)))', {flag: 'a'})
  const binary = join(root, 'settings.wasm')
  invoke(['build', '--source-map', entry, '-o', binary])
  const mappedColumns = path => {
    const map = new SourceMap(JSON.parse(readFileSync(binary + '.map')))
    const columns = new Set()
    const site = encodeURIComponent(basename(path))
    const length = readFileSync(binary).length
    for (let i = 0; i < length; i++) {
      const {originalSource, originalColumn} = map.findEntry(0, i)
      if (originalSource === site) columns.add(originalColumn)
    }
    return columns
  }
  assert.deepEqual(mappedColumns(file), new Set([data.indexOf('4242')]))

  const csv = join(root, 'labels.csv')
  const table = 'note,"code"\r\n🍋,0012\r\n'
  const header = csv + ':1:6'
  const type = '(-> (immutable-array/T text/T))'
  writeFileSync(csv, table, {flag: 'wx'})
  const requests = [
    'type --with-definition --select (atom code)',
    'check-source ' + JSON.stringify('id\n12') + ' type --select (atom id)',
    'check-source ' + JSON.stringify('a,b\r\n🍋\r\n'),
    'references --select (atom code)',
  ].join('\n') + '\n'
  const replies = invoke(['check', '--stdio', csv], {input: requests})
  assert.deepEqual(replies.trimEnd().split('\n').map(line => JSON.parse(line)), [
    {ok: true, matches: [{start: 5, end: 11, type, definition: header}]},
    {ok: true, matches: [{start: 0, end: 2, type}]},
    {ok: false, diagnostic: csv + ':2:2: expected 2 CSV fields, got 1'},
    {ok: true, matches: [{start: 5, end: 11, definition: header}]},
  ])
  const columns = build(csv)
  assert.deepEqual(WebAssembly.Module.imports(columns), [])
  assert.deepEqual(WebAssembly.Module.exports(columns).map(e => e.name), ['note', 'code'])
  const fruit = new WebAssembly.Instance(columns).exports
  assert.equal(fruit.code(), fruit.code())
  assert.notEqual(fruit.code(), fruit.note())
  assert.match(invoke(['build', csv, '-o', direct], {status: 2}), /Expected a \.dx file/)
  writeFileSync(entry, '(import "labels.csv" :as data) (import std/text)\n' +
    '(export/fn first [] bool/T (text/= (immutable-array/get (data/code) 0) "0012"))\n' +
    '(fn main [] unit/T (if (first) () (trap)))')
  assert.equal(invoke(['definition', entry, '2', '58']), header + '\n')
  assert.equal(new WebAssembly.Instance(build(entry)).exports.first(), 1)
  const kept = readFileSync(direct)
  invoke(['build', '--source-map', entry, '-o', binary])
  assert.deepEqual(mappedColumns(csv), new Set([table.indexOf('"code"')]))
  writeFileSync(csv, 'code,label\r\n🍋\r\n')
  const malformed = csv + ':2:2: expected 2 CSV fields, got 1'
  assert.equal(invoke(['check', entry], {status: 1}), malformed + '\n')
  assert.deepEqual(JSON.parse(invoke(['check', '--stdio', entry], {input: 'check\n'})), {ok: false, diagnostic: malformed})
  writeFileSync(csv, 'code\n0012\n')
  build(entry)
  assert.deepEqual(readFileSync(direct), kept)
  writeFileSync(csv, 'code\n0021\n')
  assert.equal(new WebAssembly.Instance(build(entry)).exports.first(), 0)
}

async function checkCommands(split = false) {
  prepareApplication()
  invoke(['check', 'main.dx'])
  invoke(['build', 'main.dx'])
  assert.ok(WebAssembly.validate(readFileSync(join(app, 'main.wasm'))))
  checkCommandCache()
  checkWarmInputs('run')
  checkWarmInputs('check')
  checkWarmBuild()
  checkScriptEdits()
  await checkTransitiveCache()
  checkDataImports()
  checkCompilerReplies()
  if (focus === '--cache') {
    console.log('Standalone launcher cache checks passed')
    return
  }
  if (!split) checkRecovery()
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  if (!split) checkHostPrograms()
  checkInstalledCommands()
}

function checkRecovery() {
  const originalSource = '(export/fn answer [] i32/T 42)\n(export/fn other [] i32/T 7)\n'
  write('original.dx', originalSource)
  invoke(['build', '--module', 'original.dx', '-o', 'answer.wasm'], {selected: ''})
  write('unused.dx', '(import std/map)\n(import std/path)\n' + originalSource)
  invoke(['build', '--module', 'unused.dx', '-o', 'unused.wasm'], {selected: ''})
  assert.deepEqual(readFileSync(join(app, 'unused.wasm')), readFileSync(join(app, 'answer.wasm')))
  const originalModule = new WebAssembly.Module(readFileSync(join(app, 'answer.wasm')))
  assert.equal(new WebAssembly.Instance(originalModule).exports.answer(), 42)
  assert.match(invoke(['recover', '--help']).replaceAll('\n    ', ' '), /^Usage: dx recover .*FILE\.wat.*\n.*\n.*wasm-tools/)
  write('answer.wat', '(module (func (export "answer") (result i32) i32.const 42))')
  for (const args of [['answer.wat'], ['--wat', '-']]) {
    assert.equal(invoke(['recover', ...args], {status: 1, input: '(module)'}), 'Recovering WAT requires wasm-tools on PATH.\n')
  }
  for (const args of [['--wat'], ['--unknown'], ['--wat', '--bad']]) {
    assert.match(invoke(['recover', ...args], {status: 2}), /^Usage: dx recover /)
  }
  assert.match(invoke(['recover'], {status: 2}), /^Usage: dx recover /)
  assert.match(invoke(['recover', '--compiler'], {status: 2}), /requires FILE.wasm/)
  const recovered = invoke(['recover', '--compiler', compiler, 'answer.wasm', 'answer'],
    {selected: join(app, 'dx.wasm')})
  assert.match(recovered, /\(export "answer" /)
  assert.equal(invoke(['recover', 'answer.wasm', 'answer'], {selected: ''}), recovered)
  assert.doesNotMatch(recovered, /\(export "other" /)
  checkWarmRecovery(recovered)
  const whole = invoke(['recover', 'answer.wasm'])
  assert.match(whole, /\(export "answer" /)
  assert.match(whole, /\(export "other" /)
  assert.equal(invoke(['recover', 'answer.wasm', 'answer', 'missing'], {status: 1}), 'unknown export missing\n')
  // This distribution has no assembler on PATH.
  write('-', 'untouched')
  const bytes = execFileSync(dx, ['build', '--module', 'original.dx', '-o', '-'], {cwd: app, env})
  assert.deepEqual(bytes, readFileSync(join(app, 'answer.wasm')))
  {
    const stdin = ['build', '--module', '-']
    const local = '(import original) (export/fn answer [] i32/T (original/answer))'
    assert.match(invoke(stdin, {input: local, status: 1}), /^<stdin>:1:1: original\.dx: not found/)
    const granted = execFileSync(dx, ['build', '--workspace', '.', '--module', '-'], {cwd: app, env, input: local})
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(granted)).exports.answer(), 42)
    const streamedSource = '(import std/array) (export/fn size [] i32/T (array/length (array/literal i32/T 1 2)))'
    invoke(['build', '--compiler', compiler, '--module', '-', '-o', 'stream.wasm'], {input: streamedSource, selected: 'invalid'})
    const streamed = readFileSync(join(app, 'stream.wasm'))
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(streamed)).exports.size(), 2)
    assert.match(invoke([...stdin, '-o', 'stream.wasm'], {input: '\n(export/fn bad [] i32/T true)', status: 1}), /^<stdin>:2:\d+:/)
    assert.deepEqual(readFileSync(join(app, 'stream.wasm')), streamed)
    assert.match(invoke(stdin, {input: Buffer.from([255]), status: 1}), /^<stdin>: invalid UTF-8 at byte 0/)
    assert.match(invoke(['build', '--module', '--stdio', '-'], {status: 2}), /cannot share stdin/)

    const command = ['build', '-']
    const main = '(fn main [] unit/T ())'
    const bare = execFileSync(dx, command, {cwd: app, env, input: main})
    assert.deepEqual(WebAssembly.Module.exports(new WebAssembly.Module(bare)), [{name: '_start', kind: 'function'}])
    // An unused host import must not add a command dependency.
    assert.deepEqual(execFileSync(dx, [...command, '-o', '-'], {cwd: app, env, input: '(import std/cli) ' + main}), bare)
    const imported = '(import original) (fn main [] unit/T (if (= (original/answer) 42) () (trap)))'
    assert.match(invoke(command, {input: imported, status: 1}), /^<stdin>:1:1: original\.dx: not found/)
    invoke(['build', '--workspace', '.', '-', '-o', 'imported.wasm'], {input: imported})
    const importedCommand = readFileSync(join(app, 'imported.wasm'))
    new WebAssembly.Instance(new WebAssembly.Module(importedCommand)).exports._start()
    assert.match(invoke([...command, '-o', 'imported.wasm'], {input: streamedSource, status: 1}), /unknown function main/)
    assert.deepEqual(readFileSync(join(app, 'imported.wasm')), importedCommand)
    assert.match(invoke(command, {input: '', status: 1}), /<stdin>: empty source stream/)
    assert.match(invoke(command, {input: Buffer.from([255]), status: 1}), /<stdin>: invalid UTF-8 at byte 0/)
    assert.match(invoke(['build', '--stdio', '-'], {status: 2}), /cannot share stdin/)
    assert.match(invoke([...command, '--source-map', '-o', 'map.wasm'], {status: 2}), /require a source file/)
    assert.match(invoke([...command, '--format', 'native'], {status: 2}), /Standard output requires/)

    const check = ['check', '-']
    assert.equal(invoke(check, {input: streamedSource}), '')
    assert.match(invoke(check, {input: local, status: 1}), /^<stdin>:1:1: original\.dx: not found/)
    assert.equal(invoke(['check', '--workspace', '.', '-'], {input: local}), '')
    assert.match(invoke(['check', '--stdio', '-'], {status: 2}), /cannot share stdin/)
    assert.match(invoke(check, {input: '', status: 1}), /<stdin>: empty source stream/)
    assert.match(invoke(check, {input: Buffer.from([255]), status: 1}), /<stdin>: invalid UTF-8 at byte 0/)
    assert.match(invoke(check, {input: '\n(export/fn bad [] i32/T true)', status: 1}), /^<stdin>:2:\d+:/)

    const broken = join(checkout, 'std/stream-error.dx')
    writeFileSync(broken, '(', {flag: 'wx'})
    assert.equal(invoke(check, {input: '(import std/stream-error)', status: 1}),
      broken + ':1:1: unclosed delimiter, expected )\n')
    rmSync(broken)

    const input = '(fn root [(x i32/T)] i32/T (+ x 1))\n'
    const location = '<stdin>:1:12'
    assert.equal(invoke(['type', '-', '1', '5'], {input}), '(-> i32/T i32/T)\n')
    assert.deepEqual(JSON.parse(invoke(['definition', '-', '--offsets', '11', '30'], {input})), [location, location])
    const details = {type: 'i32/T', definition: location}
    assert.deepEqual(JSON.parse(invoke(['type', '--with-definition', '-', '--offsets', '30', '0', '11'], {input})),
      [details, {type: null, definition: null}, details])
    assert.deepEqual(JSON.parse(invoke(['type', '--with-definition', '-', '--select', '(atom x)'], {input})),
      [{start: 11, end: 12, ...details}, {start: 30, end: 31, ...details}])
    assert.deepEqual(JSON.parse(invoke(['references', '-', '1', '31'], {input})), [
      {start: 11, end: 12, definition: location}, {start: 30, end: 31, definition: location}
    ])
    assert.equal(invoke(['effects', '-', 'root'], {input}), '(effects)\n')
    assert.match(invoke(['bindings', '-'], {input}), /\(file "<stdin>"/)
    assert.match(invoke(['calls', '--bindings', '-'], {input}), /\(file 0 "<stdin>"/)
    const edited = invoke(['rename', '-', '--select', '(inside (form +) (atom x))', 'amount'], {input})
    assert.equal(edited, input.replaceAll('x', 'amount'))
    assert.equal(invoke(check, {input: edited}), '')
    assert.match(invoke(['rename', '-', '1', '9', 'y'], {
      input: '(fn f [(x i32/T)] i32/T (let y 2 (+ x y)))', status: 1
    }), /<stdin>:.*would change the binding/)
  }
  assert.equal(readFileSync(join(app, '-'), 'utf8'), 'untouched')
  assert.equal(invoke(['recover', '-'], {input: bytes}), whole)
  assert.equal(invoke(['recover', '-', 'answer'], {input: bytes}), recovered)
  assert.equal(invoke(['recover', '-', 'missing'], {input: bytes, status: 1}), 'unknown export missing\n')
  assert.equal(invoke(['recover', '-'], {input: '(module)', status: 1}), 'invalid Wasm magic at byte 0\n')
  assert.equal(invoke(['recover', '-'], {input: '', status: 1}), 'unexpected end of Wasm input at byte 0\n')
  for (const args of [['--stdio', 'main.dx'], ['main.dx', '--source-map'], ['main.dx', '--format', 'native']]) {
    assert.match(invoke(['build', ...args, '-o', '-'], {status: 2}), /Standard output requires/)
  }
  write('recovered.dx', recovered)
  invoke(['build', '--compiler', compiler, '--module', 'recovered.dx'])
  const rebuilt = readFileSync(join(app, 'recovered.wasm'))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports.answer(), 42)
  assert.match(invoke(['recover', 'answer.wasm'], {status: 2, selected: 'dx.wasm'}), /absolute path/)
}

function checkSessionBuild(name) {
  const output = name + '-session.wasm'
  const built = invoke(['build', '--stdio', name + '.dx', '-o', output], {input: 'build\n'})
  assert.deepEqual(JSON.parse(built), {ok: true})
  assert.deepEqual(readFileSync(join(app, output)), readFileSync(join(app, name + '.wasm')))
}

function checkHostPrograms() {
  // Wasmtime needs the WASI memory even if no dX instruction accesses it.
  write('exit-only.dx', '(import std/cli) (fn main [] unit/T (cli/exit 42))')
  assert.equal(invoke(['run', 'exit-only.dx'], {status: 42}), '')
  write('no-host.dx', '(import std/cli) (fn main [] unit/T (if false (cli/exit 1) ()))')
  invoke(['build', 'no-host.dx'])
  const noHost = new WebAssembly.Module(readFileSync(join(app, 'no-host.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(noHost), [])
  assert.deepEqual(WebAssembly.Module.exports(noHost), [{name: '_start', kind: 'function'}])
  write('continuation.dx', `(fn add [(x i32/T) (y i32/T)] i32/T (+ x y))
(fn main [] unit/T
  (let job (cont/bind (cont/new (ref/func add)) 40)
    (if (= (cont/resume job 2) 42) () (trap))))`)
  // Wasmtime 48 disables stack switching on ARM64, so validate continuations with wasm-tools.
  if (process.arch === 'arm64') linkTool('wasm-tools')
  invoke(['build', 'continuation.dx'])
  checkSessionBuild('continuation')
  if (process.arch === 'arm64') {
    assert.match(invoke(['run', 'continuation.dx'], {status: 1}), /stack switching is disabled/)
    rmSync(join(bin, 'wasm-tools'))
  } else {
    assert.equal(invoke(['run', 'continuation.dx']), '')
  }
  const wide = `(import std/pair)
(import std/i64 :as n)
(fn main [] unit/T
  (let product (n/mul-wide-unsigned (n/literal "-1") (n/literal "2"))
    (if (n/= (get product second) (n/literal "1")) () (trap))))`
  write('wide.dx', wide)
  invoke(['build', 'wide.dx'])
  assert.equal(invoke(['run', 'wide.dx']), '')
  checkSessionBuild('wide')
  write('wide-clock.dx', '(import std/clock)\n' + wide.replace('() (trap)', '(do (clock/now) ()) (trap)'))
  assert.match(invoke(['run', 'wide-clock.dx'], {status: 1}), /requires --allow-clock/)
  write('pages.dx', `(export/memory heap i32/T 1 2 :page-size 1)
(fn main [] unit/T
  (do
    (if (= 1 (memory/grow heap 1)) () (trap))
    (memory/store-byte heap 1 42)
    (if (= 42 (memory/load-byte heap 1)) () (trap))))`)
  assert.equal(invoke(['run', 'pages.dx']), '')
  write('large.dx', `(import std/i64 :as word)
(export/memory heap word/T 1 2 :shared)
(fn main [] unit/T
  (let address (word/literal "0")
    (do
      (memory/atomic-store-i32 heap address 42)
      (if (= 42 (memory/atomic-load-i32 heap address)) () (trap)))))`)
  assert.equal(invoke(['run', 'large.dx']), '')
  // The fallback must see the clock after a ten-byte memory64 limit and a custom page size.
  write('page-clock.dx', `(export/import/memory heap "env" "bytes" i64/T 0 (i64/literal "-1") :page-size 1)
(export/import/table slots "env" "slots" funcref 0 2)
(export/import/global seed "env" "seed" i32/T)
(export/import/tag signal "env" "signal" [])
(export/import/fn now "wasi:clocks/monotonic-clock@0.2.0" "now" [] i64/T)
(fn main [] unit/T (do (now) ()))`)
  invoke(['build', 'page-clock.dx'])
  assert.match(invoke(['run', 'page-clock.dx'], {status: 1}), /requires --allow-clock/)
}

function checkInstalledCommands() {
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  // A warm run needs no compiler process, but it must check the compiler and every source.
  const engine = join(bin, 'wasmtime')
  const wasmtime = realpathSync(engine)
  rmSync(engine)
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  assert.match(invoke(['test', '--list']), /answer\.test\.dx:3:/)
  assert.match(invoke(['test'], {selected: join(app, 'dx.wasm'), status: 1}), /wasmtime/)
  symlinkSync(wasmtime, engine)
  const standard = join(checkout, 'std/bool.dx')
  const original = readFileSync(standard)
  writeFileSync(standard, original + '\n(')
  assert.match(invoke(['test'], {status: 1}), /bool\.dx/)
  writeFileSync(standard, original)
  write('lib.dx', '(library "invalid" (unknown))')
  assert.match(invoke(['test'], {status: 1}), /lib\.dx/)
  writeFileSync(join(app, 'lib.dx'), '(library "sample")')
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  rmSync(engine)
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  symlinkSync(wasmtime, engine)
  rmSync(join(app, 'lib.dx'))
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  const dependency = join(app, 'answer.dx')
  const outside = join(work, 'outside.dx')
  cpSync(dependency, outside, {errorOnExist: true, force: false})
  rmSync(dependency)
  symlinkSync(outside, dependency)
  assert.match(invoke(['test'], {status: 1}), /answer\.dx/)
  rmSync(dependency)
  cpSync(outside, dependency, {errorOnExist: true, force: false})
  assert.equal(invoke(['type', 'main.dx', '3', '34']), '(-> i32/T)\n')
  assert.equal(invoke(['definition', 'main.dx', '3', '34']), join(app, 'answer.dx') + ':1:12\n')
  assert.equal(invoke(['search', '-l', 'answer/get', 'main.dx']), 'main.dx\n')
  assert.match(invoke(['select', '(form export/fn get)', 'answer.dx']), /answer.dx:1:1: \(export\/fn get/)
  write('broken.dx', '(export/fn value [] i32/T 1\n')
  assert.equal(invoke(['fix', 'broken.dx']), '(export/fn value [] i32/T 1)\n')
  assert.equal(invoke(['locate', '0'], {input: '{"version":3,"sources":["answer.dx"],"mappings":"AAAA"}'}), 'answer.dx:1:1\n')

  const local = join(checkout, 'lib/dx.wasm')
  assert.deepEqual(readFileSync(local), readFileSync(compiler))
  const auto = {selected: ''}
  invoke(['check', 'main.dx'], auto)
  assert.equal(invoke(['run', 'main.dx'], auto), '42\n')
  assert.equal(invoke(['type', 'main.dx', '3', '34'], auto), '(-> i32/T)\n')
  assert.equal(invoke(['definition', 'main.dx', '3', '34'], auto), join(app, 'answer.dx') + ':1:12\n')
  assert.equal(invoke(['search', '-l', 'answer/get', 'main.dx'], auto), 'main.dx\n')
  // Preserve the host's replacement of a malformed argument before Wasmtime sees it.
  if (process.platform === 'linux' || process.platform === 'darwin') {
    const raw = spawnSync('bash', ['-c', String.raw`exec "$1" search -i $'\377' -`, 'bash', dx],
      {cwd: app, env: {...env, DX_COMPILER: '', LC_ALL: 'C'}, input: '�', encoding: 'utf8'})
    assert.equal(raw.status, 0, raw.stderr)
    assert.equal(raw.stderr, '')
    assert.equal(raw.stdout, '-:1:�\n')
  }
  assert.match(invoke(['select', '(form export/fn get)', 'answer.dx'], auto), /answer.dx:1:1: \(export\/fn get/)
  // Supplying a compiler rebuilds the selector from the installed sources.
  const resident = ['select', '--stdio', '.', '--', 'answer.dx']
  const queries = '(atom 42)\n(remove (atom 42) :expect 1)\n'
  const replies = invoke(resident, {...auto, input: queries})
  assert.equal(invoke(resident, {selected: compiler, input: queries, cold: true}), replies)
  assert.equal(JSON.parse(replies.split('\n')[1]).matches[0].replacement, '')
  const individual = ['select', '--stdio', 'answer.dx']
  for (const tool of ['mkdir', 'mkfifo']) {
    if (!existsSync(join(bin, tool))) {
      const failed = invoke(individual, {...auto, status: 2, input: queries})
      assert.ok(failed.includes(tool), failed)
      assert.doesNotMatch(failed, /unbound variable/)
      linkTool(tool)
    }
  }
  assert.equal(invoke(individual, {...auto, input: queries}), replies)
  assert.equal(invoke(individual, {selected: compiler, input: queries, cold: true}), replies)
  const scope = '(inside (file "answer.dx") (atom 42))'
  const repeated = ['select', '--stdio', '.', '.']
  const inputRows = scope + '\n'
  const listed = invoke(repeated, {...auto, input: inputRows})
  assert.equal(invoke(repeated, {selected: compiler, input: inputRows, cold: true}), listed)
  assert.deepEqual(JSON.parse(listed).matches.map(hit => hit.path), ['answer.dx', 'answer.dx'])
  assert.equal(invoke(['select', '--source', '(replace ' + scope + ' (+ 1  41))', 'answer.dx'], auto),
    '(export/fn get [] i32/T (+ 1  41))\n')
  // Comments and file scopes share the regular dX request parser.
  const stream = {...auto, input: '(x)'}
  assert.equal(invoke(['select', '; edit\n  (replace (atom x) y)', '-'], stream), '-:1:2: x => y\n')
  assert.equal(invoke(['select', '--forms', '(inside (file "-") (atom x))', '-'], stream), 'x\n')
  assert.equal(invoke(['select', '--check', '--source', '(replace (atom 1) 2)', '-'],
    {...auto, input: '(export/fn main [] i32/T 1)'}), '(export/fn main [] i32/T 2)')
  const missing = join(work, 'missing.wasm')
  assert.match(invoke(['select', '--compiler', missing, '(atom x)', '-'], {...stream, status: 2}), /missing\.wasm/)
  invoke(['check', '--compiler', compiler, 'main.dx'], {selected: missing})
  assert.match(invoke(['check', 'main.dx'], {selected: missing, status: 2}), /DX_COMPILER/)
  assert.match(invoke(['check', 'main.dx'], {selected: 'dx.wasm', status: 2}), /absolute path/)
  assert.match(invoke(['check', '--compiler', missing, 'main.dx'], {status: 2}), /--compiler/)
  for (const mode of ['fix', 'fmt']) {
    assert.match(invoke([mode, '--compiler', missing, '-'], {status: 1, input: '()'}), /missing\.wasm/)
  }
  writeFileSync(local, 'broken local compiler')
  invoke(['check', 'main.dx'])
  invoke(['check', '--compiler', compiler, 'main.dx'], auto)
  assert.match(invoke(['check', 'main.dx'], {...auto, status: 1}), /wasmtime|wasm|module/i)
  writeFileSync(local, readFileSync(compiler))
  invoke(['check', 'main.dx'], auto)
  // Resident builds should never load the test or evaluation launcher.
  const deferred = ['test-command.sh', 'eval-command.sh'].map(name => join(checkout, 'tools', name))
  for (const path of deferred) renameSync(path, path + '.saved')
  try {
    checkSessionBuild('main')
  } finally {
    for (const path of deferred) renameSync(path + '.saved', path)
  }
  assert.match(invoke(['build', 'main.dx', '--format', 'wat'], {status: 1}), /requires wasm-tools/)
  const body = '    (do flag "🙂" (trap)))'
  write('fail.dx', ['(export/fn make [(flag bool/T)] (-> unit/T)', '  (lambda []', body + ')'].join('\r\n'))
  write('trap.dx', '(module/name "demo") (import fail) (fn main [] unit/T (let f (fail/make true) (f)))')
  invoke(['build', '--source-map', 'trap.dx', '-o', 'out #.wasm'])
  const mapped = readFileSync(join(app, 'out #.wasm'))
  const module = new WebAssembly.Module(mapped)
  assert.equal(WebAssembly.Module.customSections(module, 'name').length, 1)
  const [url] = WebAssembly.Module.customSections(module, 'sourceMappingURL')
  assert.equal(Buffer.from(url).subarray(1).toString(), 'out%20%23.wasm.map')
  const payload = JSON.parse(readFileSync(join(app, 'out #.wasm.map')))
  assert.equal(payload.file, 'out #.wasm')
  const trace = invoke(['run', '--source-map', 'trap.dx'], {status: 134})
  assert.match(trace, /demo!fail\/make\/lambda@\d+/)
  const offset = Number(/0: +(0x[0-9a-f]+) - /.exec(trace)[1])
  assert.equal(mapped[offset], 0)
  const map = new SourceMap(payload)
  const site = map.findEntry(0, offset)
  const column = body.indexOf('(trap)')
  assert.deepEqual([site.generatedColumn, site.originalSource, site.originalLine, site.originalColumn],
    [offset, 'fail.dx', 2, column])
  assert.equal(map.findEntry(0, offset + 1).originalColumn, body.indexOf('(do'))
  assert.ok(trace.includes('dX source locations\n  0: fail.dx:3:' + (column + 1) + '\n'), trace)
  write('another file.dx', '(export/fn other [] i32/T\n1)')
  const formatPaths = ['main.dx', 'another file.dx']
  assert.match(invoke(['fmt', '--compiler', missing, '--check', ...formatPaths], {status: 1}), /missing\.wasm/)
  assert.equal(invoke(['fmt', '--check', ...formatPaths], {status: 1, selected: missing}), 'another file.dx\n')
  invoke(['fmt', ...formatPaths], {selected: missing})
  assert.equal(readFileSync(join(app, 'another file.dx'), 'utf8'), '(export/fn other [] i32/T\n  1)')
  invoke(['fmt', '--check', ...formatPaths], {selected: missing})
  const guide = ['🪶', '~~~dx', '(test "bundle"', 'true)', '~~~'].join('\r\n')
  write('guide.md', guide)
  assert.match(invoke(['fmt', '--compiler', missing, 'guide.md'], {status: 1}), /missing\.wasm/)
  // The formatter needs only Bash and Wasmtime when the bundled preview is available.
  const minimal = mkdtempSync(join(work, 'format host '))
  symlinkSync(join(bin, 'bash'), join(minimal, 'bash'))
  const hostFormat = (...args) => spawnSync(dx, ['fmt', ...args], {
    cwd: app, encoding: 'utf8', input: '(f\nx)', env: {...env, PATH: minimal, DX_CACHE_DIR: join(minimal, 'cache')},
  })
  const noEngine = hostFormat('guide.md')
  assert.equal(noEngine.status, 1)
  assert.equal(noEngine.stderr, 'dx fmt requires Wasmtime.\n')
  assert.equal(readFileSync(join(app, 'guide.md'), 'utf8'), guide)
  symlinkSync(join(bin, 'wasmtime'), join(minimal, 'wasmtime'))
  const hostCheck = (...files) => hostFormat('--check', ...files)
  const preview = hostFormat('-')
  assert.equal(preview.status, 0, preview.stderr)
  assert.equal(preview.stdout, '(f\n  x)')
  assert.equal(hostCheck('another file.dx').status, 0)
  for (const [file, label] of [['-', '<stdin>'], ['guide.md', 'guide.md']]) {
    const result = hostCheck(file)
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.stderr, label + '\n')
  }
  write('layout.sexp', '(f\nx)')
  const form = hostCheck('layout.sexp')
  assert.equal(form.status, 1, form.stderr)
  assert.equal(form.stderr, 'layout.sexp\n')
  const mixed = hostCheck('another file.dx', 'guide.md')
  assert.equal(mixed.status, 1, mixed.stderr)
  assert.equal(mixed.stdout, '')
  assert.equal(mixed.stderr, 'guide.md\n')
  invoke(['fmt', 'guide.md'], {selected: missing})
  assert.equal(readFileSync(join(app, 'guide.md'), 'utf8'), guide.replace('true)', '  true)'))
  write('guide.dx', '; @example\n; ~~~dx\n; (test "doc" (valid))\n; ~~~\n(export/fn valid [] bool/T true)')
  assert.equal(invoke(['test', '--list', 'guide.md', 'guide.dx']), 'guide.md:4:3 bundle\nguide.dx:3:15 doc\n')

  assert.deepEqual(readdirSync(join(checkout, '_build')).sort(), ['dx-modules-v2', 'dx-standalone-v2', 'dx-tests-v4'])
}

function checkDependencies() {
  for (const tool of ['env', 'mkfifo', 'mkdir']) if (!existsSync(join(bin, tool))) linkTool(tool)
  const cache = join(checkout, '_build')
  const cached = readdirSync(cache).sort()
  const provider = join(work, 'provider')
  mkdirSync(provider)
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
    '-c', 'core.hooksPath=/dev/null', ...args], {cwd: provider, env, encoding: 'utf8'}).trim()
  git('init', '-q')
  write('../provider/lib.dx', '(library "numbers" (expose math))')
  write('../provider/math.dx', '(export/fn get [] i32/T 7)')
  git('add', '.')
  git('commit', '-qm', 'Library')
  const commit = git('rev-parse', 'HEAD')
  write('client.dx', '(import std/cli) (import n/math) (fn main [] unit/T (cli/println (math/get)))')
  write('lib.dx', '(library "app" (depend n (path "../provider")))')
  assert.equal(invoke(['run', '--workspace', '..', 'client.dx'], {selected: ''}), '7\n')
  writeFileSync(join(app, 'lib.dx'), '(library "app" (depend n (git "../provider" "' + commit + '")))')
  assert.match(invoke(['fetch']), new RegExp(commit))
  rmSync(provider, {recursive: true})
  assert.equal(JSON.parse(invoke(['deps', '--json'])).libraries[1].git.commit, commit)
  assert.equal(invoke(['run', 'client.dx']), '7\n')
  assert.deepEqual(readdirSync(cache).sort(), cached)
}

try {
  switch (workerData?.group) {
    case 'programs':
      prepareApplication()
      checkRecovery()
      checkHostPrograms()
      await checkPreviews()
      break
    case 'sessions': await checkSessions(); break
    case 'evaluation':
      prepareApplication()
      await checkOneShotEvaluation()
      break
    case 'direct': await checkDirect(); break
    case undefined: await checkLauncher(); break
    default: throw new Error('Unknown launcher group')
  }
} finally {
  if (!workerData) rmSync(work, {force: true, recursive: true})
}
