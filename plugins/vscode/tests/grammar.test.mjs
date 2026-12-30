import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {test} from 'node:test'
import tm from 'vscode-textmate'
import oniguruma from 'vscode-oniguruma'

const require = createRequire(import.meta.url)
const json = async file => JSON.parse(await readFile(file, 'utf8'))

test('desktop, browser and Copilot contributions ship together', async () => {
  const {browser, main, contributes} = await json('package.json')
  const [language] = contributes.languages
  assert.deepEqual(language.extensions, ['.dx'])
  const config = await json(language.configuration)
  assert.equal(config.comments.lineComment, ';')
  assert.equal(new RegExp(config.wordPattern).exec('(math/get? x)')[0], 'math/get?')
  assert.ok((await json(contributes.snippets[0].path))['Define a function'])
  for (const file of [main, browser]) assert.ok((await readFile(file)).length > 0)
  const skill = await readFile(contributes.chatSkills[0].path, 'utf8')
  assert.match(skill, /^name: dx$/m)
  assert.equal(skill, await readFile('../dx-language/skills/dx/SKILL.md', 'utf8'))
  for (const name of ['editor', 'kit', 'protocol']) {
    const module = await WebAssembly.compile(await readFile('dist/' + name + '.wasm'))
    assert.deepEqual(WebAssembly.Module.imports(module), [])
  }
})

test('TextMate handles public and private forms, literals, escapes and whole symbols', async () => {
  await oniguruma.loadWASM(await readFile(require.resolve('vscode-oniguruma/release/onig.wasm')))
  const manifest = await json('package.json')
  const [contribution] = manifest.contributes.grammars
  const registry = new tm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
      createOnigString: value => new oniguruma.OnigString(value)
    }),
    loadGrammar: async () => json(contribution.path)
  })
  const grammar = await registry.loadGrammar(contribution.scopeName)
  function expect(line, fragment, expected) {
    const at = line.indexOf(fragment)
    assert.ok(at >= 0)
    const tokens = grammar.tokenizeLine(line, tm.INITIAL).tokens
    const token = tokens.find(t => t.startIndex === at && t.endIndex === at + fragment.length)
    assert.equal(token?.scopes.at(-1), expected + '.dx', fragment + ' in ' + line)
  }
  expect('#!/usr/bin/env dx', '#!/usr/bin/env dx', 'comment.line.shebang')
  expect('(export/fn (pick T) [(item T)] T item)', 'pick', 'entity.name.function')
  expect('(fn sum [] i32/T 3)', 'sum', 'entity.name.function')
  expect('(export/struct Row [])', 'Row', 'entity.name.type')
  expect('(import std/text :as t)', 'std/text', 'entity.name.namespace')
  expect('(t/trim "ok")', 't/trim', 'entity.name.function.call')
  expect('(let/* [(value true)] value)', 'let/*', 'keyword.control')
  expect('(if flag -3.5e+1 0)', '-3.5e+1', 'constant.numeric')
  expect('(f :active true)', ':active', 'constant.other.keyword')
  for (const symbol of ['true?', '01', '2x', 'read/write', 'x!']) {
    expect('(f ' + symbol + ')', symbol, 'variable.other')
  }
  expect('(f i32/T)', 'i32/T', 'support.type')
  expect('(f ";\\n") ; docs', '\\n', 'constant.character.escape')
  expect('(f ";\\n") ; docs', '; docs', 'comment.line.semicolon')
  registry.dispose()
})
