// Execute remapped references independently of the compiler's WAT names.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx compact '))
const source = join(dir, 'command.dx')
const wasm = join(dir, 'command.wasm')

try {
  const build = (program, module = false) => {
    writeFileSync(source, program)
    execFileSync(dx, ['build', ...(module ? ['--module'] : []), source, '-o', wasm])
    return execFileSync('wasm-tools', ['strip', '-d', '^name$', wasm])
  }
  // Unused JSON floats and their aggregate storage leave no stripped Wasm behind.
  {
    const settings = join(dir, 'numbers.json')
    const program = '(import "numbers.json" :as cfg)\n(fn main [] unit/T (do (cfg/value) ()))'
    writeFileSync(settings, '{"value":42}', {flag: 'wx'})
    const before = build(program)
    writeFileSync(settings, '{"value":42,"x":1e2,"a":[-0.0,0.5],"r":{"f":5e-324,"xs":[1e2,0.125]},"rows":[{"n":[1.5]},{"n":[]}]}')
    assert.deepEqual(build(program), before)
  }
  // A named procedure call supplies a unit value locally while a first-class reference needs a callable adapter.
  {
    const bytes = build(`(import/fn send "host" "send" [i32/T] unit/T)
(import/fn next "host" "next" [i32/T] i32/T)
(import/fn flag "host" "flag" [bool/T] unit/T)
(global native funcref (ref/values send))
(export "native" (global native))
(fn handle [] (FnRef i32/T unit/T) (ref/func send))
(fn run [(x bool/T)] unit/T (do (send (next 1)) (flag x) (send (next 2))))`, true)
    const events = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {
      send(n) { events.push(n); return 42 },
      next(n) { events.push('next ' + n); return n + 10 },
      flag(n) { events.push('flag ' + n) }
    }}).exports
    assert.equal(api.run(2), 0)
    assert.equal(api.handle()(13), 0)
    assert.equal(api.native.value(14), undefined)
    assert.deepEqual(events, ['next 1', 11, 'flag 1', 'next 2', 12, 13, 14])
  }

  const empty = '(fn main [] unit/T ())'
  const reader = build(`(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-text "input" :follow false)
  ((Ok value) (cli/print value))
  (_ (cli/exit 1))))`)
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(reader))
    .filter(item => item.module === 'wasi_snapshot_preview1').map(item => item.name)
  for (const name of ['path_open', 'fd_read', 'fd_close']) assert.ok(imports.includes(name), name)
  for (const name of ['path_create_directory', 'path_rename', 'path_unlink_file', 'path_filestat_get']) assert.ok(!imports.includes(name), name)
  const metadata = build(`(import std/cli)
(fn main [] unit/T
  (match (cli/path-kind-at 3 "input") ((Ok (File)) ()) (_ (trap))))`)
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(metadata)), [
    {module: 'wasi_snapshot_preview1', name: 'path_filestat_get', kind: 'function'},
  ])
  const output = build(`(import std/cli)
(fn main [] unit/T
  (match (cli/write-chunk (cli/stdout) (byte-array/literal 65))
    ((Ok _) ())
    ((Err _) (trap))))`)
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(output)), [
    {module: 'wasi_snapshot_preview1', name: 'fd_write', kind: 'function'},
  ])
  const names = readdirSync(new URL('../std/', import.meta.url))
    .filter(file => file.endsWith('.dx') && !file.endsWith('.test.dx')).sort().map(file => file.slice(0, -3))
  const hosts = new Set(['cli', 'clock', 'process', 'tcp'])
  const pure = names.filter(name => !hosts.has(name))
  const client = group => group.map((name, i) => `(import std/${name} :as unused${i})`).join('\n') + '\n' + empty
  // Plain modules keep declared imports even when their callers are dead.
  // A host dependency anywhere in the combined graph breaks the pure library contract.
  function interfaces(group) {
    writeFileSync(source, client(group))
    execFileSync(dx, ['build', '--module', source, '-o', wasm])
    const module = new WebAssembly.Module(readFileSync(wasm))
    return [...new Set(WebAssembly.Module.imports(module).map(item => item.module))].sort()
  }
  assert.ok(pure.includes('http') && pure.includes('jsonrpc') && pure.includes('websocket'))
  assert.deepEqual(interfaces(pure), [])
  assert.deepEqual(interfaces(names), [
    'dx_process_v1', 'dx_tcp_v1', 'wasi:clocks/monotonic-clock@0.2.0', 'wasi_snapshot_preview1',
  ])

  // Commands should drop the entire graph, including host bindings and their memories.
  // Isolate an offending library only when the combined check fails.
  const baseline = build(empty)
  const combined = build(client(names))
  if (!combined.equals(baseline)) {
    for (const name of names) assert.deepEqual(build(client([name])), baseline, name)
    assert.deepEqual(combined, baseline, 'combined standard library')
  }
} finally {
  rmSync(dir, {recursive: true, force: true})
}
