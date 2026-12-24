import {documentationReader} from '../tools/documentation.mjs'
import {localCompiler} from '../tools/local-compiler.mjs'
import {testCachePath} from '../tools/test-compiler.mjs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'dx docs ')))
const file = 'guide/notes.md'
const entry = join(cwd, file)
function cache(index) {
  return testCachePath(entry, index)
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
  const compiler = process.env.DX_COMPILER || localCompiler()
  const reader = documentationReader(compiler)
  const padded = 'x'.repeat(32767) + '🙂'
  const opening = padded + '\r\n~~~dx\r\n'
  const body = '(test "' + padded + '"\r\ntrue)\r\n'
  const markdown = opening + body + '~~~\r\n'
  assert.deepEqual(reader.examples(markdown, padded), [[1, 2, opening.length, opening.length + body.length]])
  for (const operation of ['examples', 'exampleSource']) {
    assert.throws(() => reader[operation]('🙂\udfff'),
      {name: 'Error', message: 'unpaired UTF-16 surrogate in source at offset 2'})
  }
  assert.throws(() => reader.examples(markdown, 'x\ud800'),
    {name: 'Error', message: 'unpaired UTF-16 surrogate in term at offset 1'})
  assert.throws(() => reader.examples({length: -1}), TypeError)
  assert.throws(() => reader.examples(markdown, 42), TypeError)
  assert.deepEqual(reader.examples(markdown, 'missing'), [])

  mkdirSync(join(cwd, 'guide'))
  const helper = join(cwd, 'guide/helper.dx')
  writeFileSync(helper, '(fn n [] i32/T 42)')
  writeFileSync(entry, source, {flag: 'wx'})
  assert.match(run(1, 'guide').stderr, /No tests found/)
  assert.equal(run(0, '--jobs', '2', '--list', file).stdout,
    file + ':19:3 same\n' + file + ':25:3 same\n')
  // Inspect the general runner’s per-fence cache independently of installed native helpers.
  const general = (status, ...args) => {
    const result = spawnSync(process.execPath, [join(repo, 'tools/test.mjs'), '--compiler', compiler, file, ...args],
      {cwd, encoding: 'utf8'})
    assert.equal(result.status, status, result.stdout + result.stderr)
    return result
  }
  const failure = general(1, '--cases', '3')
  assert.match(failure.stdout, /1 passed, 1 failed, 0 file errors/)
  assert.match(failure.stderr, /guide\/notes.md:25:3: FAIL same/)
  assert.match(failure.stderr, /case 2 of 3, replay with --seed 1 --cases 1/)
  assert.equal(run(1, '--seed', '1', '--cases', '1', file).stderr,
    failure.stderr.replace('case 2 of 3', 'case 1 of 1'))
  const unchanged = statSync(cache(2)).ino
  writeFileSync(entry, source.replace('(+ 4 seed)', '4'))
  assert.match(general(0).stdout, /2 passed/)
  assert.equal(statSync(cache(2)).ino, unchanged)
  writeFileSync(helper, '(fn n [] i32/T 41)')
  assert.match(run(1, file).stderr, /guide\/notes.md:19:3: FAIL same/)
  writeFileSync(entry, '\n' + source.replace('(= (value) 42)', '42').replace('(+ 4 seed)', '4'))
  const invalid = run(1, '--jobs', '2', file)
  assert.match(invalid.stderr, /notes.md:20:3: test expects bool\/T, got i32\/T/)
  assert.match(invalid.stdout, /1 passed, 0 failed, 1 file error/)
  writeFileSync(entry, 'intro\n```dx\n(test "unfinished" true\n```')
  assert.match(run(1, file).stderr, /notes.md:3:1:/)

  const example = ['````text', '```dx', ' (ignored)', '```', '````', '~~~dx', '(test "x"', 'true)', '~~~'].join('\r\n')
  writeFileSync(entry, example)
  const fmt = spawnSync(join(repo, 'dx'), ['fmt', '--compiler', compiler, file], {cwd})
  assert.equal(fmt.status, 0, String(fmt.stderr))
  assert.equal(readFileSync(entry, 'utf8'), example.replace('true)', '  true)'))
} finally {
  for (const index of [1, 2, 3]) rmSync(cache(index), {force: true})
  rmSync(cwd, {recursive: true, force: true})
}
