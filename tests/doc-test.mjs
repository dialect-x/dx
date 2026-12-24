import {catalogReader} from '../tools/documentation.mjs'
import {localCompiler} from '../tools/local-compiler.mjs'
import {testCachePath} from '../tools/test-compiler.mjs'
import {guidePages} from './guide.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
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
  const reader = catalogReader(compiler)
  const padded = 'x'.repeat(32767) + '🙂'
  const opening = padded + '\r\n~~~dx\r\n'
  const body = '(test "' + padded + '"\r\ntrue)\r\n'
  const markdown = opening + body + '~~~\r\n'
  assert.deepEqual(reader.examples(markdown, padded), [[1, 2, opening.length, opening.length + body.length]])
  assert.equal(reader.format('notes.MD', markdown), markdown.replace('true)', '  true)'))
  assert.equal(reader.format('clean.dx', '(a)'), '(a)')
  assert.equal(reader.format('blank.dx', ' \t'), '')
  assert.throws(() => reader.format('input.dx', '🙂]'), {message: "input.dx:1:2: unexpected ']'"})
  assert.throws(() => reader.format('notes.md', '🙂\udfff'),
    {name: 'Error', message: 'unpaired UTF-16 surrogate in source at offset 2'})
  for (const operation of ['catalog', 'examples', 'exampleSource']) {
    assert.throws(() => reader[operation]('🙂\udfff'),
      {name: 'Error', message: 'unpaired UTF-16 surrogate in source at offset 2'})
  }
  assert.throws(() => reader.examples(markdown, 'x\ud800'),
    {name: 'Error', message: 'unpaired UTF-16 surrogate in term at offset 1'})
  assert.throws(() => reader.catalog({length: -1}, 'std/example'), TypeError)
  assert.throws(() => reader.catalog('', 'std/example', {term: 'x\ud800'}),
    {name: 'Error', message: 'unpaired UTF-16 surrogate in term at offset 1'})
  assert.throws(() => reader.examples(markdown, 42), TypeError)
  assert.deepEqual(reader.examples(markdown, 'missing'), [])

  const examples = join(cwd, 'builtins')
  mkdirSync(examples)
  execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
    '--dir', examples, '--dir', join(repo, 'tools/builtin'), join(repo, 'tools/offline/operation-example.wasm')])
  const builtins = name => readdirSync(examples).filter(file => file.startsWith(name + '-')).sort()
    .map(file => readFileSync(join(examples, file), 'utf8'))
  // Keep the pre-seed renderer in sync even when a query includes both source and built-in operations.
  const doc = '; @module\r\n; Index.\r\n\r\n; Keeps "x".\r\n; Uses ΟΣ.\r\n(fn get [] i32/T 1)\r\n'
  function checkoutCatalog(source, name, {symbol = '', term, sexp, local, extra = []}) {
    const args = ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
    const help = join(repo, 'tools/offline/help.wasm')
    const format = sexp ? 'sexp' : 'plain'
    if (term) {
      const dir = mkdtempSync(join(cwd, 'catalog '))
      const operations = join(dir, 'operations')
      mkdirSync(operations)
      const leaf = basename(name)
      writeFileSync(join(dir, leaf + '.dx'), source, {flag: 'wx'})
      extra.forEach((body, i) => writeFileSync(join(operations, leaf + '-' + i + '.dx'), body, {flag: 'wx'}))
      args.push('--dir', dir, '--dir', operations, help, 'library', format, term)
    } else {
      args.push(help, format, local ? 'file' : 'module', name, symbol, ...extra)
    }
    const result = spawnSync('wasmtime', args, {encoding: 'utf8', input: source})
    if (term && result.status === 2) {
      assert.equal(result.stderr, 'No standard library documentation matches ' + term + '.\n')
      return ''
    }
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.slice(0, -1)
  }
  function compareCatalog(name, query) {
    for (const sexp of [false, true]) {
      const options = {...query, sexp}
      assert.equal(reader.catalog(doc, name, options), checkoutCatalog(doc, name, options))
    }
  }
  for (const query of [{local: true}, {extra: builtins('array'), term: 'STD/array/G'},
    {term: 'ος'}, {term: 'οσ'}, {term: 'missing'}]) compareCatalog('std/array', query)
  for (const [name, symbol] of [['array', 'get'], ['text', 'format'], ['i32', 'less-equal-unsigned'], ['i64', 'greater-unsigned']]) {
    const extra = builtins(name)
    for (const query of [{extra}, {extra, symbol}, {extra, term: name + '/' + symbol}]) compareCatalog('std/' + name, query)
  }

  const check = (...paths) => spawnSync(join(repo, 'tools/check-docs.sh'), paths, {cwd, encoding: 'utf8'})
  const combined = (...args) => {
    const {status, stdout, stderr} = check('--links', '--all-first', ...args)
    return [status, stdout, stderr]
  }
  writeFileSync(join(cwd, 'valid.dx'), '#!/usr/bin/env dx\n; Reads.\n(fn read [] i32/T 1)', {flag: 'wx'})
  const valid = check('valid.dx')
  assert.equal(valid.status, 0, valid.stderr)
  assert.equal(valid.stdout, '1 documented dX declarations\n')
  writeFileSync(join(cwd, 'bad.dx'), '; @module\r\n; Attached.\r\n(fn f [] unit/T ())\r\n(struct Empty [])', {flag: 'wx'})
  const rejected = check('bad.dx')
  assert.equal(rejected.status, 1)
  assert.equal(rejected.stdout, '')
  assert.equal(rejected.stderr, 'bad.dx:1: expected a detached module header\n' +
    'bad.dx:3: expected a documentation summary for fn\nbad.dx:4: expected a documentation summary for struct\n')

  mkdirSync(join(cwd, 'guide'))
  const helper = join(cwd, 'guide/helper.dx')
  writeFileSync(helper, '(fn n [] i32/T 42)')
  const index = join(cwd, 'index.md')
  writeFileSync(index, '# Start\n[notes](guide/notes.md#tpoic)\n', {flag: 'wx'})
  writeFileSync(entry, '# Topic\n[back](../index.md#start) and [gone](missing.md)\n', {flag: 'wx'})
  const broken = check('--links')
  assert.equal(broken.status, 1)
  assert.equal(broken.stdout, '')
  assert.equal(broken.stderr, 'guide/notes.md:2: missing.md: missing file or directory\n' +
    'index.md:2: guide/notes.md#tpoic: missing heading in guide/notes.md (did you mean #topic?)\n')
  // A failed full check keeps file order and suppresses errors from the selection and index.
  const last = join(cwd, 'last.md')
  writeFileSync(last, '[gone](gone.md)\n', {flag: 'wx'})
  assert.deepEqual(combined('--from', 'absent.md', 'index.md', 'unknown'),
    [1, '', broken.stderr + 'last.md:1: gone.md: missing file or directory\n'])
  rmSync(last)
  writeFileSync(index, '# Start\n[bad](guide/helper.dx#L2)\n')
  const bounds = check('--links', 'index.md')
  assert.equal(bounds.status, 1)
  assert.equal(bounds.stderr, 'index.md:2: guide/helper.dx#L2: invalid source line\n')
  writeFileSync(index, '# Start\n[notes](guide/notes.md#topic)\n[source](guide/helper.dx#L1)\n')
  const focused = check('--links', 'index.md')
  assert.equal(focused.status, 0, focused.stderr)
  assert.equal(focused.stdout, '2 local links, 2 fragments in 1 Markdown file\n')
  assert.deepEqual(combined('index.md'), [1, '', 'guide/notes.md:2: missing.md: missing file or directory\n'])

  const readme = join(cwd, 'guide/README.md')
  writeFileSync(readme, '# Guide\n[notes](notes.md#topic)\n[back](../index.md)\n', {flag: 'wx'})
  writeFileSync(entry, '# Topic\n[back](../index.md#start)\n')
  writeFileSync(index, '# Start\n[guide](guide)\n![preview](guide/notes.md)\n')
  const through = check('--links', '--from', './index.md', '--depth', '2', file)
  assert.equal(through.status, 0, through.stderr)
  assert.equal(through.stdout, '1 local link, 1 fragment in 1 Markdown file\n')
  const orphan = join(cwd, 'guide/alone.md')
  writeFileSync(orphan, '[self](#alone)\n\n# Alone\n', {flag: 'wx'})
  const tooFar = check('--links', '--from', 'index.md', '--depth', '1', 'guide')
  assert.equal(tooFar.status, 1)
  assert.equal(tooFar.stderr, 'guide/alone.md: unreachable from index.md\n' +
    'guide/notes.md: 2 links from index.md (maximum 1)\n')
  const all = '6 local links, 3 fragments in 4 Markdown files\n'
  // Routes can cross unselected pages and only the selected pages require a route.
  assert.deepEqual(combined('--from', './index.md', '--depth', '2', file, 'guide/./notes.md'),
    [0, all + through.stdout, ''])
  assert.deepEqual(combined('--from', 'index.md', '--depth', '1', 'guide'), [1, all, tooFar.stderr])
  const depthOnly = check('--links', '--depth', '1')
  assert.equal(depthOnly.status, 1)
  assert.equal(depthOnly.stderr, '--depth requires --from\n')
  assert.deepEqual(combined('--depth', '1'), [1, all, depthOnly.stderr])
  const missing = check('--links', '--from', 'guide/helper.dx', 'index.md')
  assert.equal(missing.status, 1)
  assert.equal(missing.stderr, 'guide/helper.dx: expected a Markdown index\n')
  assert.deepEqual(combined('--from', 'guide/helper.dx', 'absent', 'index.md'),
    [1, all, 'absent: expected a Markdown file or directory\n' + missing.stderr])

  writeFileSync(entry, source)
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
  const docs = run(0, join(repo, 'tests/comment.test.dx'), join(repo, 'README.md'), join(plugin, 'skills/dx/SKILL.md'),
    ...guidePages(guides).map(name => join(guides, name)))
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
