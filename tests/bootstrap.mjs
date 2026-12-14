import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [seed, mode] = process.argv.slice(2)
if (!seed || (mode !== undefined && mode !== '--candidate') || process.argv.length > 4) {
  throw new Error('Usage: node tests/bootstrap.mjs SEED.wasm [--candidate]')
}

const repo = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx clean bootstrap '))
try {
  const cwd = join(work, 'checkout')
  const bin = join(work, 'bin')
  const guides = '.claude/skills/dx/references'
  mkdirSync(bin)
  mkdirSync(cwd)
  // Copy source inputs only, including local edits for pre-commit verification.
  for (const path of ['dx', 'tools', 'compiler', 'std', 'examples', 'tests', 'README.md', guides]) {
    cpSync(join(repo, path), join(cwd, path), {
      recursive: true, errorOnExist: true, force: false,
      filter: file => statSync(file).isDirectory() || file === join(repo, 'dx') || file.endsWith('.dx') ||
        file.endsWith('.md') || (path === 'tools' && file.endsWith('.mjs')),
    })
  }
  symlinkSync(process.execPath, join(bin, 'node'))
  for (const tool of ['bash', 'cp', 'mktemp', 'rm', 'wasmtime']) {
    const path = execFileSync('bash', ['-c', 'type -P "$1"', 'find', tool], {encoding: 'utf8'}).trim()
    symlinkSync(resolve(path), join(bin, tool))
  }
  const env = {HOME: work, PATH: bin}
  function run(command, ...args) {
    execFileSync(command, args, {cwd, env, stdio: 'inherit'})
  }
  function rebuild(input, name) {
    const output = join(work, name + '.wasm')
    run('node', 'tools/bootstrap.mjs', output, input)
    return output
  }
  const first = rebuild(resolve(seed), 'first')
  // An older seed may produce different bytes until the checkout's own emitter runs.
  const previous = mode === '--candidate' ? resolve(seed) : rebuild(first, 'second')
  const compiler = mode === '--candidate' ? first : rebuild(previous, 'third')
  assert.ok(readFileSync(previous).equals(readFileSync(compiler)), 'Compiler rebuild changed the Wasm bytes')
  console.log('Compiler reproduced byte for byte without MoonBit')
  env.DX_COMPILER = compiler
  run('./dx', 'test')
  const docs = readdirSync(join(cwd, guides)).filter(name => name.endsWith('.md')).map(name => join(guides, name))
  run('./dx', 'test', 'README.md', ...docs, 'examples/in-range.dx')
  run('./dx', 'build', '--source-map', 'examples/hello.dx', '-o', join(work, 'hello.wasm'))
  const greeting = execFileSync('wasmtime', [join(work, 'hello.wasm'), 'bootstrap'], {cwd, env, encoding: 'utf8'})
  assert.equal(greeting, 'bootstrap\n')
} finally {
  rmSync(work, {recursive: true, force: true})
}
