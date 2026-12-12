import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {foreignText} from './utf8.mjs'

export function checkCsv(compile, work) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/csv)
(import std/array)
(import std/iter)
(import std/result)
(type/alias Rows (iter/T (result/T csv/Row i64/T)))
(global (mut pulls) i32/T 0)
(fn openRows [(chunks (array/T text/T))] Rows
  (do (global/set pulls 0)
    (csv/rows (iter/map (iter/of-array chunks)
      (lambda [s] (do (global/set pulls (+ 1 (global/get pulls))) s))))))
(fn count [] i32/T (global/get pulls))
(fn pull [(rows Rows)] (Nullable csv/Row)
  (match (iter/next rows)
    ((Some (Ok fields)) (ref/nullable fields))
    ((Some (Err _)) (trap))
    ((None) (ref/null csv/Row))))
(fn error [(rows Rows)] i64/T
  (match (iter/next rows) ((Some (Err at)) at) (_ (trap))))
(fn size [(row csv/Row)] i32/T (array/length row))
(fn field [(row csv/Row) (i i32/T)] text/T (array/get row i))
(fn fields [(n i32/T)] (array/T text/T) (array/init n (lambda [_] "")))
(fn put [(xs (array/T text/T)) (i i32/T) (s text/T)] unit/T (array/set xs i s))
(fn write [(xs (array/T text/T))] text/T (csv/write-row xs))
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn unit [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))`))).exports
  const makeText = foreignText(work)
  function fields(row) {
    const values = api.fields(row.length)
    row.forEach((s, i) => api.put(values, i, makeText(s)))
    return values
  }
  const unpack = s => Array.from({length: api.length(s)}, (_, i) => String.fromCharCode(api.unit(s, i))).join('')
  const write = row => unpack(api.write(fields(row)))
  const values = ['', ' ', 'a', '🙂', ',', '"', 'a"b', '\r', '\n', '\r\n', 'a\0b', 'x,"y"\nz']
  const rows = [[], ...values.map(s => [s]), ...values.flatMap(a => values.map(b => [a, b])),
    ['', 'x', '', '"', ''], ['a'.repeat(80000) + '"', 'b'.repeat(80000)]]
  const encoded = rows.map(row => {
    const expected = row.map(s => /[,"\r\n]/.test(s) || (row.length === 1 && !s)
      ? '"' + s.replaceAll('"', '""') + '"' : s).join(',')
    const actual = write(row)
    assert.equal(actual, expected)
    return actual + '\r\n'
  }).join('')
  const decoded = execFileSync('python3', ['-c', `
import csv, io, json, sys
source = io.StringIO(sys.stdin.buffer.read().decode("utf-8"), newline="")
json.dump(list(csv.reader(source, strict=True)), sys.stdout)
`], {input: encoded})
  assert.deepEqual(JSON.parse(decoded), rows)

  function read(chunks, expected, error) {
    const cursor = api.openRows(fields(chunks))
    assert.equal(api.count(), 0)
    for (const row of expected) {
      const got = api.pull(cursor)
      assert.notEqual(got, null)
      assert.deepEqual(Array.from({length: api.size(got)}, (_, i) => unpack(api.field(got, i))), row)
    }
    if (error !== undefined) assert.equal(api.error(cursor), BigInt(error))
    assert.equal(api.pull(cursor), null)
    assert.equal(api.pull(cursor), null)
  }
  read([encoded], rows)
  read([], [])
  const cases = [
    ['', []], ['\r\n\n\r', [[], [], []]], ['a,b,', [['a','b','']]],
    ['""', [['']]], [',\r\n,', [['',''], ['','']]],
    ['🙂,"b\r\nc","d""e"\r\n"f"\rg', [['🙂', 'b\r\nc', 'd"e'], ['f'], ['g']]],
    ['a"b', [], 1], ['"x" ', [], 3], ['"x', [], 2],
    ['good\r\n🙂,"bad', [['good']], 13], ['"""', [], 3],
  ]
  for (const [input, expected, error] of cases) {
    for (let i = 0; i <= input.length; i++) {
      if (input.slice(0, i).isWellFormed()) read([input.slice(0, i), '', input.slice(i)], expected, error)
    }
    read([...input], expected, error)
  }
  read(['ok\n', 'x\ud800', '\udc00'], [['ok']], 4)
  read(['"a\udc00"'], [], 2)
  read(Array(20000).fill('a'), [['a'.repeat(20000)]])
  const cursor = api.openRows(fields(['first\r', '\nsecond\n', 'a"b', 'untouched']))
  assert.equal(unpack(api.field(api.pull(cursor), 0)), 'first')
  assert.equal(api.count(), 1)
  assert.equal(unpack(api.field(api.pull(cursor), 0)), 'second')
  assert.equal(api.count(), 2)
  assert.equal(api.error(cursor), 15n)
  assert.equal(api.pull(cursor), null)
  assert.equal(api.count(), 3)
}
