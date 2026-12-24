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
function cache(index, path = entry) {
  return testCachePath(path, index)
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
  for (const newline of ['\n', '\r']) {
    writeFileSync(path, overview.replaceAll('\r\n', newline))
    assert.equal(run(0, '--list', module).stdout, listing)
  }
  writeFileSync(path, overview)

  // Compare a separate dX consumer's example spans with the actual test locations.
  const lines = [...listing.matchAll(/:(\d+):\d+ (?:header|double|zero)$/gm)].map(match => Number(match[1]))
  assert.equal(lines.length, 3)
  const consumer = join(cwd, 'consumer')
  mkdirSync(consumer)
  writeFileSync(join(consumer, 'dx.lib'), '(library "reader")', {flag: 'wx'})
  writeFileSync(join(consumer, 'location.test.dx'), `(import std/comment)
(test "example locations agree with the runner"
  (let ranges (comment/examples ${JSON.stringify(overview)})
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

  const outline = '🙂\r\n# A\r\n~~~\n# Fake\n~~~\r\n  ## A\nlast'
  const section = (input, ...args) => spawnSync(join(repo, 'dx'), ['run', join(repo, 'pkg/section.dx'), ...args], {
    cwd, input, encoding: 'utf8',
  })
  const headings = section(outline)
  assert.equal(headings.status, 0, headings.stderr)
  assert.equal(headings.stdout, '2\t1\t#a\tA\n6\t2\t#a-1\tA\n')
  for (const [fragment, expected] of [['a', outline.slice(4)], ['#a-1', '  ## A\nlast']]) {
    const part = section(outline, fragment)
    assert.equal(part.status, 0, part.stderr)
    assert.equal(part.stdout, expected)
  }
  for (const flag of ['--search=', '--contains=']) {
    const scopedHeadings = section(outline, '#a-1', flag)
    assert.equal(scopedHeadings.status, 0, scopedHeadings.stderr)
    assert.equal(scopedHeadings.stdout, '6\t2\t#a-1\tA\n')
  }
  const sectionHelp = section(Buffer.from([0xff]), '--help')
  assert.equal(sectionHelp.status, 0, sectionHelp.stderr)
  assert.equal(sectionHelp.stdout.match(/\(default: ""\)/g)?.length, 2)
  const hits = section('# Straße\n## STRASSE\n# Straße\n', '--search', 'STRASSE')
  assert.equal(hits.status, 0, hits.stderr)
  assert.equal(hits.stdout, '1\t1\t#straße\tStraße\n2\t2\t#strasse\tSTRASSE\n3\t1\t#straße-1\tStraße\n')
  const scoped = section(outline, '--search', 'a', '#a-1')
  assert.equal(scoped.status, 0, scoped.stderr)
  assert.equal(scoped.stdout, '6\t2\t#a-1\tA\n')
  const noHeading = section(outline, '--search', 'fake')
  assert.equal(noHeading.status, 0, noHeading.stderr)
  assert.equal(noHeading.stdout, '')
  const fencedMatch = section(outline, '--contains', 'fake')
  assert.equal(fencedMatch.status, 0, fencedMatch.stderr)
  assert.equal(fencedMatch.stdout, '2\t1\t#a\tA\n')
  const mentions = section(outline, '--search', 'a-1', '--contains', 'LAST', '#a')
  assert.equal(mentions.status, 0, mentions.stderr)
  assert.equal(mentions.stdout, '6\t2\t#a-1\tA\n')
  const noScope = section(outline, '--search', 'a', '#fake')
  assert.equal(noScope.status, 1)
  assert.equal(noScope.stdout, '')
  assert.equal(noScope.stderr, 'section: unknown heading #fake\n')
  const missingHeading = section(outline, 'fake')
  assert.equal(missingHeading.status, 1)
  assert.equal(missingHeading.stdout, '')
  assert.equal(missingHeading.stderr, 'section: unknown heading #fake\n')
  const invalidSection = section(Buffer.from([0xff]))
  assert.equal(invalidSection.status, 1)
  assert.equal(invalidSection.stdout, '')
  assert.match(invalidSection.stderr, /cannot read UTF-8/)

  // Follow the public catalog to the example a plugin user receives.
  const marketplace = JSON.parse(readFileSync(join(repo, '.claude-plugin/marketplace.json'), 'utf8'))
  assert.equal(marketplace.name, 'dialect-x')
  const language = marketplace.plugins.find(plugin => plugin.name === 'dx-language')
  assert.equal(language?.source, './plugins/dx-language')
  const plugin = join(repo, language.source)
  assert.equal(JSON.parse(readFileSync(join(plugin, 'plugin.json'), 'utf8')).name, language.name)

  const guides = join(repo, '.claude/skills/dx/references')
  const docs = run(0, '--markdown', join(repo, 'tests/comment.test.dx'), join(repo, 'README.md'), join(plugin, 'skills/dx/SKILL.md'), guides)
  assert.match(docs.stdout, /comment\.test\.dx · /)
  assert.match(docs.stdout, /README\.md · /)
  assert.match(docs.stdout, /SKILL\.md · two rounds score six/)
  assert.match(docs.stdout, /standard-library[/\\]arrays\.md · /)
} finally {
  rmSync(cache(0, join(cwd, 'consumer/location.test.dx')), {force: true})
  rmSync(cache(0, join(cwd, 'guide/example.dx')), {force: true})
  for (const index of [1, 2, 3]) rmSync(cache(index), {force: true})
  rmSync(cwd, {recursive: true, force: true})
}
