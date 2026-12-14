// Force a rebuild between taking the speculative copy and selecting the real compiler.
// Keep both the compiler and the command cache in a private checkout.
import './reference.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx compiler cache '))
const file = name => join(cwd, name)
const env = {...process.env}
const options = {cwd, env, encoding: 'utf8', timeout: 60000}
const run = () => spawnSync('./dx', ['run', 'main.dx'], options)
const build = ['run', 'src/cmd/dx', '--target', 'wasm-gc', '--release', '--build-only', '--quiet']
const selected = () => JSON.parse(execFileSync('moon', build, options)).artifacts_path[0]
const shim = (name, code) => writeFileSync(file(name), '#!/bin/sh\nset -eu\n' + code + '\n', {mode: 0o755})
const ok = () => {
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, 'ok\n')
}
const rejected = pattern => {
  const result = run()
  assert.ok(result.status > 0, result.stderr || result.stdout)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, pattern)
}

try {
  for (const name of ['dx', 'moon.mod', 'src', 'std', 'tools', 'tests', '.mooncakes']) {
    if (existsSync(join(root, name))) cpSync(join(root, name), file(name), {recursive: true})
  }
  writeFileSync(file('main.dx'), '(import std/cli) (fn main [] unit/T (cli/println "ok"))')
  ok()
  const artifact = selected()
  const original = readFileSync(artifact)
  const extra = file('src/cmd/dx/added.mbt')
  // Hold Moon until cp has finished.
  // Add a compiler source file while the launcher still has a matching old command and a matching private copy.
  env.REAL_MOON = execFileSync('sh', ['-c', 'command -v moon'], options).trim()
  env.REAL_CP = execFileSync('sh', ['-c', 'command -v cp'], options).trim()
  env.PATH = cwd + ':' + env.PATH
  shim('cp', `"$REAL_CP" "$@"
case "$3" in */previous.wasm) touch copied ;; esac`)
  shim('moon', `if [ "$1" = run ]; then
  i=0
  until [ -f copied ]; do
    i=$((i+1))
    [ "$i" -lt 500 ] || exit 73
    sleep 0.01
  done
  echo 'fn init { eprintln("changed compiler"); @env.exit(1) }' > src/cmd/dx/added.mbt
fi
exec "$REAL_MOON" "$@"`)
  rejected(/changed compiler/)
  rmSync(file('moon'))
  rmSync(file('cp'))
  const alternate = file('alternate.wasm')
  cpSync(selected(), alternate)
  const fresh = spawnSync('moonrun', [alternate, '--', '--command-inputs', file('main.dx')], options)
  assert.match(fresh.stderr + fresh.stdout, /changed compiler/)
  rmSync(extra)
  ok()
  assert.deepEqual(readFileSync(selected()), original)
  // A different toolchain can select another path without touching the predicted file.
  // Its selection must still win.
  env.SELECTION = JSON.stringify({artifacts_path: [alternate]})
  shim('moon', 'printf "%s" "$SELECTION"')
  const output = file('built.wat')
  const alternateBuild = spawnSync('./dx', ['build', 'main.dx', '--format', 'wat', '-o', output], options)
  assert.equal(alternateBuild.status, 1, alternateBuild.stderr)
  assert.match(alternateBuild.stderr, /changed compiler/)
  assert.equal(existsSync(output), false)
  shim('wasm-tools', 'echo stale >&2; exit 74')
  const binary = spawnSync('./dx', ['build', 'main.dx', '-o', file('built.wasm')], options)
  assert.equal(binary.status, 1, binary.stderr)
  assert.match(binary.stderr, /changed compiler/)
  assert.doesNotMatch(binary.stderr, /stale/)
  assert.equal(existsSync(file('built.wasm')), false)
  rmSync(file('wasm-tools'))
  rejected(/changed compiler/)
  rmSync(file('moon'))
  const manifest = file('src/cmd/dx/moon.pkg')
  const valid = readFileSync(manifest)
  writeFileSync(manifest, 'import {')
  rejected(/moon.pkg/)
  writeFileSync(manifest, valid)
  ok()
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
