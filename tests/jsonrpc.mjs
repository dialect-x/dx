import assert from 'node:assert/strict'
import {foreignText} from './utf8.mjs'

export function checkJsonRpc(compile, work) {
  const mod = new WebAssembly.Module(compile(`
(import std/json)
(import std/jsonrpc :as rpc)
(import std/option)
(import std/result)
(import std/text)
(fn parse [(s text/T)] json/T
  (match (json/read s) ((Ok value) value) ((Err _) (trap))))
(fn read [(value json/T)] rpc/Request
  (match (rpc/read-request value) ((Ok r) r) ((Err _) (trap))))
(fn problem [(value json/T)] text/T
  (match (rpc/read-request value)
    ((Err (ExpectedObject)) "object")
    ((Err (InvalidVersion)) "version")
    ((Err (InvalidMethod)) "method")
    ((Err (InvalidParams)) "params")
    ((Err (InvalidId)) "id")
    ((Err (Duplicate name)) name)
    ((Ok _) (trap))))
(fn duplicate [(value json/T)] bool/T
  (match (rpc/read-request value) ((Err (Duplicate _)) true) (_ false)))
(fn notify [(r rpc/Request)] bool/T (rpc/is-notification r))
(fn position [(r rpc/Request)] i32/T
  (match (get r params)
    ((None) -1)
    ((Some (Positional xs)) (array/length xs))
    ((Some (Named xs)) (- -2 (array/length xs)))))
(fn write [(r rpc/Request)] text/T
  (match (rpc/write-request r) ((Ok s) s) ((Err _) (trap))))
(fn response [(value json/T)] rpc/Response
  (match (rpc/read-response value) ((Ok r) r) ((Err _) (trap))))
(fn encode [(r rpc/Response)] text/T
  (match (rpc/write-response r) ((Ok s) s) ((Err _) (trap))))
(fn rejection [(value json/T)] text/T
  (match (rpc/read-response value)
    ((Err (ExpectedObject)) "object")
    ((Err (InvalidVersion)) "version")
    ((Err (MissingId)) "missing id")
    ((Err (InvalidId)) "id")
    ((Err (MissingOutcome)) "missing outcome")
    ((Err (ConflictingOutcome)) "conflict")
    ((Err (InvalidError)) "error")
    ((Err (InvalidCode)) "code")
    ((Err (InvalidMessage)) "message")
    ((Err (Duplicate key)) (text/format "duplicate " key))
    ((Ok _) (trap))))
(struct Context [(index i32/T)])
(type/alias Pending (rpc/Pending Context))
(fn fresh [] Pending (rpc/pending))
(fn context [(i i32/T)] Context (new Context i))
(fn outstanding [(p Pending)] i32/T (rpc/pending-count p))
(fn track [(p Pending) (r rpc/Request) (c Context)] i32/T
  (match (rpc/track p r c)
    ((Ok _) 0)
    ((Err (Notification)) 1)
    ((Err (InvalidId)) 2)
    ((Err (DuplicateId)) 3)))
(fn malformed [(p Pending) (c Context)] i32/T
  (track p (new rpc/Request {method "bad" id (variant rpc/Id Number "01")}) c))
(fn unpack [(v (option/T Context))] (Nullable Context)
  (match v ((None) (ref/null Context)) ((Some c) (ref/nullable c))))
(fn complete [(p Pending) (r rpc/Response)] (Nullable Context)
  (unpack (rpc/complete p r)))
(fn cancel [(p Pending) (r rpc/Response)] (Nullable Context)
  (unpack (rpc/cancel p (get r id))))
(fn batch [(value json/T)] (array/T rpc/Response)
  (match (rpc/read-batch value) ((Ok rs) rs) ((Err _) (trap))))
(fn item [(rs (array/T rpc/Response)) (i i32/T)] rpc/Response (array/get rs i))
(fn invalid-at [(value json/T)] i32/T
  (match (rpc/read-batch value)
    ((Err (ExpectedArray)) -2)
    ((Err (EmptyBatch)) -1)
    ((Err (InvalidItem i (MissingId))) i)
    (_ (trap))))
(fn reply [(r rpc/Request) (outcome (result/T json/T rpc/Error))] (Nullable text/T)
  (match (rpc/reply r outcome)
    ((None) (ref/null text/T))
    ((Some response)
      (match (rpc/write-response response)
        ((Ok s) (ref/nullable s))
        ((Err _) (trap))))))
(fn success [(r rpc/Request) (value json/T)] (Nullable text/T)
  (reply r (variant result/T Ok value)))
(fn failure [(r rpc/Request) (include bool/T)] (Nullable text/T)
  (let data (if include (variant (option/T json/T) Some (variant json/T Null)) (variant (option/T json/T) None))
    (reply r (variant result/T Err (new rpc/Error -32601 "Method not found" data)))))
(global (mut calls) i32/T 0)
(fn count [] i32/T (global/get calls))
(fn handle [(s text/T)] (Nullable text/T)
  (do
    (global/set calls 0)
    (match (rpc/handle s
      (lambda [(r rpc/Request)] (result/T json/T rpc/Error)
        (do (global/set calls (+ 1 (global/get calls)))
          (variant result/T Ok (variant json/T String (get r method))))))
      ((Ok (Some reply)) (ref/nullable reply))
      ((Ok (None)) (ref/null text/T))
      ((Err _) (trap)))))
(fn cycle [(s text/T)] i32/T
  (let/* [(xs (array/literal json/T (variant json/T Null)))
    (value (variant json/T Array xs))]
    (do (array/set xs 0 value)
      (match (rpc/handle s (lambda [r] (variant (result/T json/T rpc/Error) Ok value)))
        ((Ok (None)) 0)
        ((Err (Cycle)) 1)
        (_ (trap))))))
(fn bad-number [(s text/T)] json/T
  (variant json/T Object (array/literal json/Member
    (new json/Member "jsonrpc" (variant json/T String "2.0"))
    (new json/Member "method" (variant json/T String "x"))
    (new json/Member "id" (variant json/T Number s)))))
(fn rejected [(s text/T)] bool/T
  (let r (new rpc/Request {method "x" id (variant rpc/Id Number s)})
    (match (rpc/write-request r) ((Err (InvalidNumber _)) true) (_ false))))
(fn size [(s text/T)] i32/T (text/code-unit-length s))
(fn unit [(s text/T) (index i32/T)] i32/T (text/code-unit-at s index))`))
  assert.deepEqual(WebAssembly.Module.imports(mod), [])
  const api = new WebAssembly.Instance(mod).exports
  const pack = foreignText(work)
  const unpack = s => Array.from({length: api.size(s)}, (_, i) => String.fromCharCode(api.unit(s, i))).join('')
  const parse = s => api.parse(pack(s))
  const header = '"jsonrpc":"2.0","id":null'
  const result = '"result":null'
  const error = '"code":-32601,"message":"not found"'
  const failure = '"error":{' + error + '}'
  for (const id of ['null', '""', '"🙂"', '"42"', '-0', '900719925474099312345', '-0.0500E+03']) {
    for (const outcome of [result, '"result":[false,{"code":1}]', failure,
      '"error":{' + error + ',"data":null}', '"error":{' + error + ',"data":{"why":true}}',
      '"error":{"code":-2147483648,"message":""}', '"error":{"code":2147483647,"message":"ok"}']) {
      const r = api.response(parse(`{${outcome},"id":${id},"ext":1,"jsonrpc":"2.0"}`))
      assert.equal(unpack(api.encode(r)), `{"jsonrpc":"2.0","id":${id},${outcome}}`)
    }
  }
  for (const [wire, reason] of [
    ['[]', 'object'], ['null', 'object'], ['{}', 'version'],
    ['{"jsonrpc":2,"id":null,"result":false}', 'version'],
    ['{"jsonrpc":"2.0","result":null}', 'missing id'],
    ...['true', '[]', '{}'].map(id => [`{"jsonrpc":"2.0","id":${id},${result}}`, 'id']),
    [`{${header}}`, 'missing outcome'], [`{${header},${result},${failure}}`, 'conflict'],
    [`{${header},${failure},${result}}`, 'conflict'], [`{${header},"error":null}`, 'error'],
    [`{${header},"error":{}}`, 'code'], [`{${header},"error":{"code":0}}`, 'message'],
    [`{${header},"error":{"code":0,"message":true}}`, 'message'],
    ...['"1"', 'null', 'false', '1.5', '1e3', '-2147483649', '2147483648'].map(code =>
      [`{${header},"error":{"code":${code},"message":"x"}}`, 'code']),
    [`{${header},"jsonrpc":"2.0",${result}}`, 'duplicate jsonrpc'],
    [`{${header},"\\u0069d":0,${result}}`, 'duplicate id'],
    [`{${header},${result},${result}}`, 'duplicate result'],
    [`{${header},${failure},${failure}}`, 'duplicate error'],
    [`{${header},"error":{${error},"code":0}}`, 'duplicate code'],
    [`{${header},"error":{${error},"message":""}}`, 'duplicate message'],
    [`{${header},"error":{${error},"data":null,"data":null}}`, 'duplicate data'],
  ]) assert.equal(unpack(api.rejection(parse(wire))), reason, wire)
  const base = '"jsonrpc":"2.0","method":"echo"'
  const pending = api.fresh()
  const other = api.fresh()
  const ids = ['"1"', '1', '1.0', '1e0', '-0', '0', 'null', '"null"', '9007199254740993',
    '"🙂"', ...Array.from({length: 100}, (_, i) => String(i + 10))]
  const contexts = ids.map((_, i) => api.context(i))
  const requestFor = id => api.read(parse(`{${base},"id":${id}}`))
  const responseFor = (id, field = result) => api.response(parse(`{"jsonrpc":"2.0","id":${id},${field}}`))
  assert.equal(api.track(pending, api.read(parse('{' + base + '}')), contexts[0]), 1)
  assert.equal(api.malformed(pending, contexts[0]), 2)
  assert.equal(api.outstanding(pending), 0)
  ids.forEach((id, i) => {
    assert.equal(api.track(pending, requestFor(id), contexts[i]), 0)
    assert.equal(api.track(pending, requestFor(id), api.context(-1)), 3)
    assert.equal(api.outstanding(pending), i + 1)
  })
  assert.equal(api.complete(pending, responseFor('9999')), null)
  assert.equal(api.complete(other, responseFor('1')), null)
  assert.equal(api.outstanding(pending), ids.length)
  for (let i = ids.length - 1; i >= 0; i--) {
    const response = responseFor(ids[i], i % 2 ? result : failure)
    const remove = i % 5 === 0 ? api.cancel : api.complete
    assert.equal(remove(pending, response), contexts[i])
    assert.equal(api.complete(pending, response), null)
    assert.equal(api.cancel(pending, response), null)
    assert.equal(api.outstanding(pending), i)
  }
  assert.equal(api.track(pending, requestFor('1'), contexts[1]), 0)
  assert.equal(api.complete(pending, responseFor('1')), contexts[1])
  const valid = '{"jsonrpc":"2.0","id":1,"result":null}'
  assert.equal(api['invalid-at'](parse(valid)), -2)
  assert.equal(api['invalid-at'](parse('[]')), -1)
  assert.equal(api['invalid-at'](parse(`[${valid},{"jsonrpc":"2.0","result":1},null]`)), 1)
  const batch = api.batch(parse(`[{"jsonrpc":"2.0","id":"1",${failure}},${valid}]`))
  assert.equal(api.track(pending, requestFor('1'), contexts[1]), 0)
  assert.equal(api.track(pending, requestFor('"1"'), contexts[0]), 0)
  assert.equal(api.complete(pending, api.item(batch, 0)), contexts[0])
  assert.equal(api.complete(pending, api.item(batch, 1)), contexts[1])
  assert.equal(api.outstanding(pending), 0)
  const notify = '{' + base + '}'
  const request = '{' + base + ',"id":1}'
  assert.equal(api.cycle(pack(request)), 1)
  assert.equal(api.cycle(pack(notify)), 0)
  assert.equal(api.cycle(pack(`[${notify},${request}]`)), 1)
  const response = {jsonrpc: '2.0', id: 1, result: 'echo'}
  const invalid = {jsonrpc: '2.0', id: null, error: {code: -32600, message: 'Invalid Request'}}
  for (const [input, calls, expected] of [
    ['{', 0, {jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}],
    ['[]', 0, invalid], ['null', 0, invalid], ['[[],null]', 0, [invalid, invalid]],
    [notify, 1, null], [request, 1, response],
    [`[${notify},${notify}]`, 2, null], [`[${notify},${request}]`, 2, [response]],
    [`[${request},5,${notify},{"jsonrpc":"2.0","id":null,"method":"other"}]`, 3,
      [response, invalid, {jsonrpc: '2.0', id: null, result: 'other'}]],
  ]) {
    const value = api.handle(pack(input))
    assert.equal(api.count(), calls)
    if (expected === null) assert.equal(value, null)
    else assert.deepEqual(JSON.parse(unpack(value)), expected)
  }
  for (const [params, shape] of [['', -1], [',"params":[]', 0], [',"params":[null,true]', 2],
    [',"params":{}', -2], [',"params":{"x":1,"X":[false]}', -4]]) {
    for (const id of [undefined, 'null', '""', '"🙂"', '"42"', '0', '-0', '9007199254740993', '-0.0500E+03', '1e999']) {
      const suffix = id === undefined ? '' : ',"id":' + id
      const input = '{"extension":true' + suffix + params + ',' + base + '}'
      const r = api.read(parse(input))
      assert.equal(api.notify(r), Number(id === undefined))
      assert.equal(api.position(r), shape)
      assert.equal(unpack(api.write(r)), '{' + base + params + suffix + '}')
    }
  }
  for (const id of [undefined, 'null', '"a"', '900719925474099312345', '-1.00E+9']) {
    const r = api.read(parse('{' + base + (id ? ',"id":' + id : '') + '}'))
    const prefix = '{"jsonrpc":"2.0","id":' + id
    for (const value of ['null', '{"answer":42}', 'false']) {
      const reply = api.success(r, parse(value))
      if (id === undefined) assert.equal(reply, null)
      else assert.equal(unpack(reply), prefix + ',"result":' + value + '}')
    }
    for (const data of [false, true]) {
      const reply = api.failure(r, data)
      if (id === undefined) assert.equal(reply, null)
      else assert.equal(unpack(reply), prefix + ',"error":{"code":-32601,"message":"Method not found"' +
        (data ? ',"data":null' : '') + '}}')
    }
  }
  for (const method of ['', 'Echo', 'rpc.extension', 'a"b\n🙂']) {
    const input = JSON.stringify({jsonrpc: '2.0', method})
    assert.equal(unpack(api.write(api.read(parse(input)))), input)
  }
  for (const [key, value] of [['jsonrpc','"2.0"'], ['method','"m"'], ['params','{}'], ['id','null']]) {
    const encoded = '\\u' + key.charCodeAt(0).toString(16).padStart(4, '0') + key.slice(1)
    const first = ['id','params'].includes(key) ? ',"' + key + '":' + value : ''
    const bad = parse('{' + base + first + ',"' + encoded + '":' + value + '}')
    assert.equal(api.duplicate(bad), 1)
    assert.equal(unpack(api.problem(bad)), key)
  }
  for (const [source, reason] of [
    ['[]', 'object'], ['null', 'object'], ['"x"', 'object'],
    ['{"method":"x"}', 'version'], ['{"jsonrpc":2,"method":"x"}', 'version'],
    ['{"jsonrpc":"2.1","method":"x"}', 'version'], ['{"jsonrpc":"2.0"}', 'method'],
    ['{"jsonrpc":"2.0","method":null}', 'method'],
    ...[null, 1, true, 'x'].map(v => ['{' + base + ',"params":' + JSON.stringify(v) + '}', 'params']),
    ...[true, false, [], {}].map(v => ['{' + base + ',"id":' + JSON.stringify(v) + '}', 'id']),
  ]) assert.equal(unpack(api.problem(parse(source))), reason, source)
  for (const raw of ['', '01', '1.', '+1', 'NaN', ' 1', '1 ']) {
    assert.equal(unpack(api.problem(api['bad-number'](pack(raw)))), 'id')
    assert.equal(api.rejected(pack(raw)), 1)
  }
}
