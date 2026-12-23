import {standaloneReader} from '../tools/reader.mjs'
import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {protocolLines} from '../tools/standalone-session.mjs'
import {chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {run, selectionSession} from '../tools/select.mjs'

const dir = mkdtempSync(join(tmpdir(), 'dx edit '))
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const path = join(dir, 'code.dx')
const flags = process.argv.slice(2)
const session = standaloneReader(flags[1])
const repair = source => session.repair('code.dx', source)
const read = () => readFileSync(path, 'utf8')
function command(...args) {
  if (['select', 'check', 'fix', 'fmt'].includes(args[0])) args.splice(1, 0, ...flags)
  return spawnSync(dx, args, {cwd: dir, encoding: 'utf8'})
}
function query(...args) {
  const rows = []
  const count = run(['--json', ...args, path], session, line => rows.push(JSON.parse(line)))
  assert.equal(count, rows.length)
  return rows
}
const spans = join(dir, 'select-span.wasm')
function compareSpans(...expressions) {
  const input = read()
  const ranges = new Set(session.form_ranges(path, input).map(([start, end]) => start + ':' + end))
  for (const expr of expressions) {
    const rows = query(expr)
    for (const {start, end, text} of rows) {
      assert.ok(ranges.has(start + ':' + end), expr)
      assert.equal(text, input.slice(start, end), expr)
    }
    const expected = rows.map(({start, end}) => start + ':' + end + '\n').join('')
    const result = spawnSync('wasmtime', ['run', '-W', 'gc=y,tail-call=y,function-references=y', spans, expr],
      {input, encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, expected, expr)
  }
}

function comparePatch(input, expr, expected) {
  writeFileSync(path, input)
  const apply = flags => {
    const rows = []
    run(['--json', ...flags, expr, path], session, line => rows.push(JSON.parse(line)))
    return rows
  }
  if (expected instanceof RegExp) {
    assert.throws(() => apply([]), expected)
    assert.throws(() => apply(['--write']), expected)
    assert.equal(read(), input)
    return
  }
  const preview = apply([])
  assert.equal(read(), input)
  const edited = preview.reduceRight((source, {start, end, replacement}) =>
    source.slice(0, start) + replacement + source.slice(end), input)
  assert.equal(edited, expected)
  assert.deepEqual(apply(['--write']), preview)
  assert.equal(read(), expected)
}

function checkReplacementPermissions() {
  for (const [tool, before, after, mode, ...args] of [
    ['fix', '(f x', '(f x)', 0o751],
    ['select', '(f x)', '(f y)', 0o775, '(replace (atom x) y)'],
  ]) {
    const file = join(dir, tool + ' script.dx')
    writeFileSync(file, before, {flag: 'wx'})
    chmodSync(file, mode)
    const original = statSync(file)
    const siblings = readdirSync(dir).sort()
    function apply(hook = '') {
      if (tool === 'fix' || process.platform === 'linux') {
        const bin = mkdtempSync(join(dir, 'repair tools '))
        try {
          if (hook) writeFileSync(join(bin, 'chmod'), '#!/bin/sh\nexit 1\n', {flag: 'wx', mode: 0o755})
          return spawnSync('bash', ['-c', 'umask 077; exec "$@"', 'repair', dx, tool, ...flags, '--write', ...args, file], {
            cwd: dir, encoding: 'utf8', env: {...process.env, PATH: bin + ':' + process.env.PATH},
          })
        } finally {
          rmSync(bin, {recursive: true})
        }
      }
      const preload = 'data:text/javascript,' + encodeURIComponent('process.umask(0o077)\n' + hook)
      return spawnSync(dx, [tool, ...flags, '--write', ...args, file], {
        cwd: dir, encoding: 'utf8', env: {...process.env, NODE_OPTIONS: '--import=' + preload},
      })
    }
    // A failed permission change must leave the source intact and remove the staged file.
    const failed = apply(`import fs from 'node:fs'
      import {syncBuiltinESMExports} from 'node:module'
      fs.fchmodSync = () => { throw new Error('cannot set permissions') }
      syncBuiltinESMExports()`)
    assert.equal(failed.status, tool === 'fix' ? 1 : 2)
    assert.equal(failed.stderr, 'cannot set permissions\n')
    assert.equal(statSync(file).ino, original.ino)
    assert.equal(statSync(file).mode, original.mode)
    assert.equal(readFileSync(file, 'utf8'), before)
    assert.deepEqual(readdirSync(dir).sort(), siblings)
    const result = apply()
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(file, 'utf8'), after)
    assert.notEqual(statSync(file).ino, original.ino)
    assert.equal(statSync(file).mode & 0o777, mode)
    assert.deepEqual(readdirSync(dir).sort(), siblings)
  }
}

function compareRpc() {
  const rpc = join(dir, 'jsonrpc.wasm')
  const build = spawnSync(dx, ['build', ...flags, 'app/jsonrpc.dx', '-o', rpc],
    {cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8'})
  assert.equal(build.status, 0, build.stderr)
  compareRpcQueries(rpc)
  compareRpcPatches(rpc)
  compareRpcBatches(rpc)
}

function messages(rpc, method, requests) {
  const input = requests.map((params, id) =>
    JSON.stringify({jsonrpc: '2.0', method, params, id}) + '\n').join('')
  const result = spawnSync('wasmtime', ['run', '-W', 'gc=y,tail-call=y,function-references=y', rpc],
    {input, encoding: 'utf8'})
  assert.equal(result.status, 0, result.stderr)
  const replies = result.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies.map(r => r.id), requests.map((_, i) => i))
  return replies
}

function compareRpcQueries(rpc) {
  const source = '; 🙂\r\n(fn f x "x" x) (fn g x)'
  const selectors = ['(form fn)', '(atom absent)', '(inside (form fn f) (atom x))', '(form fn)', '(at 15)', '(at 4)',
    '(path 15)', '(path 20)', '(path 25)', '(nth (form fn) -1)', '(any (form fn f) (atom x) (at 15))']
  const table = '(struct R [(a T)]) (new R 7)'
  const cell = '(column (where (rows R) a 7) a)'
  const [single, batch, missing] = messages(rpc, 'dx/select', [
    [cell, table], [[cell, '(atom 7)'], table], [['(atom 7)', '(rows Other)'], table],
  ])
  const start = table.indexOf('7')
  assert.deepEqual(single.result, [[start, start + 1]])
  assert.deepEqual(batch.result, [single.result, single.result])
  assert.equal(missing.error.code, -32602)
  const atom = '(atom x)'
  const full = Array(4).fill(atom.padEnd(1024))
  const requests = [
    [selectors, source], ...selectors.map(s => [s, source]),
    [[], source], [full, 'x'], [Array(32).fill(atom), 'x'],
    [[atom, 1], source], [[atom, '('], source], [[], '('],
    [Array(33).fill(atom), ''], [[...full, atom], ''], [[atom.padEnd(1025)], ''],
    [[atom, atom, atom], 'x '.repeat(32768)],
    [[atom], 'x'],
  ]
  const [group, ...rest] = messages(rpc, 'dx/select', requests)
  assert.deepEqual(group.result, rest.splice(0, selectors.length).map(r => r.result))
  assert.deepEqual(group.result[2], [[12, 13], [18, 19]])
  assert.deepEqual(group.result.slice(4), [
    [[14, 17]], [], [[6, 20], [14, 17]], [], [[21, 29], [25, 26]],
    [[18, 19], [27, 28]],
    [[6, 20], [12, 13], [14, 17], [18, 19], [27, 28]],
  ])
  assert.deepEqual(rest.shift().result, [])
  for (const count of [4, 32]) assert.deepEqual(rest.shift().result, Array(count).fill([[0, 1]]))
  for (const reply of rest.slice(0, -1)) assert.equal(reply.error.code, -32602)
  assert.deepEqual(rest.at(-1).result, [[[0, 1]]])
}

// Replay the service's original offsets in reverse so earlier positions remain valid.
function compareRpcPatches(rpc) {
  const cases = [
    ['(enclosing (form g) (atom x))', '🙂 (g x x)(g x) ; hi\r\n', ' ; before\n [🙂] ; after\n'],
    ['(atom x)', '(g x "x" ; x\r\n x)', '(h "🙂")'],
    ['(form g)', '(g)(g)', 'atom'],
    ['(form g)', '(g (g))', '[1]'],
    ['(column (rows R) a)', '(struct R [(a T)]) (new R 3)', '(+ 1 2)'],
    ['(column (rows R) b)', '(struct R [(a T)]) (new R 3)', '0'],
    ['(atom missing)', 'abc', 'x y'],
    ['(atom x)', 'x', '['],
    ['(atom missing)', 'abc', 'x'],
    ['(atom x)', 'x', '(:use 1)'],
  ]
  const requests = [...cases,
    ['(atom x)', 'x x', 'y'.repeat(32768)],
    ['(atom x)', 'x', 'y'.repeat(65537)],
    ['(atom x)', 'x'],
    ['(atom x)', 'x', 'z'],
  ]
  const replies = messages(rpc, 'dx/replace', requests)
  for (const [id, [selector, source, value]] of cases.entries()) {
    writeFileSync(path, source)
    const expr = `(replace ${selector} ${value})`
    const reply = replies[id]
    if (reply.error) {
      assert.equal(reply.error.code, -32602)
      assert.throws(() => query(expr))
      assert.equal(read(), source)
      continue
    }
    const preview = query(expr)
    assert.equal(read(), source)
    assert.deepEqual(reply.result.spans, preview.map(hit => [hit.start, hit.end]))
    assert.equal(reply.result.replacement, preview[0]?.replacement ?? value)
    let edited = source
    for (const [start, end] of reply.result.spans.toReversed()) {
      edited = edited.slice(0, start) + reply.result.replacement + edited.slice(end)
    }
    query('--write', expr)
    assert.equal(read(), edited)
  }
  for (const reply of replies.slice(cases.length, -1)) assert.equal(reply.error.code, -32602)
  assert.deepEqual(replies.at(-1).result, {spans: [[0, 1]], replacement: 'z'})
}

function compareRpcBatches(rpc) {
  const swap = '(patch (replace (atom y) x) (replace (atom x) y))'
  const cases = [
    [swap, '🙂 x y x ; untouched\r\n'],
    [swap, 'no matches'],
    ['(patch (replace (atom absent) never) (replace (enclosing (form g) (atom x)) ; skip\n [x  y]))', '(g x x) (g x)'],
    ['(patch (replace (atom x) y) (replace (atom y) "🙂"))', 'x y x'],
    ['(patch (remove (form old)) (replace (atom x) (old)))', '🙂 (old)x(old) ; keep\r\n'],
    ['(patch (remove (atom x)))', 'x'],
    ['(patch (replace (atom a) b :expect 2) (remove (atom b) :expect 0))', 'a a'],
    ['(patch (replace (atom absent) keep) (rewrite (form h) (item (:use))) (remove (atom skip)) ' +
      '(rewrite (form g) (box (:use -1))) (rewrite (form never) (unused (:use))) (replace (atom x) y))',
    '🙂 (g a) x (g b) skip (h C) (g d) (h E) x'],
    ['(patch (rewrite (form g) (h (:use 2) (:use 1) (:use 2))))', '(g a b) (g (c   d) 🙂)'],
    ['(patch (rewrite (form g) (h (:use 1 .. -1))))', '(g a) (g b ; 🙂\r\n c d)'],
    ['(patch (splice (form g) [(:use 1 .. -1)]) (remove (atom mark)))', '((g a) mark (g b ; 🙂\r\n c))'],
    ['(patch (splice (atom x) [ ; note\r\ny z]) (splice (form missing) [a b]))', 'x x'],
    ['(patch (rewrite (form g) [(:use 1)] :expect 2))', '(g "a\\u0062") (g (f ; b\r\n 🙂))'],
  ]
  const repeated = n => '(patch' + ' (replace (atom x) y)'.repeat(n) + ')'
  const sized = n => '(patch (replace (atom ' + 'x'.repeat(n - 7) + ') y))'
  const excessMatches = [repeated(3), 'x '.repeat(32768)]
  const invalid = [
    [], [swap], [swap, 1], ['(patch)', ''], [swap, '('], [swap, ' '.repeat(65537)],
    [swap.padEnd(4097), 'x'], [repeated(33), ''], [sized(1025), ''],
    excessMatches,
    ['(patch (replace (atom x) a) (remove (atom missing) :expect 1))', 'x'],
    ['(patch (replace (atom x) long))', 'x'.padEnd(65536)],
    ['(patch (replace (atom x) a) (replace (at 0) b))', 'x'],
    ['(patch (replace (form f) a) (replace (atom x) b))', '(f x)'],
    ['(patch (replace (form f) a) (replace (form g) b))', '(f)(g)'],
    ['(patch (replace (atom x) a) (replace (atom missing) a b))', 'x'],
    ['(patch (remove (atom x)) (replace (form f) b))', '(f x)'],
    ['(patch (remove (form f)))', 'x(f)y'],
    ['(patch (rewrite (form g) [(:use 2 .. 1)]))', '(g x y)'],
    ['(patch (rewrite (form g) (:use 2)))', '(g a)'],
    ['(patch (rewrite (form g) [(:use 1)(:use 2)]))', '(g x y)'],
    ['(patch (rewrite (form g) [(:use 1) (:use 2)]))', '(g x y) (g z)'],
    ['(patch (rewrite (atom x) [(:use) (:use)]))', 'x'.padEnd(65534)],
    ['(patch (rewrite (atom x) (box (:use))))', 'x'.padEnd(65536)],
    ['(patch (rewrite (form g) (a(:use 1))))', '(g b)'],
    ['(patch (rewrite (form g) (no capture)))', ''],
    ['(patch (splice (form g) []))', ''],
    ['(patch (splice (form g) [a b]))', 'y(g)'],
    ['(patch (splice (form g) [(:use 1)(:use 2)]))', '(g a b)'],
    ['(patch (splice (atom x) [(:use) (:use)]))', 'x'.padEnd(65535)],
  ]
  const replies = messages(rpc, 'dx/patch', [...cases, ...invalid,
    [swap.padEnd(4096), 'x'.padEnd(65536)], [repeated(32), ''], [sized(1024), '']])
  for (const [i, [patch, source]] of cases.entries()) {
    writeFileSync(path, source)
    const {edits, replacements} = replies[i].result
    const preview = query(patch)
    assert.deepEqual(edits.map(([start, end, rule]) => [start, end, replacements[rule]]),
      preview.map(hit => [hit.start, hit.end, hit.replacement]))
    const replay = edits.reduceRight((s, [start, end, rule]) =>
      s.slice(0, start) + replacements[rule] + s.slice(end), source)
    const result = command('select', '--write', patch, 'code.dx')
    assert.equal(result.status, edits.length ? 0 : 1, result.stderr)
    assert.equal(read(), replay)
  }
  assert.deepEqual(replies[2].result.replacements, ['never', '[x  y]'])
  assert.deepEqual(replies[4].result.replacements, ['', '(old)'])
  assert.deepEqual(replies[5].result, {replacements: [''], edits: [[0, 1, 0]]})
  assert.deepEqual(replies[7].result, {
    replacements: ['keep', '(item (h C))', '', '(box a)', '', 'y', '(box b)', '(box d)', '(item (h E))'],
    edits: [[3, 8, 3], [9, 10, 5], [11, 16, 6], [17, 21, 2], [22, 27, 1], [28, 33, 7], [34, 39, 8], [40, 41, 5]],
  })
  for (const reply of replies.slice(cases.length, -3)) assert.equal(reply.error.code, -32602)
  assert.equal(replies[cases.length + invalid.indexOf(excessMatches)].error.message, 'Too many matches')
  assert.deepEqual(replies.at(-3).result.edits, [[0, 1, 1]])
  assert.equal(replies.at(-2).result.replacements.length, 32)
  assert.deepEqual(replies.at(-1).result.edits, [])
}

function checkTypedPatch() {
  const folder = mkdtempSync(join(dir, 'checked patch '))
  const file = join(folder, 'entry.dx')
  const original = '(import dep)\r\n(fn answer [] i32/T (dep/value)) ; original\r\n'
  writeFileSync(file, original, {flag: 'wx'})
  writeFileSync(join(folder, 'dep.dx'), '(fn value [] i32/T 42) (fn enabled [] bool/T true)', {flag: 'wx'})
  const change = '(replace (atom dep/value) dep/enabled)'
  const patch = '(patch ' + change + ' (replace (atom i32/T) bool/T))'
  const edited = original.replace('dep/value', 'dep/enabled').replace('i32/T', 'bool/T')
  const select = (...args) => command('select', '--check', ...args, file)
  const replaceCall = select('--source', '(replace (exact (dep/value)) 42 :expect 1)')
  assert.equal(replaceCall.status, 0, replaceCall.stderr)
  assert.equal(replaceCall.stdout, original.replace('(dep/value)', '42'))
  const wrap = select('--source', '(rewrite (form dep/value) (+ 1 (:use)) :expect 1)')
  assert.equal(wrap.status, 0, wrap.stderr)
  assert.equal(wrap.stdout, original.replace('(dep/value)', '(+ 1 (dep/value))'))
  const addTest = '(splice (form fn answer) [(test "value" (= (answer) 42))\r\n(:use)] :expect 1)'
  const tested = original.replace('(fn answer', '(test "value" (= (answer) 42))\r\n(fn answer')
  const testPreview = select('--source', addTest)
  assert.equal(testPreview.status, 0, testPreview.stderr)
  assert.equal(testPreview.stdout, tested)
  assert.equal(readFileSync(file, 'utf8'), original)
  const invalidSibling = select('--write', addTest.replace('(= (answer) 42)', '(missing)'))
  assert.equal(invalidSibling.status, 2)
  assert.match(invalidSibling.stderr, /missing/)
  assert.equal(readFileSync(file, 'utf8'), original)
  const inserted = select('--write', addTest)
  assert.equal(inserted.status, 0, inserted.stderr)
  assert.equal(readFileSync(file, 'utf8'), tested)
  writeFileSync(file, original)
  const untyped = select('--write', '(rewrite (form dep/value) (= 42 (:use)))')
  assert.equal(untyped.status, 2)
  assert.match(untyped.stderr, /function result expects i32\/T, got bool\/T/)
  assert.equal(readFileSync(file, 'utf8'), original)
  // The first edit alone would pass the type checker.
  const partial = '(patch (replace (atom answer) renamed :expect 1) (remove (atom stale) :expect 1))'
  for (const edit of [partial, '(remove (atom stale) :expect 1)']) {
    const miss = select('--write', edit)
    assert.equal(miss.status, 2)
    assert.match(miss.stderr, /edit [12] expected 1 match, found 0/)
    assert.equal(miss.stdout, '')
    assert.equal(readFileSync(file, 'utf8'), original)
  }
  for (const options of [[], ['--write'], ['--source']]) {
    const bad = select(...options, change)
    assert.equal(bad.status, 2)
    assert.equal(bad.stdout, '')
    assert.ok(bad.stderr.includes(file + ':2:'), bad.stderr)
    assert.match(bad.stderr, /function result expects i32\/T, got bool\/T/)
    assert.equal(readFileSync(file, 'utf8'), original)
  }
  const preview = select(patch)
  assert.equal(preview.status, 0, preview.stderr)
  assert.equal(readFileSync(file, 'utf8'), original)
  const revised = select('--source', patch)
  assert.equal(revised.status, 0, revised.stderr)
  assert.equal(revised.stdout, edited)
  assert.equal(readFileSync(file, 'utf8'), original)
  const counted = '(patch (replace (atom dep/value) dep/enabled :expect 1) (replace (atom i32/T) bool/T :expect 1))'
  const applied = select('--workspace', dir, '--write', counted)
  assert.equal(applied.status, 0, applied.stderr)
  assert.equal(applied.stdout, preview.stdout)
  assert.equal(readFileSync(file, 'utf8'), edited)
  // The original can be ill-typed as long as the complete patch repairs it.
  writeFileSync(file, original.replace('dep/value', 'dep/enabled'))
  const repair = select('--write', '(replace (atom i32/T) bool/T)')
  assert.equal(repair.status, 0, repair.stderr)
  assert.equal(readFileSync(file, 'utf8'), edited)
  assert.equal(select('(atom answer)').status, 2)
  assert.equal(select(change, file).status, 2)
  assert.equal(select('--write', change).status, 1)
  assert.equal(readFileSync(file, 'utf8'), edited)
  const missing = select('--write', '(remove (form import))')
  assert.equal(missing.status, 2)
  assert.equal(missing.stdout, '')
  assert.equal(readFileSync(file, 'utf8'), edited)
  const inline = '(patch (remove (form import)) (replace (form dep/enabled) true))'
  const expected = '\r\n(fn answer [] bool/T true) ; original\r\n'
  assert.equal(select('--source', inline).stdout, expected)
  const appliedInline = select('--write', inline)
  assert.equal(appliedInline.status, 0, appliedInline.stderr)
  assert.match(appliedInline.stdout, /\(import dep\) => <removed>/)
  assert.equal(readFileSync(file, 'utf8'), expected)
}

function checkSourceOutput() {
  const file = join(dir, 'revision.dx')
  const input = '; 42 stays here 🙂\r\n(fn answer [] i32/T 42)'
  const patch = '(replace (atom 42) 43)'
  const expected = input.replace('42)', '43)')
  writeFileSync(file, input, {flag: 'wx'})
  const stream = (source, ...args) => spawnSync(dx, ['select', ...flags, '--source', ...args, '-'],
    {cwd: dir, input: source, encoding: 'utf8'})
  const edited = command('select', '--source', patch, file)
  assert.equal(edited.status, 0, edited.stderr)
  assert.equal(edited.stdout, expected)
  const piped = spawnSync(dx, ['check', ...flags, '-'], {cwd: dir, input: edited.stdout, encoding: 'utf8'})
  assert.equal(piped.status, 0, piped.stderr)
  assert.equal(stream(input, '--check', patch).stdout, expected)
  const multiple = stream(input, '(replace (atom 42) 43 :expect 2)')
  assert.equal(multiple.status, 2)
  assert.equal(multiple.stdout, '')
  assert.match(multiple.stderr, /edit 1 expected 2 matches, found 1/)
  assert.equal(stream(input + '\n', patch).stdout, expected + '\n')
  const client = '(import revision) (fn root [] i32/T (+ (revision/answer) 42))'
  const local = stream(client, '--check', '--workspace', dir, patch)
  assert.equal(local.status, 0, local.stderr)
  assert.equal(local.stdout, client.replace('42', '43'))
  const isolated = stream(client, '--check', patch)
  assert.equal(isolated.status, 2)
  assert.match(isolated.stderr, /revision\.dx: not found/)
  assert.equal(isolated.stdout, '')
  const rejected = stream(input, '--check', '(replace (atom 42) true)')
  assert.equal(rejected.status, 2)
  assert.match(rejected.stderr, /^<stdin>:2:.*function result expects i32\/T/)
  assert.equal(rejected.stdout, '')
  for (const query of ['(replace (atom absent) 1)', '(replace (atom stays) 1)']) {
    const miss = stream(input, query)
    assert.equal(miss.status, 1)
    assert.equal(miss.stdout, '')
    assert.equal(miss.stderr, '')
  }
  for (const args of [['--write', patch, file], ['--forms', patch, file], ['--spans', patch, file],
    ['--json', patch, file], [patch, file, file], [patch, dir], ['(atom answer)', file]]) {
    const invalid = command('select', '--source', ...args)
    assert.equal(invalid.status, 2)
    assert.equal(invalid.stdout, '')
  }
  assert.equal(readFileSync(file, 'utf8'), input)
}

function checkReplacementTransfer() {
  const label = 'transfer.dx'
  const source = '(f x x y z x)'
  const input = session.document(label, source)
  // Split a surrogate pair across transfer pages and interleave edits without host-side replacement metadata.
  const wide = '"'.padEnd(32767, 'a') + '🙂"'
  const {plan} = session.compileRequest('(patch (replace (atom x) ' + wide + ') (remove (atom y)) (replace (atom z) x))')
  const {nodes, updated} = session.matches({plan}, input, true, 'details')
  assert.deepEqual(nodes.map(hit => hit.replacement), [wide, wide, '', 'x', wide])
  assert.equal(updated, '(f ' + wide + ' ' + wide + '  x ' + wide + ')')
}

async function checkProjections() {
  const name = 'odd "\\ 🙂\t\n.dx'
  const file = join(dir, name)
  const form = '(f ; 🙂\r\n  x)'
  const count = 8193
  const source = (form + '\n').repeat(count)
  const rows = Array.from({length: count}, (_, i) => {
    const start = (form.length + 1) * i
    return `(span ${JSON.stringify(name)} ${start} ${start + form.length})`
  })
  writeFileSync(file, source, {flag: 'wx'})
  const spans = command('select', '--spans', '(form f)', name)
  assert.equal(spans.status, 0, spans.stderr)
  assert.equal(spans.stdout, rows.join('\n') + '\n')
  const preview = command('select', '(form f)', name)
  const lines = label => rows.map((_, i) => label + ':' + (2 * i + 1) + ':1: ' + form)
  assert.equal(preview.status, 0, preview.stderr)
  assert.equal(preview.stdout, lines(name).join('\n') + '\n')
  const forms = command('select', '--forms', '(form f)', name)
  assert.equal(forms.status, 0, forms.stderr)
  assert.equal(forms.stdout, source)
  const seen = []
  assert.equal(run(['--forms', '(form f)', file], session, row => seen.push(row)), rows.length)
  assert.equal(seen.length, rows.length)
  assert.ok(seen.every(row => row === form))
  seen.length = 0
  assert.equal(run(['(form f)', file], session, row => seen.push(row)), rows.length)
  assert.deepEqual(seen, lines(file))

  const chunks = []
  const input = session.document(name, source)
  const request = session.compileRequest('(form f)')
  assert.equal(session.spans(request, input, true, chunk => chunks.push(chunk)), rows.length)
  assert.ok(chunks.length > 1 && chunks.every(chunk => chunk.length <= 32768))
  assert.equal(chunks.join('\n') + '\n', spans.stdout)

  chunks.length = 0
  const listing = session.matches(request, {source, ...input}, false, 'preview', true)
  assert.equal(listing.render(chunk => chunks.push(chunk)), rows.length)
  assert.ok(chunks.length > 1 && chunks.every(chunk => chunk.length <= 32768))
  assert.equal(chunks.join('\n') + '\n', preview.stdout)

  for (const projection of [[], ['--spans']]) {
    const closed = spawn(dx, ['select', ...flags, ...projection, '(form f)', name], {cwd: dir})
    closed.stdout.destroy()
    const [status] = await once(closed, 'close')
    assert.equal(status, 0)
  }

  // A partial document is unusable, so a closed source pipe must fail quietly.
  const edited = spawn(dx, ['select', ...flags, '--source', '(replace (atom x) y)', name], {cwd: dir})
  edited.stdout.destroy()
  let errors = ''
  edited.stderr.on('data', data => { errors += data })
  const [status] = await once(edited, 'close')
  assert.equal(status, 1, errors)
  assert.equal(errors, '')

  // Complete output from earlier inputs survives a parse error in the next one.
  const broken = join(dir, 'broken.sexp')
  writeFileSync(broken, '(f)', {flag: 'wx'})
  const both = command('select', '--spans', '(form f)', name, broken)
  assert.equal(both.status, 0, both.stderr)
  assert.equal(both.stdout, spans.stdout + `(span ${JSON.stringify(broken)} 0 3)\n`)
  writeFileSync(broken, '(f) (')
  const partial = command('select', '--spans', '(form f)', name, broken)
  assert.equal(partial.status, 2)
  assert.match(partial.stderr, /unclosed delimiter/)
  assert.equal(partial.stdout, spans.stdout)
  const previous = command('select', '(form f)', name, broken)
  assert.equal(previous.status, 2)
  assert.equal(previous.stderr, partial.stderr)
  assert.equal(previous.stdout, preview.stdout)
  const skipped = command('select', '--forms', '(form absent)', name, broken)
  assert.equal(skipped.status, 2)
  assert.equal(skipped.stderr, partial.stderr)
  assert.equal(skipped.stdout, '')

  // A file without the requested literal must still report its own first syntax error.
  writeFileSync(file, '(test "\\u0061" true)')
  writeFileSync(broken, '; ignored )\r\n  [value')
  const missing = command('select', '--forms', '(form test "a")', name, broken)
  assert.equal(missing.status, 2)
  assert.equal(missing.stdout, '(test "\\u0061" true)\n')
  assert.equal(missing.stderr, broken + ':2:3: unclosed delimiter, expected ]\n')
  writeFileSync(broken, '(new T {:true})')
  const shorthand = command('select', '(atom absent)', broken)
  assert.equal(shorthand.status, 2)
  assert.equal(shorthand.stderr, broken + ":1:9: expected a name after ':'\n")

  // A long original can sit between an earlier row and its own replacement suffix.
  const long = '(g "' + '🙂'.repeat(17000) + '")'
  const before = '(f) 🙂 ' + long + '\r\n  (g 2)'
  writeFileSync(file, before)
  const patch = '(patch (replace (form g) (h λ)) (remove (form f)))'
  const written = command('select', '--write', patch, name)
  assert.equal(written.status, 0, written.stderr)
  assert.equal(written.stdout, [
    name + ':1:1: (f) => <removed>',
    name + ':1:7: ' + long + ' => (h λ)',
    name + ':2:3: (g 2) => (h λ)',
    '',
  ].join('\n'))
  assert.equal(readFileSync(file, 'utf8'), ' 🙂 (h λ)\r\n  (h λ)')
  rmSync(broken)
  rmSync(file)
}

function checkCache(limits) {
  const root = mkdtempSync(join(dir, 'scan-'))
  const files = ['a.dx', 'b.dx', 'c.dx'].map(name => join(root, name))
  const reads = []
  const deferred = []
  const scan = selectionSession({...session, document(label, source, options) {
    reads.push(label)
    const item = session.document(label, source, options)
    if (item?.skip) deferred.push(label)
    return item
  }}, [root], limits)
  const query = '(atom x)'
  try {
    for (const file of files) writeFileSync(file, '(x)', {flag: 'wx'})
    assert.equal(scan(query).length, 3)
    assert.deepEqual(reads.splice(0), files)
    assert.equal(scan('(file)').length, 3)
    assert.equal(scan('(inside (file "b.dx") (atom x))').length, 1)
    assert.equal(scan(query).length, 3)
    assert.deepEqual(reads.splice(0), [files[2]])
    writeFileSync(files[0], '(y)')
    assert.equal(scan(query).length, 2)
    assert.deepEqual(reads.splice(0), [files[0], files[2]])
    assert.deepEqual(deferred, [files[0]])
    assert.equal(scan('(inside (file "a.dx") (atom y))').length, 1)
    assert.deepEqual(reads, [])
    writeFileSync(files[0], '(z')
    assert.throws(() => scan(query), /a\.dx:1:/)
    rmSync(files[0])
    assert.equal(scan(query).length, 2)
    assert.deepEqual(reads.splice(0), [files[0], files[2]])
    rmSync(files[1])
    assert.equal(scan(query).length, 1)
    writeFileSync(files[0], '(x)', {flag: 'wx'})
    assert.equal(scan(query).length, 2)
    assert.equal(scan(query).length, 2)
    assert.deepEqual(reads, [files[0]])
  } finally {
    rmSync(root, {recursive: true, force: true})
  }
}

function checkViewCache() {
  const file = join(dir, 'budget.json')
  const source = '{"k":"🙂"}'
  const view = '(object (field "k" "🙂"))\n'
  const units = view.length + source.length
  const reads = []
  const reader = {...session, document(...args) {
    const item = session.document(...args)
    reads.push(item && [item.units, !!item.skip])
    return item
  }}
  writeFileSync(file, source, {flag: 'wx'})
  try {
    for (const maxUnits of [units - 1, units]) {
      const select = selectionSession(reader, [file], {maxUnits})
      assert.deepEqual(select('(form absent)'), [])
      const [field] = select('(form field "k")')
      assert.equal(field.path, file + '#sexp')
      assert.equal(field.text, view.slice(field.start, field.end))
      assert.equal(field.text, '(field "k" "🙂")')
      assert.deepEqual(reads.splice(0), maxUnits === units ? [[units, true]] : [null, [-1, false]])
      writeFileSync(file, '{"k":')
      assert.throws(() => select('(form absent)'), /budget\.json: invalid JSON/)
      writeFileSync(file, source)
      assert.deepEqual(select('(form field "k")'), [field])
      assert.deepEqual(reads.splice(0), [[maxUnits === units ? units : -1, false]])
    }
  } finally {
    rmSync(file)
  }
}

// Give each directory its own descriptor and keep one reply atomic across all grants.
async function checkDirectorySession() {
  const root = mkdtempSync(join(dir, 'session '))
  const first = mkdtempSync(join(root, 'one '))
  const second = mkdtempSync(join(root, 'two '))
  const file = name => join(name, 'item.dx')
  const paths = [second, first, second]
  writeFileSync(file(first), '(read one)', {flag: 'wx'})
  writeFileSync(file(second), '(read two)', {flag: 'wx'})
  writeFileSync(join(root, 'node'), '#!/bin/sh\nexit 91\n', {mode: 0o755, flag: 'wx'})
  const child = spawn(dx, ['select', ...flags, '--stdio', ...paths], {
    cwd: root, env: {...process.env, PATH: root + ':' + process.env.PATH}, stdio: ['pipe', 'pipe', 'inherit'],
  })
  const closed = once(child, 'close')
  const replies = protocolLines(child.stdout)
  async function ask(query) {
    child.stdin.write(query + '\n')
    const next = await replies.next()
    assert.ok(!next.done)
    return JSON.parse(next.value)
  }
  try {
    const query = '(inside (file "item.dx") (form read))'
    const all = await ask(query)
    assert.deepEqual(all.matches.map(hit => hit.path), paths.map(file))
    assert.deepEqual(all.matches.map(hit => hit.text), ['(read two)', '(read one)', '(read two)'])
    writeFileSync(file(first), '(')
    const error = await ask(query)
    assert.equal(error.ok, false)
    assert.equal(error.matches, undefined)
    assert.ok(error.diagnostic.includes(file(first)))
    writeFileSync(file(first), '(read new)')
    assert.deepEqual((await ask(query)).matches.map(hit => hit.text), ['(read two)', '(read new)', '(read two)'])
    rmSync(file(second))
    assert.deepEqual((await ask(query)).matches.map(hit => hit.path), [file(first)])
  } finally {
    child.stdin.end()
    assert.equal((await closed)[0], 0)
    rmSync(root, {recursive: true, force: true})
  }
}

// The staged reader must see same-length edits without gaining access to sibling files.
async function checkFileSession() {
  const root = mkdtempSync(join(dir, 'files '))
  const name = 'item "with\nspaces".dx'
  const file = join(root, name)
  const nested = mkdtempSync(join(root, 'tree '))
  const other = join(nested, 'other.dx')
  const sibling = join(root, 'hidden.dx')
  writeFileSync(sibling, '(read hidden)', {flag: 'wx'})
  writeFileSync(other, '(read two)', {flag: 'wx'})
  writeFileSync(join(root, 'node'), '#!/bin/sh\nexit 91\n', {mode: 0o755, flag: 'wx'})
  const env = {...process.env, PATH: root + ':' + process.env.PATH, DX_COMPILER: ''}
  const query = '(form read)'
  const child = spawn(dx, ['select', ...flags, '--stdio', name, nested, name],
    {cwd: root, env, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(child, 'close')
  const replies = protocolLines(child.stdout)
  async function receive() {
    const next = await replies.next()
    assert.ok(!next.done)
    return JSON.parse(next.value)
  }
  async function ask() {
    child.stdin.write(query + '\n')
    return receive()
  }
  try {
    const missing = {ok: false, diagnostic: 'Cannot read ' + name}
    assert.deepEqual(await ask(), missing)
    writeFileSync(file, '(read one)', {flag: 'wx'})
    child.stdin.write(query + '\r')
    const first = await receive()
    assert.deepEqual(first.matches.map(hit => hit.path), [name, other, name])
    assert.deepEqual(first.matches.map(hit => hit.text), ['(read one)', '(read two)', '(read one)'])
    writeFileSync(file, '(read new)')
    child.stdin.write('\n(\n' + query + '\n')
    assert.equal((await receive()).ok, false)
    assert.deepEqual((await receive()).matches.map(hit => hit.text), ['(read new)', '(read two)', '(read new)'])
    writeFileSync(file, Buffer.from([255]))
    assert.equal((await ask()).ok, false)
    rmSync(file)
    symlinkSync(sibling, file)
    assert.deepEqual(await ask(), missing)
    rmSync(file)
    writeFileSync(file, '(read end)', {flag: 'wx'})
    assert.equal((await ask()).matches[0].text, '(read end)')
  } finally {
    child.stdin.end()
    assert.equal((await closed)[0], 0)
  }
  // Replace the checked path just as the snapshot begins and reject the link before publication.
  writeFileSync(join(root, 'cp'), `#!/bin/sh
if [ "$3" = "$NAMED" ] && [ ! -e saved ]; then
  mv -- "$NAMED" saved && ln -s hidden.dx "$NAMED" || exit 1
  command -p cp "$@"
  result=$?
  mv -f saved "$NAMED"
  exit "$result"
fi
exec "$REAL_CP" "$@"
`, {mode: 0o755, flag: 'wx'})
  const copy = spawnSync('bash', ['-c', 'type -P cp'], {encoding: 'utf8'})
  const race = spawnSync(dx, ['select', ...flags, '--stdio', name], {
    cwd: root, env: {...env, NAMED: name, REAL_CP: copy.stdout.trim()}, input: query + '\n', encoding: 'utf8',
  })
  assert.equal(race.status, 0, race.stderr)
  assert.deepEqual(JSON.parse(race.stdout), {ok: false, diagnostic: 'Cannot read ' + name})
  rmSync(join(root, 'cp'))
  const bare = spawnSync(dx, ['select', '--stdio', name],
    {cwd: root, env, input: ' '.repeat(4100) + query, encoding: 'utf8'})
  assert.equal(bare.status, 0, bare.stderr)
  assert.deepEqual(JSON.parse(bare.stdout).matches.map(hit => hit.text), ['(read end)'])
  rmSync(root, {recursive: true, force: true})
}

async function checkSession() {
  for (const args of [[], ['-'], ['--write', '.'], ['absent.dx', '--forms']]) {
    const invalid = command('select', '--stdio', ...args)
    assert.equal(invalid.status, 2)
    assert.match(invalid.stderr, /^Usage: dx select /)
  }
  const reference = selectionSession(session, ['.'])
  function expected(selector) {
    const cwd = process.cwd()
    try {
      process.chdir(dir)
      return {ok: true, matches: reference(selector)}
    } catch (error) {
      return {ok: false, diagnostic: error.message}
    } finally {
      process.chdir(cwd)
    }
  }
  const readers = [[], ['--', '.']].map(paths => {
    const child = spawn(dx, ['select', ...flags, '--stdio', '.', ...paths],
      {cwd: dir, stdio: ['pipe', 'pipe', 'inherit']})
    return {child, closed: once(child, 'close'), replies: protocolLines(child.stdout)}
  })
  async function compare(selector) {
    const [actual, granted] = await Promise.all(readers.map(async ({child, replies}) => {
      child.stdin.write(selector + '\n')
      const next = await replies.next()
      assert.ok(!next.done, selector)
      return JSON.parse(next.value)
    }))
    assert.deepEqual(granted, actual, selector)
    assert.deepEqual(actual, JSON.parse(JSON.stringify(expected(selector))), selector)
    const fresh = command('select', '--json', selector, '.')
    if (fresh.status === 2) {
      assert.deepEqual(actual, {ok: false, diagnostic: fresh.stderr.trimEnd()})
    } else {
      const matches = fresh.stdout.trimEnd().split('\n').filter(Boolean).map(line => JSON.parse(line))
      assert.equal(fresh.status, matches.length ? 0 : 1, fresh.stderr)
      assert.deepEqual(actual, {ok: true, matches})
    }
    return actual
  }
  const extra = join(dir, 'extra.sexp')
  try {
    writeFileSync(path, '(fn a [] i32/T (read 1))', {flag: 'wx'})
    const siblings = await compare('(splice (form fn a) [(:use) (fn b [] i32/T (a))] :expect 1)')
    assert.equal(siblings.matches[0].replacement, '(fn a [] i32/T (read 1)) (fn b [] i32/T (a))')
    const names = '(any (form fn b) (form fn c))'
    const header = '(replace ' + names + ' #!bad)'
    assert.deepEqual(await compare(header), {ok: false, diagnostic: 'Expected one replacement form'})
    const rejected = command('select', '--check', '--write', header, 'code.dx')
    assert.equal(rejected.status, 2)
    assert.equal(rejected.stderr.trimEnd(), 'Expected one replacement form')
    assert.equal(read(), '(fn a [] i32/T (read 1))')
    assert.deepEqual((await compare(names)).matches, [])
    assert.equal((await compare('(remove ' + names + ' :expect 1)')).ok, false)
    const query = '(enclosing (form fn) (atom read))'
    const absent = '(patch (remove (atom missing)) (remove (atom elsewhere)))'
    assert.equal((await compare(absent)).matches.length, 0)
    assert.equal((await compare(query)).matches[0].name, 'a')
    assert.equal((await compare('(at 4)')).matches[0].text, 'a')
    assert.deepEqual(await compare(header), {ok: false, diagnostic: 'Expected one replacement form'})
    const alternatives = '(any (atom absent) (atom read) (at 18))'
    assert.deepEqual((await compare(alternatives)).matches.map(hit => hit.text), ['read'])
    assert.equal((await compare('(any (atom read))')).ok, false)
    await compare('(atom absent)')
    await compare('(replace (atom read) next)')
    assert.equal((await compare('(remove (atom missing) :expect 1)')).ok, false)
    assert.equal((await compare('(replace (atom read) next :expect 1)')).matches.length, 1)
    assert.equal((await compare('(remove (form read))')).matches[0].replacement, '')
    const rewrite = '(rewrite (form read) (load (:use 1)))'
    assert.equal((await compare(rewrite)).matches[0].replacement, '(load 1)')
    assert.equal((await compare('(rewrite (form read) [(:use 1) (:use)])')).matches[0].replacement,
      '[1 (read 1)]')
    assert.equal((await compare('(rewrite (form read) (:use 2))')).ok, false)
    const batch = await compare('(patch (replace (atom read) next) (replace (atom a) b))')
    assert.deepEqual(batch.matches.map(hit => [hit.text, hit.replacement]), [['a', 'b'], ['read', 'next']])
    assert.equal((await compare('(patch (replace (atom a) b) (replace (form fn) x))')).ok, false)
    assert.equal((await compare('(replace (form) next)')).ok, false)
    assert.equal((await compare(query)).matches[0].name, 'a')
    assert.equal(read(), '(fn a [] i32/T (read 1))')
    writeFileSync(path, '(fn b [] i32/T (read 2))')
    assert.equal((await compare(query)).matches[0].name, 'b')
    assert.equal((await compare(rewrite)).matches[0].replacement, '(load 2)')
    assert.equal((await compare(names)).matches[0].name, 'b')
    assert.equal((await compare('(at 4)')).matches[0].text, 'b')
    writeFileSync(path, '(fn b [] i32/T (reed 2))')
    assert.equal((await compare(query)).matches.length, 0)
    writeFileSync(path, '(fn b [] i32/T (read 2))')
    assert.equal((await compare(query)).matches[0].name, 'b')
    writeFileSync(extra, '(invalid', {flag: 'wx'})
    assert.equal((await compare(names)).ok, false)
    assert.equal((await compare(absent)).ok, false)
    assert.equal((await compare(query)).ok, false)
    await compare('(atom absent)')
    writeFileSync(extra, '(fn c [] i32/T (read 3))')
    assert.equal((await compare(query)).matches.length, 2)
    rmSync(path)
    assert.equal((await compare(query)).matches[0].name, 'c')
    await compare('(invalid)')
    await compare('(enclosing (atom x) (atom y))')
    await compare('(child (form))')
    writeFileSync(extra, '(struct Row [(x i32/T)]) (new Row 3)')
    assert.equal((await compare('(form new Row)')).matches.length, 1)
    assert.equal((await compare('(rows Row)')).matches.length, 1)
    assert.equal((await compare('(atom 3)')).matches.length, 1)
    await compare('(file)')
    writeFileSync(path, '(field "\\u0061" 1) ((get box op) x)', {flag: 'wx'})
    assert.equal((await compare(absent)).matches.length, 0)
    assert.equal((await compare('(exact ((get box op) x))')).matches.length, 1)
    assert.equal((await compare('(exact (field "\\u0061" 1))')).matches.length, 1)
    assert.equal((await compare('(exact (field "a" 1))')).matches.length, 0)
    assert.equal((await compare('(form field "a")')).matches.length, 1)
    assert.equal((await compare('(any (atom absent) (form field "a"))')).matches[0].text, '(field "\\u0061" 1)')
    assert.equal((await compare('(text "a")')).matches[0].text, '"\\u0061"')
    writeFileSync(path, '(field "b" 1)')
    assert.equal((await compare('(text "a")')).matches.length, 0)
    assert.equal((await compare('(text)')).matches[0].text, '"b"')
    writeFileSync(path, '(field "a\\u2028b\\u2029c" 1)')
    assert.equal((await compare('(text "a\u2028b\u2029c")')).matches[0].text, '"a\\u2028b\\u2029c"')
    // A data view uses generated names for filtering and patch previews remain read-only.
    const data = join(dir, 'item.json')
    const fields = '(inside (file "item.json") (form field))'
    writeFileSync(data, '{"id":7,"id":"🙂"}', {flag: 'wx'})
    assert.deepEqual((await compare(fields)).matches.map(hit => hit.path), ['item.json#sexp', 'item.json#sexp'])
    await compare('(remove ' + fields + ')')
    writeFileSync(data, '{"id":8,"id":"🙂"}')
    assert.match((await compare(fields)).matches[0].text, /"8"/)
    const nested = ' {"🍋":0,"a":[[ ],["\\u0061","a"]],"a":[[]]}'
    writeFileSync(data, nested)
    const rows = '(inside (file "item.json") (form array))'
    const slices = async (query, raw) => (await compare(query)).matches.map(({original}) => {
      assert.equal(original.path, 'item.json')
      return raw.slice(original.start, original.end)
    })
    assert.deepEqual(await slices(rows, nested), ['[[ ],["\\u0061","a"]]', '[ ]', '["\\u0061","a"]', '[[]]', '[]'])
    const cells = '(inside (file "item.json") (text "a"))'
    assert.deepEqual(await slices(cells, nested), ['"a"', '"\\u0061"', '"a"', '"a"'])
    const shifted = '\r\n' + nested
    writeFileSync(data, shifted)
    assert.deepEqual(await slices(cells, shifted), ['"a"', '"\\u0061"', '"a"', '"a"'])
    writeFileSync(data, Buffer.from([0xff]))
    assert.equal((await compare(fields)).ok, false)
    rmSync(data)
    assert.deepEqual((await compare(fields)).matches, [])
    const csv = join(dir, 'item.csv')
    const records = '(inside (file "item.csv") (form row))'
    const raw = '\r\n,🍋,"a""b\r\nc",\n""'
    writeFileSync(csv, raw, {flag: 'wx'})
    const ranges = async query => {
      const reply = await compare(query)
      assert.ok(reply.ok, reply.diagnostic)
      return reply.matches.map(hit => {
        assert.equal(hit.original.path, 'item.csv')
        return [hit.original.start, hit.original.end]
      })
    }
    assert.deepEqual(await ranges(records), [[0, 0], [2, 16], [17, 19]])
    assert.deepEqual(await ranges('(inside (file "item.csv") (text ""))'), [[2, 2], [16, 16], [17, 19]])
    assert.deepEqual(await ranges('(inside (file "item.csv") (nth (form row) 3))'), [[6, 15]])
    writeFileSync(csv, raw.replace('\r\n', '\n'))
    assert.deepEqual(await ranges(records), [[0, 0], [1, 15], [16, 18]])
    writeFileSync(csv, raw + '"')
    assert.equal((await compare(records)).ok, false)
    writeFileSync(csv, '')
    assert.deepEqual(await ranges('(inside (file "item.csv") (form csv))'), [[0, 0]])
    rmSync(csv)
    // A late syntax error must discard all buffered rows, including those on earlier pages.
    writeFileSync(path, '(read 1)\n'.repeat(1500))
    writeFileSync(extra, '(missing')
    assert.equal((await compare('(form read)')).ok, false)
    writeFileSync(extra, '(read 2)')
    assert.equal((await compare('(form read)')).matches.length, 1501)
    rmSync(extra)
    rmSync(path)
    await compare(query)
  } finally {
    for (const {child} of readers) child.stdin.end()
    for (const {closed} of readers) assert.equal((await closed)[0], 0)
  }
}

try {
  const build = spawnSync(dx, ['build', ...flags, 'tools/select-span.dx', '-o', spans],
    {cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8'})
  assert.equal(build.status, 0, build.stderr)
  checkCache({maxFiles: 2})
  checkCache({maxUnits: 6})
  checkViewCache()
  await checkSession()
  await checkDirectorySession()
  await checkFileSession()
  checkReplacementTransfer()
  await checkProjections()
  {
    writeFileSync(path, `(import std/selector)
(import std/result)
(fn change [(source text/T)] (result/T selector/Patch text/T) :effects []
  (let/* [
    (doc (try/result (selector/try-read "sample.dx" source)))
    (q (try/result (selector/try-parse "(atom x)")))]
    (selector/try-replace q doc "longer-name")))`, {flag: 'wx'})
    const bounded = command('check', 'code.dx')
    assert.equal(bounded.status, 0, bounded.stderr)
  }
  compareRpc()
  {
    writeFileSync(path, '🙂 x\r\n  x\r🙂🙂 x\nx')
    const select = selectionSession(session, [path])
    const expected = [[1, 3, 3], [2, 3, 8], [3, 4, 15], [4, 1, 17]].map(([line, column, start]) =>
      ({path, line, column, start, end: start + 1, text: 'x'}))
    assert.deepEqual(select('(atom x)'), expected)
    assert.deepEqual(select('(at 3)'), expected.slice(0, 1))
    assert.deepEqual(query('(replace (atom x) longer)'), expected.map(hit => ({...hit, replacement: 'longer'})))
    compareSpans('(atom x)')
    // Split an atom across the comparison buffer and keep a form past the next read.
    const prefix = '\ufeff;' + 'x'.repeat(65529) + '\n('
    const suffix = ') ;' + 'x'.repeat(65536) + '\n(end)'
    writeFileSync(path, prefix + 'λ' + suffix)
    assert.equal(select('(atom λ)')[0].start, prefix.length)
    const forms = () => select('(form)').map(match => match.text)
    writeFileSync(path, prefix + 'μ' + suffix)
    assert.deepEqual(forms(), ['(μ)', '(end)'])
    const bytes = Buffer.from(prefix + 'μ' + suffix)
    bytes[65536] = 0xff
    writeFileSync(path, bytes)
    assert.throws(() => select('(atom absent)'), {code: 'ERR_ENCODING_INVALID_ENCODED_DATA'})
    writeFileSync(path, prefix + 'μ)')
    assert.deepEqual(forms(), ['(μ)'])
    writeFileSync(path, prefix + 'μ' + suffix)
    assert.deepEqual(forms(), ['(μ)', '(end)'])
  }
  writeFileSync(path, ' (f [🙂 x]) ; gap\n ()')
  compareSpans('(at 0)', '(at 4)', '(at 6)', '(at 7)', '(at 10)', '(at 13)', '(at 19)', '(at 20)',
    '(enclosing (form) (at 7))', '(child (at 4) (atom x))', '(inside (form f) (at 6))')
  compareSpans('(path 0)', '(path 6)', '(path 7)', '(path 10)', '(path 19)', '(child (form f) (path 6))',
    '(inside (form f) (path 6))', '(child (path 6) (atom x))', '(enclosing (form) (path 6))')
  assert.deepEqual(query('(path 6)').map(m => m.text), ['(f [🙂 x])', '[🙂 x]', '🙂'])
  // A query argument can split a surrogate pair across transfer pages.
  const longQuery = ';'.padEnd(32767, '.') + '🙂\n(atom x)'
  const repeated = command('select', '--json', '--json', longQuery, path)
  assert.equal(repeated.status, 0, repeated.stderr)
  assert.deepEqual(JSON.parse(repeated.stdout), query('(atom x)')[0])
  const spanOutput = command('select', '--spans', '(path 6)', 'code.dx')
  assert.equal(spanOutput.status, 0, spanOutput.stderr)
  assert.equal(spanOutput.stdout, '(span "code.dx" 1 11)\n(span "code.dx" 4 10)\n(span "code.dx" 5 7)\n')
  for (const arg of ['--json', '--forms', '--write']) {
    assert.throws(() => run(['--spans', arg, '(path 6)', path], session), /Usage/)
  }
  for (const expr of ['(file "code.dx")', '(replace (at 6) name)']) {
    assert.throws(() => run(['--spans', expr, path], session), /read-only/)
  }
  assert.throws(() => query('(path -1)'), /nonnegative decimal/)
  assert.deepEqual(query('(at 6)').map(({start, end}) => [start, end]), [[5, 7]])
  for (const arg of ['-1', '-0', '1.2', '2147483648', '"2"']) {
    assert.throws(() => query('(at ' + arg + ')'), /nonnegative decimal/)
  }
  comparePatch('(f [🙂 x])', '(replace (path 5) name)', /Overlapping/)
  comparePatch('(f [🙂 x])', '(replace (at 5) name)', '(f [name x])')
  writeFileSync(path, '(test "a\\u0062" [true :flag 01]) (test ab {}) (new X {:field})')
  compareSpans('(text)', '(text "ab")', '(form)', '(form test "ab")', '(form test ab)', '(atom :flag)', '(atom 01)',
    '(atom list)', '(atom map)', '(atom field)', '(atom :field)', '(form list)', '(atom true)')
  writeFileSync(path, '(fn f [] i32/T :effects [ ; comment\n ] 42) (fn g [] i32/T :effects [read] 42)')
  compareSpans('(clause :effects [])', '(clause :effects [read])', '(clause :effects ())')
  comparePatch('((get walk read) ; file\n path) ((get walk read) other)',
    '(replace (exact ((get walk read) path)) (apply (get walk read) path) :expect 1)',
    '(apply (get walk read) path) ((get walk read) other)')
  writeFileSync(path, '(new Box {:field}) (with box {:field}) {:field} [01] (f "\\u0061") (f "a")')
  compareSpans('(exact {:field})', '(exact [01])', '(exact (f "\\u0061"))', '(exact (f "a"))')
  assert.deepEqual(query('(exact {:field})').map(row => row.text), Array(3).fill('{:field}'))
  writeFileSync(path, '(f [g]) (f {k 1}) (f ("text")) (f ((nested))) (f []) (f "g") (f (🙂))')
  compareSpans('(form)', '(form f g)', '(form f k)', '(form f 🙂)', '(form f "g")')
  assert.deepEqual(query('(form f)').map(hit => hit.name), ['g', 'k', undefined, undefined, undefined, undefined, '🙂'])
  {
    const calls = []
    const traced = {...session, document(label, source, options) {
      calls.push(label)
      return session.document(label, source, options)
    }}
    const result = []
    run(['--forms', '(inside (file "code.dx") (form f) (atom g))', path], traced, line => result.push(line))
    assert.deepEqual(calls, [path])
    assert.deepEqual(result, ['g'])
  }
  writeFileSync(join(dir, 'value.json'), '{"x":9007199254740993}', {flag: 'wx'})
  const projection = command('select', '--spans', '(form number)', 'value.json')
  assert.equal(projection.status, 0, projection.stderr)
  assert.equal(projection.stdout, '(span "value.json#sexp" 19 46)\n')
  const view = command('select', '(form number)', 'value.json')
  assert.equal(view.status, 0, view.stderr)
  assert.equal(view.stdout, 'value.json:1:20: (number "9007199254740993")\n')
  for (const [input, rendered] of [['"🙂"', '"🙂"'], ['"⽇"', '"⽇"'], ['"\\u00e9"', '"é"'],
    ['null', '(nil)'], ['[true,1.00]', '(array (bool "true") (number "1.00"))']]) {
    const limit = Buffer.byteLength(rendered) + 1
    assert.equal(session.document('value.json', input, {limit}).source, rendered + '\n')
    assert.throws(() => session.document('value.json', input, {limit: limit - 1}),
      {message: 'value.json: JSON view exceeds output limit'})
  }
  assert.throws(() => session.document('value.json', '["🙂",]', {limit: 1}),
    {message: 'value.json: invalid JSON at UTF-16 offset 6'})
  {
    const file = join(dir, 'value.json')
    let conversions = 0
    const select = selectionSession({
      ...session,
      document(label, source, options) {
        conversions++
        return session.document(label, source, options)
      },
    }, [file])
    assert.equal(select('(form number)')[0].path, file + '#sexp')
    assert.equal(select('(form field)')[0].text, '(field "x" (number "9007199254740993"))')
    assert.equal(conversions, 1)
    writeFileSync(file, '{"x":9007199254740992}')
    assert.equal(select('(form number)')[0].text, '(number "9007199254740992")')
    writeFileSync(file, '["🙂",]')
    assert.throws(() => select('(atom missing)'), /value\.json: invalid JSON at UTF-16 offset 6/)
    const alternatives = '(any (form bool) (form nil))'
    assert.throws(() => run([alternatives, file], session, assert.fail), /value\.json: invalid JSON at UTF-16 offset 6/)
    writeFileSync(file, '{"k":'.repeat(64) + 'true' + '}'.repeat(64))
    assert.throws(() => run([alternatives, file], session, assert.fail), /value\.json: tree too deep/)
    assert.throws(() => select(alternatives), /value\.json: tree too deep/)
    writeFileSync(file, 'true')
    assert.equal(select(alternatives)[0].text, '(bool "true")')
    assert.equal(select('(form bool)')[0].text, '(bool "true")')
    assert.equal(conversions, 5)
  }
  {
    const file = join(dir, 'handbook.md')
    const source = "# Read `this` 🍋\r\n### Nested\n~~~dx\n(trap)\n~~~\n# Other\n~~~dx\n(ok)\n~~~"
    const view = "(markdown (heading \"Read this 🍋\" \"1\" \"1\" (heading \"Nested\" \"3\" \"2\" (fence \"dx\" \"3\" \"(trap)\\n\"))) (heading \"Other\" \"1\" \"6\" (fence \"dx\" \"7\" \"(ok)\\n\")))"
    const body = "(fence \"dx\" \"3\" \"(trap)\\n\")"
    const query = '(inside (form heading "Read this 🍋") (form fence "dx"))'
    const limit = Buffer.byteLength(view) + 1
    assert.equal(session.document(file, source, {limit}).source, view + '\n')
    assert.throws(() => session.document(file, source, {limit: limit - 1}), /handbook\.md: Markdown view exceeds output limit/)
    writeFileSync(file, source, {flag: 'wx'})
    const select = selectionSession(session, [file])
    const [hit] = select(query)
    assert.equal(hit.path, file + '#sexp')
    assert.equal(hit.start, view.indexOf(body))
    assert.equal(hit.end, hit.start + body.length)
    assert.equal(hit.text, body)
    assert.deepEqual(select('(form trap)'), [])
    assert.equal(command('select', '--forms', query, 'handbook.md').stdout, body + '\n')
    assert.equal(command('select', '--forms', '(inside (file "handbook.md") ' + query + ')', '.').stdout, body + '\n')
    for (const flag of ['--write', '--source', '--check']) {
      assert.throws(() => run([flag, '(remove (form fence))', file], session, assert.fail), /Markdown views are read-only/)
    }
    assert.equal(readFileSync(file, 'utf8'), source)
    writeFileSync(file, source.replace('(trap)', '(next)'))
    assert.equal(select(query)[0].text, body.replace('(trap)', '(next)'))
    writeFileSync(file, source.replace('### Nested', '# Nested'))
    assert.deepEqual(select(query), [])
    writeFileSync(file, source)
    assert.equal(select(query)[0].text, body)
  }
  {
    const file = join(dir, 'values.csv')
    const source = 'id,name\r\n0012,"a,b"\r\n'
    const view = '(csv (row "id" "name") (row "0012" "a,b"))'
    const limit = Buffer.byteLength(view) + 1
    assert.equal(session.document(file, source, {limit}).source, view + '\n')
    assert.throws(() => session.document(file, source, {limit: limit - 1}), /values\.csv: CSV view exceeds output limit/)
    writeFileSync(file, source, {flag: 'wx'})
    const select = selectionSession(session, [file])
    const query = '(column (where (rows csv) id "0012") name)'
    const [cell] = select(query)
    assert.equal(cell.text, '"a,b"')
    assert.equal(cell.path, file + '#sexp')
    assert.deepEqual(cell.original, {path: file, start: 14, end: 19})
    assert.equal(cell.start, view.indexOf('"a,b"'))
    assert.equal(cell.end, cell.start + 5)
    const [hit] = select('(form row "0012")')
    assert.equal(hit.path, file + '#sexp')
    assert.equal(hit.start, view.indexOf('(row "0012"'))
    assert.equal(hit.text, view.slice(hit.start, hit.end))
    assert.equal(command('select', '--spans', '(form row "0012")', 'values.csv').stdout,
      '(span "values.csv#sexp" ' + hit.start + ' ' + hit.end + ')\n')
    assert.throws(() => run(['--write', '(remove (form row))', file], session, assert.fail), /CSV views are read-only/)
    assert.equal(readFileSync(file, 'utf8'), source)
    writeFileSync(file, '🍋"')
    assert.throws(() => select('(atom missing)'), /values\.csv: invalid CSV at UTF-16 offset 2/)
    writeFileSync(file, 'id\n0021')
    assert.equal(select('(form row "0021")')[0].text, '(row "0021")')
    assert.throws(() => select(query), /Unknown column csv\.name/)
    writeFileSync(file, 'name,id\nchanged,0012')
    assert.deepEqual(select(query).map(hit => hit.text), ['"changed"'])
    rmSync(file)
  }
  const large = ';' + '🙂'.repeat(20000) + '\n(fn name [] unit/T ())'
  writeFileSync(join(dir, 'large.dx'), large, {flag: 'wx'})
  const match = command('select', '(form fn name)', 'large.dx')
  assert.equal(match.stdout, 'large.dx:2:1: (fn name [] unit/T ())\n', match.stderr)
  const compact = [
    '(fn demo [] i32/T',
    '  ; (let/* [(old 0)] old)',
    '  (let/* [(s "(let/* [(x 1)] x)") (y (let/* [(x 2)] x))] y))',
    '',
  ]
  const expanded = [
    ...compact.slice(0, 2),
    '  (let/* [',
    '    (s "(let/* [(x 1)] x)")',
    '    (y (let/* [',
    '      (x 2)]',
    '      x))]',
    '    y))',
    '',
  ]
  writeFileSync(path, compact.join('\r\n'))
  assert.equal(command('fmt', '--check', 'code.dx').status, 1)
  assert.equal(command('fmt', 'code.dx').status, 0)
  assert.equal(read(), expanded.join('\r\n'))
  assert.equal(command('fmt', '--check', 'code.dx').status, 0)
  const malformed = '#!/usr/bin/env dx\r\n(let/* [(x 1)] 🙂]'
  writeFileSync(path, malformed)
  for (const mode of [[], ['--check']]) {
    const failed = command('fmt', ...mode, 'code.dx')
    assert.equal(failed.status, 1)
    assert.equal(failed.stderr, "code.dx:2:17: expected ')', found ']'\n")
    assert.equal(read(), malformed)
  }
  const guide = join(dir, 'example.md')
  const blocks = ['  Keep prose.', '```dx', '(a', 'b', '```', '```js', '(a', 'b', '```', '']
  writeFileSync(guide, blocks.join('\r\n'), {flag: 'wx'})
  const second = join(dir, 'second file.dx')
  writeFileSync(second, compact.join('\r\n'), {flag: 'wx'})
  const paths = ['example.md', 'code.dx', 'second file.dx']
  const diagnostic = "code.dx:2:17: expected ')', found ']'\n"
  for (const mode of [[], ['--check']]) {
    const failed = command('fmt', ...mode, ...paths)
    assert.equal(failed.status, 1)
    assert.equal(failed.stdout, '')
    assert.equal(failed.stderr, mode.length ? 'example.md\n' + diagnostic + 'second file.dx\n' : diagnostic)
    assert.equal(readFileSync(guide, 'utf8'), blocks.join('\r\n'))
    assert.equal(read(), malformed)
    assert.equal(readFileSync(second, 'utf8'), compact.join('\r\n'))
  }
  writeFileSync(path, expanded.join('\r\n'))
  assert.equal(command('fmt', ...paths).status, 0)
  blocks[3] = '  b'
  assert.equal(readFileSync(guide, 'utf8'), blocks.join('\r\n'))
  assert.equal(readFileSync(second, 'utf8'), expanded.join('\r\n'))
  assert.equal(command('fmt', '--check', ...paths).status, 0)
  comparePatch('🙂 (g x x)(g x) ; hi\r\n', '(replace (enclosing (form g) (atom x)) [🙂])',
    '🙂 [🙂][🙂] ; hi\r\n')
  comparePatch('(g)(g)', '(replace (form g) atom)', /merge/)
  comparePatch('x(g)y', '(remove (form g))', /merge/)
  comparePatch('(g)(g)', '(remove (form g))', '')
  comparePatch('(g) (g)', '(remove (inside (file "code.dx") (form g)))', ' ')
  comparePatch('🙂 (g)x(g) ; keep\r\n', '(patch (remove (form g)) (replace (atom x) (g)))', '🙂 (g) ; keep\r\n')
  comparePatch('(g x)', '(patch (remove (form g)) (replace (atom x) y))', /Overlapping/)
  comparePatch('(g x)', '(remove (form g) y)', /Expected/)
  comparePatch('(g (g))', '(replace (form g) [1])', /Overlapping/)
  comparePatch('(g) (g)tail', '(replace (form g) atom)', /merge/)
  comparePatch('abc', '(replace (atom missing) x)', 'abc')
  comparePatch('a b c', '(replace (any (atom b) (atom a) (at 0)) x)', 'x x c')
  comparePatch('(f x)', '(replace (any (form f) (atom x)) x)', /Overlapping/)
  const wide = '🙂'.repeat(17000)
  comparePatch('x x', '(replace (atom x) "' + wide + '")', '"' + wide + '" "' + wide + '"')
  const swap = '(patch (replace (atom y) x) (replace (atom x) y))'
  comparePatch('🙂 x y x ; x\r\n', swap, '🙂 y x y ; x\r\n')
  comparePatch('x z', '(patch (replace (atom x) y) (replace (atom y) z))', 'y z')
  comparePatch('x y', '(patch (replace (atom x) "' + wide + '") (replace (atom y) [y]))', '"' + wide + '" [y]')
  comparePatch('x (f y)', '(patch (replace (atom x) a) (replace (form f) b) (replace (atom y) c))', /Overlapping/)
  comparePatch('x', '(patch (replace (atom x) y) (replace (at 0) y))', /Overlapping/)
  comparePatch('(x)(y)', '(patch (replace (form x) a) (replace (form y) b))', /merge/)
  comparePatch('x', '(patch (replace (atom x) a) (replace (atom y) b c))', /Expected/)
  comparePatch('x', '(patch)', /Expected/)
  comparePatch('x', '(patch (atom x))', /Expected/)
  comparePatch('x', '(patch (replace (inside (file "code.dx") (atom x)) a) (replace (atom y) b))', /file scope/)
  comparePatch('x', '(patch (replace (rows Row) a))', /local struct/)
  comparePatch('(struct Row [(x i32/T)]) (new Row 1) y',
    '(patch (replace (column (rows Row) x) 2) (replace (atom y) z))',
    '(struct Row [(x i32/T)]) (new Row 2) z')
  comparePatch('x y', '(patch (replace (inside (file "code.dx") (atom x)) a) (replace (inside (file "code.dx") (atom y)) b))', 'a b')
  writeFileSync(path, 'x y')
  const swapPreview = command('select', '--json', swap, 'code.dx')
  assert.equal(swapPreview.status, 0, swapPreview.stderr)
  assert.equal(read(), 'x y')
  const written = command('select', '--write', '--json', swap, 'code.dx')
  assert.equal(written.status, 0, written.stderr)
  assert.equal(written.stdout, swapPreview.stdout)
  assert.equal(read(), 'y x')
  for (const flag of ['--forms', '--spans']) {
    assert.throws(() => run([flag, swap, path], session), /read-only/)
  }
  const src = [
    '; (fn f (g x))',
    '(fn (f T) [(x T)] T',
    '  (do "(g 🙂)" (g (g x))))',
    '(fn/private h [] i32/T (g 1))',
    '',
  ].join('\r\n')
  writeFileSync(path, src)
  compareSpans('(nth (form fn) 2 0 0)', '(nth (form g) -1)')
  assert.deepEqual(query('(nth (form fn f) 2 0 0)').map(m => m.text), ['x'])
  assert.equal(command('select', '--forms', '(nth (form fn/private h) -1)', 'code.dx').stdout, '(g 1)\n')
  compareSpans('(form fn f)', '(inside (child (form fn f) (form do)) (form g))',
    '(child (form fn f) (form do) (form g))', '(child (form fn f) (form g))',
    '(inside (form fn f) (child (form g) (atom x)))', '(enclosing (form fn) (atom g))')
  const result = command('select', '--json', '(inside (child (form fn f) (form do)) (form g))', 'code.dx')
  assert.equal(result.status, 0, result.stderr)
  const matches = result.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(matches.map(m => [m.path, m.line, m.column, m.text]),
    [['code.dx', 3, 15, '(g (g x))'], ['code.dx', 3, 18, '(g x)']])
  for (const m of matches) assert.equal(src.slice(m.start, m.end), m.text)
  assert.equal(query('(child (form fn f) (form g))').length, 0)
  assert.equal(query('(child (form fn f) (form do) (form g))').length, 1)
  assert.equal(query('(inside (form fn f) (child (form g) (atom x)))').length, 1)
  assert.equal(query('(inside (form fn/private h) (form g))').length, 1)
  assert.equal(query('(inside (form fn f) (atom list))').length, 0)
  assert.equal(query('(child (form fn f) (form) (form x))').length, 1)
  assert.equal(query('(replace (inside (form fn f) (atom g)) z)').length, 2)
  assert.equal(read(), src)
  assert.throws(() => query('--write', '(replace (form g) x)'), /Overlapping/)
  assert.throws(() => query('--write', '(replace (form fn f) x y)'), /Expected/)
  assert.throws(() => query('--write', '(replace (form fn f) ('), /unclosed/)
  assert.throws(() => query('(unknown g)'), /selector/)
  assert.throws(() => query('--write', '(form fn)'), /requires/)
  assert.equal(read(), src)
  const link = join(dir, 'link.dx')
  symlinkSync(path, link)
  assert.throws(() => run(['--write', '(replace (atom g) z)', link], session), /link/)
  assert.equal(query('--write', '(replace (inside (form fn f) (atom g)) z)').length, 2)
  assert.equal(read(), src.replace('(g (g x))', '(z (z x))'))
  const literal = command('select', '--write', '(replace (inside (form fn/private h) (atom 1)) "🙂")', 'code.dx')
  assert.equal(literal.status, 0, literal.stderr)
  assert.equal(read(), src.replace('(g (g x))', '(z (z x))').replace('(g 1)', '(g "🙂")'))
  assert.throws(() => query('(form fn) (form g)'), /one selector/)
  assert.equal(query('(atom g)').length, 1)
  writeFileSync(path, '(a(b)c)')
  assert.throws(() => query('--write', '(replace (form b) x)'), /merge/)
  assert.equal(read(), '(a(b)c)')

  writeFileSync(path, src)
  assert.deepEqual(query('(enclosing (form fn) (atom g))'), query('(form fn f)'))
  assert.deepEqual(query('(enclosing (form fn f) (child (form g) (atom x)))'), query('(form fn f)'))
  assert.equal(query('(enclosing (form fn) (atom 🙂))').length, 0)
  assert.equal(query('(enclosing (form fn) (form fn))').length, 0)
  assert.throws(() => query('(enclosing (atom f) (atom g))'), /Expected .*enclosing/)
  assert.throws(() => query('(enclosing (form fn))'), /Expected .*enclosing/)
  const scoped = '(box (box [hit hit]) hit) (box (box hit)) hit (box "hit") ; hit'
  writeFileSync(path, scoped)
  const enclosing = '(enclosing (form box) (atom hit))'
  compareSpans(enclosing, '(enclosing (form box) (form box))', '(inside (form box) (atom hit))')
  assert.deepEqual(query(enclosing).map(m => m.text), ['(box (box [hit hit]) hit)', '(box [hit hit])', '(box hit)'])
  assert.throws(() => query('--write', `(replace ${enclosing} x)`), /Overlapping/)
  assert.equal(read(), scoped)
  query('--write', '(replace (enclosing (form box) (child (form box) (atom hit))) (box done))')
  assert.equal(read(), '(box done) (box (box done)) hit (box "hit") ; hit')
  writeFileSync(path, '(box (hit)')
  assert.throws(() => query(enclosing), /unclosed/)
  writeFileSync(path, '(box ' + '['.repeat(4000) + 'hit' + ']'.repeat(4000) + ')')
  compareSpans(enclosing, '(at 4)', '(at 4005)')
  assert.equal(query('(at 4)')[0].text, read())
  assert.equal(query('(at 4005)')[0].text, 'hit')
  const nested = []
  assert.equal(run(['--spans', '(path 4005)', path], session, line => nested.push(line)), 4002)
  assert.equal(nested.at(-1), `(span ${JSON.stringify(path)} 4005 4008)`)
  assert.equal(query(enclosing)[0].text, read())

  const table = [
    '(struct Log [(topic text/T) (state Status) (count i32/T)])',
    '(new Log "alpha" (variant Status ; comment',
    '  Ready) 3)',
    '(new Log "alpha" (variant Status Pending) 3)',
    '(new Log "beta" (variant Status Ready) (+ 1 2))',
  ].join('\n')
  writeFileSync(path, table)
  const ready = '(where (rows Log) state (variant Status Ready))'
  compareSpans('(rows Log)', ready, `(column ${ready} topic)`)
  assert.deepEqual(query(`(column ${ready} topic)`).map(m => m.text), ['"alpha"', '"beta"'])
  assert.equal(query('(where (rows Log) count 3)').length, 2)
  assert.equal(query('(where (rows Log) topic alpha)').length, 0)
  assert.equal(query('(rows Log)').length, 3)
  assert.throws(() => query('(rows Other)'), /local struct/)
  assert.throws(() => query('(column (rows Log) typo)'), /Unknown column/)
  assert.throws(() => query('(where (rows Log) state)'), /Expected/)
  const patch = `(replace (column (where ${ready} topic "alpha") count) 4)`
  assert.equal(query(patch)[0].text, '3')
  assert.equal(read(), table)
  query('--write', patch)
  assert.equal(read(), table.replace('Ready) 3', 'Ready) 4'))
  for (const bad of ['(new Log "short")', '(new Log {topic "x"})']) {
    writeFileSync(path, table + '\n' + bad)
    assert.throws(() => query('--write', patch), /positional/)
    assert.equal(read(), table + '\n' + bad)
  }

  const broken = '(fn f [] i32/T\r\n  (+ 1 2 ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)"'
  const fixed = broken.replace('2 ;', '2)) ;') + ')'
  writeFileSync(path, broken)
  const streamFix = (...args) => spawnSync(dx, ['fix', ...flags, ...args, '-'],
    {cwd: dir, input: broken, encoding: 'utf8'})
  assert.equal(streamFix().stdout, fixed)
  const edits = "code.dx:2:9: insert '))'\ncode.dx:4:22: insert ')'\n"
  assert.equal(session.repair('code.dx', broken, true), edits)
  assert.equal(streamFix('--edits').stdout, edits.replaceAll('code.dx', '<stdin>'))
  assert.equal(command('fix', '--edits', 'code.dx').stdout, edits)
  assert.equal(command('fix', '--edits', '--write', 'code.dx').status, 1)
  assert.equal(command('fix', '--write', '--edits', 'code.dx').status, 1)
  assert.equal(read(), broken)
  // A downstream reader can finish before it consumes the complete source.
  for (const mode of ['fix', 'fmt']) {
    const child = spawn(dx, [mode, ...flags, '-'], {cwd: dir})
    child.stdout.destroy()
    let errors = ''
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
    child.stdin.end(fixed)
    const [status] = await once(child, 'close')
    assert.equal(status, 1)
    assert.equal(errors, '')
  }
  assert.equal(streamFix('--write').status, 1)
  const preview = command('fix', 'code.dx')
  assert.equal(preview.status, 0, preview.stderr)
  assert.equal(preview.stdout, fixed)
  assert.equal(read(), broken)
  assert.equal(command('fix', '--write', 'code.dx').status, 0)
  assert.equal(read(), fixed)
  assert.equal(query('(form fn g)').length, 1)
  assert.equal(command('fix', 'code.dx').stdout, fixed)
  assert.equal(query('--write', '(replace (child (form fn f) (form +)) (+ 1 3))')[0].text, '(+ 1 2)')
  assert.equal(read(), fixed.replace('1 2', '1 3'))
  assert.equal(repair('(f [{x 1'), '(f [{x 1}])')
  assert.throws(() => repair('(f\n x'), /ambiguous/)
  assert.throws(() => repair('(f\n(x)'), /unclear/)
  assert.throws(() => repair('(f [x)'), /expected/)
  const missingPair = '(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2)] ; ]\n    answer))'
  writeFileSync(path, missingPair)
  assert.equal(command('fix', '--edits', 'code.dx').stdout, "code.dx:2:32: insert ')'\n")
  const pairPreview = command('fix', 'code.dx')
  assert.equal(pairPreview.status, 0, pairPreview.stderr)
  assert.equal(pairPreview.stdout, missingPair.replace('2)]', '2))]'))
  assert.equal(read(), missingPair)
  assert.equal(command('fix', '--write', 'code.dx').status, 0)
  assert.equal(read(), pairPreview.stdout)
  assert.equal(command('check', 'code.dx').status, 0)
  assert.equal(repair('(let/* [(x "a ] b"] x)'), '(let/* [(x "a ] b")] x)')
  for (const ambiguous of ['(f [(x 1] x)', '(let/* [(x] x)', '(let/* [(x 1 2] x)', '(let/* [(x (+ 1 2] x)']) {
    assert.throws(() => repair(ambiguous), /expected/)
  }
  assert.throws(() => repair('(f "open'), /unterminated/)
  assert.throws(() => repair('#!dx\r\n(🙂]'), /code\.dx:2:3: expected/)
  writeFileSync(path, '(f :')
  const invalidList = command('fix', '--edits', 'code.dx')
  const invalid = command('fix', '--write', 'code.dx')
  assert.equal(invalidList.status, 1)
  assert.equal(invalidList.stdout, '')
  assert.equal(invalidList.stderr, invalid.stderr)
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /code\.dx:1:4: expected a name/)
  assert.equal(read(), '(f :')
  writeFileSync(path, '(fn f [] i32/T\n 1')
  assert.equal(command('fix', '--write', 'code.dx').status, 1)
  assert.equal(read(), '(fn f [] i32/T\n 1')
  checkTypedPatch()
  checkSourceOutput()
  checkReplacementPermissions()
} finally {
  rmSync(dir, {recursive: true, force: true})
}
