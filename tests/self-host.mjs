import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare} from './seed.mjs'
import {readFile} from '../tools/check-source.mjs'

const entry = 'compiler/lookup.dx'
const seed = execFileSync('./dx', ['run', '--read-dir', '.', entry, '--std', '--entry', entry, 'emit', 'compile'])
const bootstrap = createCompilerSession(readFile)
const {host, arrays, sources, standardLibrary} = prepare(bootstrap, seed)
const diagnostics = []
for (const invalid of [
  '(fn answer [] i32/T false)',
  '(fn answer [] i32/T (+ 1 nope))',
  '(fn answer [] i32/T 1]',
  '; 🙂\n(fn answer [] i32/T false)',
]) {
  assert.throws(() => bootstrap.compile(invalid, '{}'), diagnostic => {
    diagnostics.push([invalid, diagnostic.message])
    return true
  })
}

const cwd = mkdtempSync(join(tmpdir(), 'dx seed '))
try {
  for (const [name, bytes] of Object.entries({seed, host, arrays})) {
    writeFileSync(join(cwd, name + '.wasm'), bytes, {flag: 'wx'})
  }
  writeFileSync(join(cwd, 'input.json'), JSON.stringify({sources, standardLibrary, diagnostics}), {flag: 'wx'})
  const check = fileURLToPath(new URL('./self-host-check.mjs', import.meta.url))
  execFileSync(process.execPath, [check], {cwd, env: {PATH: ''}, stdio: 'inherit'})
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
console.log(`dX rebuilt its compile entry twice byte for byte (${seed.length} bytes) and passed session checks`)
