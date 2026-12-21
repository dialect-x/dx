import assert from 'node:assert/strict'

const errors = new Map([
  ['(with x {:a b :c}) (new {:true})', "1:26: expected a name after ':'"],
  ['🙂 :', "1:3: expected a name after ':'"],
  ['🙂 0x100000000', '1:3: hexadecimal literal exceeds 32 bits'],
  ['(foo [x)', '1:8: unexpected closing delimiter )'],
  ['(x', '1:1: unclosed delimiter, expected )'],
  ['}', '1:1: unexpected closing delimiter }'],
  ['"unterminated', '1:1: invalid string literal'],
  [String.raw`"\uD800"`, '1:2: invalid string literal'],
  [String.raw`"\q"`, '1:3: invalid string literal'],
  ['; comment\r\n🙂 (]', '2:4: unexpected closing delimiter ]'],
  ['x "🙂', '1:3: invalid string literal'],
  ['"a\\', '1:1: invalid string literal'],
  [';a\rfoo;🙂\n"\\q"', '3:3: invalid string literal'],
  ['(]"', '1:2: unexpected closing delimiter ]'],
  ['"x\n;"', '1:3: invalid string literal'],
])

/** Supplies source examples with exact expected reader diagnostics. */
export const malformedSources = [...errors.keys()]

function describe(token) {
  if (token.startsWith('"')) return 'text ' + JSON.parse(token)
  if (token.startsWith(':')) return 'keyword ' + token.slice(1)
  if (token === 'null') return 'null'
  if (token === 'true' || token === 'false') return 'boolean ' + token
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token) || /^0x[0-9a-fA-F]+$/.test(token)) {
    const bits = new DataView(new ArrayBuffer(8))
    bits.setFloat64(0, Number(token))
    return 'number ' + token + ' ' + bits.getBigInt64(0)
  }
  return 'symbol ' + token
}

/** Checks every source span and the correspondence between tree nodes and written occurrences. */
export function checkDocument(source, snapshot, tokens) {
  if (errors.has(source)) {
    assert.equal(snapshot, 'input:' + errors.get(source), source)
    return
  }
  assert.ok(Array.isArray(snapshot), String(snapshot))
  const [roots, written] = snapshot
  let offset = 0
  let index = 0
  function gap(end) {
    assert.ok(end >= offset && end <= source.length, 'unordered span at ' + offset)
    assert.match(source.slice(offset, end), /^(?:[,\p{White_Space}]|;[^\r\n]*)*$/u)
    offset = end
  }
  function visit([id, description, children], fieldContext = false) {
    const [, a, b] = /^(\d+)\/(\d+)\//.exec(description)
    const start = Number(a), end = Number(b)
    gap(start)
    assert.ok(end > start && end <= source.length, description)
    const token = source.slice(start, end)
    if ('([{'.includes(token[0])) {
      tokens?.push(['Open', start, start + 1])
      assert.equal(token.at(-1), {'(': ')', '[': ']', '{': '}'}[token[0]], description)
      assert.equal(description, `${start}/${end}/group ${token.charCodeAt(0)}`)
      offset++
      if (token[0] === '(') {
        const head = children[0]?.[1].split('/').slice(2).join('/')
        for (const [i, child] of children.entries()) {
          const constructor = head === 'symbol new' && (i === 1 || i === 2)
          visit(child, constructor || (head === 'symbol with' && i === 2))
        }
      } else {
        const fields = token[0] === '{' && fieldContext
        const head = token[0] === '[' ? 'symbol list' : fields ? 'keyword fields' : 'symbol map'
        assert.deepEqual(children[0], [undefined, `${start}/${start + 1}/${head}`, []])
        for (let i = 1; i < children.length; i++) {
          if (!fields || i % 2 === 0 || children[i][0] !== undefined) {
            visit(children[i])
            continue
          }
          // Each shorthand label expands to two symbols while the keyword remains in the written list.
          const [, at, stop, name] = /^(\d+)\/(\d+)\/keyword (.+)$/.exec(written[index++])
          gap(Number(at))
          assert.equal(source.slice(Number(at), Number(stop)), ':' + name)
          const symbol = [undefined, `${at}/${stop}/symbol ${name}`, []]
          assert.deepEqual(children[i], symbol)
          assert.deepEqual(children[++i], symbol)
          offset = Number(stop)
        }
      }
      gap(end - 1)
      tokens?.push(['Close', end - 1, end])
    } else {
      tokens?.push([token.startsWith('"') ? 'Quoted' : 'Atom', start, end])
      assert.equal(children.length, 0, description)
      assert.equal(description, `${start}/${end}/${describe(token)}`)
    }
    offset = end
    assert.equal(id, index, description)
    assert.equal(written[index++], description)
  }
  for (const root of roots) visit(root)
  gap(source.length)
  assert.equal(index, written.length)
  tokens?.push(['End', offset, offset])
}

/** Compares the reader's written spans and decoded values with the shared fixtures. */
export function checkReaderCorpora(scan, leaves, parse) {
  for (const {source, tokens} of scan) {
    const actual = []
    checkDocument(source, parse(source), actual)
    // The reader stops at the first diagnostic and emits no partial document.
    if (!errors.has(source)) assert.deepEqual(actual, tokens, source)
  }
  for (const {source, values} of leaves) {
    const result = parse(source)
    checkDocument(source, result)
    const expected = values.map(([kind, value]) => {
      if (kind === 'Number') return describe(value)
      if (kind === 'Null') return 'null'
      return (kind === 'Quoted' ? 'text' : kind.toLowerCase()) + ' ' + value
    })
    assert.deepEqual(result[1].map(form => form.replace(/^\d+\/\d+\//, '')), expected, source)
  }
}
