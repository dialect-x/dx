import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed] = process.argv
if (flag !== '--compiler' || !seed || process.argv.length !== 4) {
  throw new Error('Usage: node tests/launcher.mjs --compiler FILE.wasm')
}
const repo = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx launcher '))
const checkout = join(work, 'checkout')
const dx = join(checkout, 'dx')
const app = join(work, 'app')
const provider = join(work, 'provider')
const bin = join(work, 'bin')
const compiler = join(work, 'trusted compiler.wasm')
const env = {PATH: bin, DX_COMPILER: compiler, HOME: work, GIT_CONFIG_NOSYSTEM: '1'}

function invoke(args, {status = 0, input, selected = compiler} = {}) {
  const result = spawnSync(dx, args, {cwd: app, input, encoding: 'utf8', env: {...env, DX_COMPILER: selected}})
  assert.equal(result.status, status, args.join(' ') + '\n' + result.stdout + result.stderr)
  if (status) assert.equal(result.stdout, '')
  else assert.equal(result.stderr, '')
  return status ? result.stderr : result.stdout
}

try {
  for (const dir of [checkout, app, provider, bin]) mkdirSync(dir)
  // Exercise the public launcher without MoonBit sources, installed packages or a warm build.
  for (const file of ['dx', 'compiler', 'std', 'tools']) {
    cpSync(join(repo, file), join(checkout, file), {recursive: true, errorOnExist: true, force: false})
  }
  cpSync(resolve(seed), compiler, {errorOnExist: true, force: false})
  for (const tool of ['bash', 'cp', 'git', 'mktemp', 'rm', 'wasmtime']) {
    const path = execFileSync('bash', ['-c', 'type -P "$1"', 'find', tool], {encoding: 'utf8'}).trim()
    symlinkSync(resolve(path), join(bin, tool))
  }
  symlinkSync(process.execPath, join(bin, 'node'))
  const write = (file, text) => writeFileSync(join(app, file), text, {flag: 'wx'})
  write('dx.wasm', 'a project file is not a compiler')
  write('answer.dx', '(fn get [] i32/T 42)\n')
  write('main.dx', '(import std/cli)\n(import answer)\n(fn main [] unit/T (cli/println (answer/get)))\n')
  write('answer.test.dx', '(import answer)\n(test "answer" (= (answer/get) 42))\n')
  invoke(['check', 'main.dx'])
  invoke(['build', 'main.dx'])
  assert.ok(WebAssembly.validate(readFileSync(join(app, 'main.wasm'))))
  assert.equal(invoke(['run', 'main.dx']), '42\n')
  assert.match(invoke(['test']), /1 passed, 0 failed/)
  assert.equal(invoke(['type', 'main.dx', '3', '34']), '(-> i32/T)\n')
  assert.equal(invoke(['definition', 'main.dx', '3', '34']), join(app, 'answer.dx') + ':1:5\n')
  assert.equal(invoke(['search', '-l', 'answer/get', 'main.dx']), 'main.dx\n')
  assert.match(invoke(['select', '(form fn get)', 'answer.dx']), /answer.dx:1:1: \(fn get/)
  write('broken.dx', '(fn value [] i32/T 1\n')
  assert.equal(invoke(['fix', 'broken.dx']), '(fn value [] i32/T 1)\n')
  assert.equal(invoke(['locate', '0'], {input: '{"version":3,"sources":["answer.dx"],"mappings":"AAAA"}'}), 'answer.dx:1:1\n')

  const missing = join(work, 'missing.wasm')
  invoke(['check', '--compiler', compiler, 'main.dx'], {selected: missing})
  assert.match(invoke(['check', 'main.dx'], {selected: missing, status: 2}), /DX_COMPILER/)
  assert.match(invoke(['check', 'main.dx'], {selected: 'dx.wasm', status: 2}), /absolute path/)
  assert.match(invoke(['check', '--compiler', missing, 'main.dx'], {status: 2}), /--compiler/)
  for (const mode of ['check', 'build']) {
    assert.match(invoke([mode, '--stdio', 'main.dx'], {status: 2}), /standalone compiler.*--stdio/)
  }
  assert.match(invoke(['build', 'main.dx', '--format', 'wat'], {status: 2}), /standalone compiler/)
  assert.match(invoke(['run', '--source-map', 'main.dx'], {status: 2}), /without source maps/)
  invoke(['fmt', '--check', 'main.dx'], {selected: missing})

  const git = (...args) => execFileSync('git', ['-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
    '-c', 'core.hooksPath=/dev/null', ...args], {cwd: provider, env, encoding: 'utf8'}).trim()
  git('init', '-q')
  write('../provider/dx.lib', '(library "numbers" (expose math))')
  write('../provider/math.dx', '(fn get [] i32/T 7)')
  git('add', '.')
  git('commit', '-qm', 'Library')
  const commit = git('rev-parse', 'HEAD')
  write('dx.lib', '(library "app" (depend n (git "../provider" "' + commit + '")))')
  write('client.dx', '(import std/cli) (import n/math) (fn main [] unit/T (cli/println (math/get)))')
  assert.match(invoke(['fetch']), new RegExp(commit))
  rmSync(provider, {recursive: true})
  assert.equal(JSON.parse(invoke(['deps', '--json'])).libraries[1].git.commit, commit)
  assert.equal(invoke(['run', 'client.dx']), '7\n')
  assert.ok(!existsSync(join(checkout, '_build')))
  console.log('Ordinary dX commands passed with DX_COMPILER and no MoonBit toolchain')
} finally {
  rmSync(work, {force: true, recursive: true})
}
