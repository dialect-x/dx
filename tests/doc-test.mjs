import {localCompiler} from '../tools/local-compiler.mjs'
import {declarations, moduleHeader, problem} from '../tools/documentation.mjs'
import {cacheDir} from '../tools/cache-dir.mjs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const standalone = process.env.DX_COMPILER || localCompiler()
assert.equal(moduleHeader('; @module\n; Attached.\n(x)'), undefined)
assert.equal(moduleHeader('; Ordinary.\n\n(x)'), undefined)
assert.equal(moduleHeader('; @module\r; Title.\r;\r;   More.').markdown, 'Title.\n\n  More.')
const [documented, detached, trailing, bare] = declarations([
  '; Parses `input`.',
  ';',
  '; @param input Text to parse.',
  '; @returns the parsed value.',
  '(fn parse [(input text/T)] text/T',
  '  (do (ignore ";)") ; internal',
  '    input)) ; Tail note.',
  '; Detached paragraph.',
  '',
  '(struct Detached [])',
  '(struct Empty []) ; An empty value.',
  '(struct Bare [])'
].join('\n'))
assert.equal(documented.markdown, 'Parses `input`.\n\n@param input Text to parse.\n@returns the parsed value.')
assert.equal(documented.tail, 'Tail note.')
assert.equal(problem(documented), undefined)
assert.match(problem(detached), /summary/)
assert.equal(problem(trailing), undefined)
assert.match(problem(bare), /summary/)
assert.match(problem({markdown: '; Redundant marker.'}), /single/)
assert.match(problem({markdown: 'Use to read a value.'}), /direct/)
assert.equal(problem({markdown: 'Example.\n```dx\n; A comment.\n```'}), undefined)
assert.match(problem({markdown: 'Reads a value.\n@returns one\n@returns two'}), /@returns/)
assert.match(problem({markdown: 'Reads a value.\n@returns'}), /@returns/)
assert.match(problem({markdown: 'Reads a value.\n@param x'}), /@param/)

assert.match(problem({markdown: 'Reads a value.\n@param x First.\n@param x Again.'}), /duplicate @param x/)
const [generic] = declarations([
  '; Applies a callback.',
  '; @param step Receives the current value.',
  '(fn (apply A) [(step (-> A A)) ; Ignore (fake A).',
  '  (value A) (label text/T :default ";)") ([x y] (pair/T A A)) (_ A)] A',
  '  (let local value (step local)))',
].join('\r\n'))
assert.equal(problem(generic), undefined)
assert.deepEqual([...generic.parameters], ['step', 'value', 'label'])
for (const name of ['old-name', 'A', 'fake', 'x', '_', 'local']) {
  assert.equal(problem({...generic, markdown: generic.markdown.replace('step', name)}), 'unknown @param ' + name)
}
assert.equal(problem({...generic, markdown: 'Example.\n~~~dx\n@param stale Example only.\n~~~'}), undefined)

const example = [
  'Reads a value.',
  '  ~~~dx', '; A comment.', '@param x', '  ~~~~',
  '````markdown', '```dx', '@returns', '```', '````',
  '@param x Input value.', '@returns the result.',
].join('\n')
assert.equal(problem({markdown: example}), undefined)
assert.match(problem({markdown: example + '\n@returns another result.'}), /@returns/)

const repo = fileURLToPath(new URL('../', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx docs '))
const file = 'guide/notes.md'
const entry = join(cwd, file)
function cache(index, path = entry) {
  const key = createHash('sha256').update((standalone ? 'standalone\0' : '') + path + '\0' + index).digest('hex')
  return join(cacheDir, 'dx-tests-v1', key + '.json')
}
function run(status, ...args) {
  const r = spawnSync(join(repo, 'dx'), ['test', ...args], {cwd, encoding: 'utf8'})
  assert.equal(r.status, status, r.stdout + r.stderr)
  return r
}
const source = [
  'Doc 🙂 (test "prose" false)',
  '````markdown', '```dx', '(test "quoted" false)', '```', '````',
  '~~~js', '(test "foreign" false)', '~~~',
  '```dx', '(import missing)', '; (test "comment" false)', '(unfinished', '```',
  '```dx', '(import helper)', '(fn/private value [] i32/T (helper/n))',
  '(test "same"', '  (= (value) 42))', '```',
  '  ~~~dx', '(import helper)', '(fn/private value [] i32/T 4)',
  '(test "same" [seed]', '  (= (value) (+ 4 seed)))', '  ~~~~',
].join('\r\n')
try {
  mkdirSync(join(cwd, 'guide'))
  const helper = join(cwd, 'guide/helper.dx')
  writeFileSync(helper, '(fn n [] i32/T 42)')
  writeFileSync(entry, source)
  assert.match(run(1, 'guide').stderr, /No tests found/)
  assert.equal(run(0, '--list', file).stdout,
    file + ':19:3 same\n' + file + ':25:3 same\n')
  const failure = run(1, file, '--cases', '3')
  assert.match(failure.stdout, /1 passed, 1 failed, 0 file errors/)
  assert.match(failure.stderr, /guide\/notes.md:25:3: FAIL same/)
  assert.match(failure.stderr, /case 2 of 3, replay with --seed 1 --cases 1/)
  assert.equal(run(1, '--seed', '1', '--cases', '1', file).stderr,
    failure.stderr.replace('case 2 of 3', 'case 1 of 1'))
  const unchanged = statSync(cache(2)).ino
  writeFileSync(entry, source.replace('(+ 4 seed)', '4'))
  assert.match(run(0, file).stdout, /2 passed/)
  assert.equal(statSync(cache(2)).ino, unchanged)
  writeFileSync(helper, '(fn n [] i32/T 41)')
  assert.match(run(1, file).stderr, /guide\/notes.md:19:3: FAIL same/)
  writeFileSync(entry, '\n' + source.replace('(= (value) 42)', '42').replace('(+ 4 seed)', '4'))
  const invalid = run(1, file)
  assert.match(invalid.stderr, /notes.md:20:3: test expects bool\/T, got i32\/T/)
  assert.match(invalid.stdout, /1 passed, 0 failed, 1 file error/)
  writeFileSync(entry, 'intro\n```dx\n(test "unfinished" true\n```')
  assert.match(run(1, file).stderr, /notes.md:3:1:/)

  const example = ['````text', '```dx', ' (ignored)', '```', '````', '~~~dx', '(test "x"', 'true)', '~~~'].join('\r\n')
  writeFileSync(entry, example)
  const fmt = spawnSync(join(repo, 'dx'), ['fmt', file], {cwd})
  assert.equal(fmt.status, 0, String(fmt.stderr))
  assert.equal(readFileSync(entry, 'utf8'), example.replace('true)', '  true)'))
  const module = 'guide/example.dx'
  const path = join(cwd, module)
  const annotated = [
    '; @example', '; ```dx', '; (test "detached" false)', '; ```', '',
    '; Doubles a number.',
    '; ```dx', '; (test "unmarked" false)', '; ```',
    '; @example', '; ~~~dx', '; (test "double" (= (twice 21) 42))', '; ~~~',
    '; @example', '; ```dx', '; (test "zero" (= (twice 0) 0))', '; ```',
    '(fn twice [(x i32/T)] i32/T (+ x x))',
    '(test "ordinary" true)',
  ].join('\r\n')
  writeFileSync(path, annotated, {flag: 'wx'})
  assert.equal(run(0, '--list', module).stdout,
    module + ':12:18 double\n' + module + ':16:16 zero\n' + module + ':19:18 ordinary\n')
  assert.match(run(0, module).stdout, /3 passed/)
  writeFileSync(path, annotated.replace('21)', '22)'))
  assert.match(run(1, module).stderr, /example.dx:12:18: FAIL double/)
  assert.match(run(0, '--filter', 'zero', module).stdout, /1 passed/)

  const overview = ['; @module', '; Arithmetic.', '; @example', '; ```dx',
    '; (test "header" (= (twice 1) 2))', '; ```', '', annotated].join('\r\n')
  writeFileSync(path, overview)
  const listing = run(0, '--list', module).stdout
  assert.match(listing, /example.dx:5:18 header/)
  assert.match(run(0, module).stdout, /4 passed/)

  // Compare a separate dX consumer's example spans with the actual test locations.
  const lines = [...listing.matchAll(/:(\d+):\d+ (?:header|double|zero)$/gm)].map(match => Number(match[1]))
  assert.equal(lines.length, 3)
  const consumer = join(cwd, 'consumer')
  mkdirSync(consumer)
  cpSync(join(repo, 'pkg/documentation'), join(consumer, 'documentation'), {recursive: true})
  writeFileSync(join(consumer, 'dx.lib'), '(library "reader" (depend doc (path "documentation")))', {flag: 'wx'})
  writeFileSync(join(consumer, 'location.test.dx'), `(import doc/tag)
(test "example locations agree with the runner"
  (let ranges (tag/examples ${JSON.stringify(overview)})
    (and (= (array/length ranges) ${lines.length})
      ${lines.map((line, i) => `(= (get (array/get ranges ${i}) start) ${line})`).join('\n      ')})))`, {flag: 'wx'})
  assert.match(run(0, 'consumer/location.test.dx').stdout, /1 passed/)

  // Exercise the packaged command through stdin without granting access to a source directory.
  const manual = input => spawnSync(join(repo, 'dx'), ['run', join(repo, 'pkg/manual.dx'), 'sample'], {
    cwd, input, encoding: 'utf8',
  })
  const page = manual(overview)
  assert.equal(page.status, 0, page.stderr)
  assert.match(page.stdout, /<title>sample<\/title>/)
  assert.match(page.stdout, /<h2>twice<\/h2>/)
  assert.doesNotMatch(page.stdout, /detached|\(\+ x x\)/)
  const invalidInput = manual(Buffer.from([0xff]))
  assert.equal(invalidInput.status, 1)
  assert.equal(invalidInput.stdout, '')
  assert.match(invalidInput.stderr, /cannot read UTF-8/)

  const guides = join(repo, '.claude/skills/dx/references')
  const docs = run(0, join(repo, 'README.md'),
    ...readdirSync(guides).filter(name => name.endsWith('.md')).map(name => join(guides, name)))
  assert.match(docs.stdout, /README\.md · /)
  assert.match(docs.stdout, /standard-library\.md · /)
} finally {
  rmSync(cache(0, join(cwd, 'consumer/location.test.dx')), {force: true})
  rmSync(cache(0, join(cwd, 'guide/example.dx')), {force: true})
  for (const index of [1, 2, 3]) rmSync(cache(index), {force: true})
  rmSync(cwd, {recursive: true, force: true})
}
