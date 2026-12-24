import {fixtureCommand, fixtureResult} from './fixture.mjs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

/** Exercises scripts in an external project with the selected compiler. */
export function checkScripts(command) {
  const script = mkdtempSync(join(tmpdir(), 'dx external script '))
  try {
    exercise(resolve(command), script)
  } finally {
    rmSync(script, {recursive: true, force: true})
  }
}

function exercise(command, script) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  const write = (name, source) => writeFileSync(join(script, name), source, {flag: 'wx'})
  // Compare annotation variants in fresh instances of the same compiled command.
  const compiler = new WebAssembly.Module(readFileSync(command))
  const moduleBytes = (name, mode = 'module') => fixtureCommand(compiler, script, join(script, name + '.dx'), mode)
  function compareModules(name, mode) {
    const bytes = moduleBytes(name, mode)
    assert.deepEqual(bytes, moduleBytes('plain-' + name, mode), name)
    return new WebAssembly.Module(bytes)
  }
  function rejected(file, pattern, mode = 'check') {
    const {status, stdout, stderr} = fixtureResult(compiler, script, join(script, file), mode)
    assert.equal(status, 1, stderr.toString())
    assert.equal(stdout.length, 0, file)
    assert.match(stderr.toString(), pattern)
  }
  write('local.dx', '(fn code [] i32/T 17)')
  write('main.dx', `(import local)
(import std/cli)
(fn main [] unit/T
  (do
    (match (cli/read-file-text "local.dx")
      ((Ok _) (trap))
      ((Err _) ()))
    (match (cli/args)
      ((:array arg) (cli/println arg))
      (_ (trap)))
    (match (cli/read-stdin-text)
      ((Ok input) (cli/println input))
      ((Err _) (trap)))
    (cli/exit (local/code))))`)
  function invoke(mode, args, expected, input = 'stream') {
    const result = spawnSync(launcher, [mode, '--compiler', command, ...args],
      {cwd: script, input, encoding: 'utf8'})
    assert.equal(result.status, expected, result.stderr)
    return result
  }
  function session(name, requests) {
    const result = invoke('check', ['--stdio', name], 0, requests.join('\n') + '\n')
    return result.stdout.trim().split('\n').map(line => JSON.parse(line))
  }
  write('expression.dx', '(import local) (+ (local/code) 25)')
  invoke('check', ['expression.dx'], 0)
  write('math.dx', '(fn + [(x i32/T) (y i32/T)] i32/T (i32/+ x y)) (fn get [] i32/T 40)')
  write('operator.dx', '(import math :as m) (m/+ (m/get) 2)')
  invoke('check', ['operator.dx'], 0)
  write('bad-type.dx', '(struct (a/S A) [(value A)])')
  write('uses-type.dx', '(import bad-type)')
  assert.match(invoke('check', ['uses-type.dx'], 1).stderr, /bad-type\.dx:1:10: invalid declaration name 'a\/S'/)
  write('reserved.dx', '(fn main [] unit/T ())\n(fn/private (if A) [(x A)] A x)')
  for (const mode of ['check', 'build']) {
    assert.match(invoke(mode, ['reserved.dx'], 1).stderr, /reserved\.dx:2:14: 'if' is reserved for a built-in form/)
  }
  write('mixed.dx', '(fn main [] unit/T ()) 42')
  rejected('mixed.dx', /expected a declaration/)
  assert.equal(invoke('check', ['main.dx'], 0).stdout, '')
  invoke('build', ['main.dx'], 0)
  assert.ok(WebAssembly.validate(readFileSync(join(script, 'main.wasm'))))
  assert.equal(invoke('run', ['main.dx', '--two words'], 17).stdout, '--two words\nstream\n')
  write('typo.dx', '(fn n [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))')
  write('consumer.dx', '(import typo) (fn answer [] i32/T (typo/n))')
  assert.match(invoke('check', ['consumer.dx'], 1).stderr.trim(),
    /typo\.dx:2:32: unbound name 'amout'\. Did you mean 'amount'\?$/)
  write('shape.dx', '(struct (Box A) [(mut count A) (court A)])')
  write('writer.dx', '(import shape :as s)\n(fn n [(box (s/Box i32/T))] unit/T\n  (set box coust 42))')
  write('caller.dx', '(import writer) (fn answer [] unit/T (writer/n))')
  assert.match(invoke('check', ['caller.dx'], 1).stderr.trim(),
    /writer\.dx:3:12: record '\(s\/Box i32\/T\)' has no field 'coust'\. Did you mean 'count'\?$/)
  write('checks.dx', '(fn main [] unit/T ())\n(test "bad" missing)')
  const diagnostic = invoke('check', ['checks.dx'], 1).stderr.trim()
  assert.match(diagnostic, /checks\.dx:2:13: unbound name 'missing'/)
  assert.deepEqual(session('checks.dx', ['check', 'check']),
    [{ok: false, diagnostic}, {ok: false, diagnostic}])
  invoke('build', ['checks.dx'], 0)
  write('seed.test.dx', '(import checks)\n(fn id [(x i32/T)] i32/T x)\n(test "seed" [n] (= (id n) n))')
  assert.deepEqual(session('seed.test.dx', ['check', 'type 3 22', 'definition 3 25']), [
    {ok: true},
    {ok: true, type: '(-> i32/T i32/T)'},
    {ok: true, definition: join(script, 'seed.test.dx') + ':3:15'},
  ])
  for (const [file, test, error] of [
    ['wrong-type.dx', '(test "type" 42)', /test expects bool\/T/],
    ['duplicate.dx', '(test "both" true) (test "both" false)', /duplicate test/],
    ['bad-seed.dx', '(test "seed" [a b] true)', /expected .*seed/],
  ]) {
    write(file, test)
    rejected(file, error)
  }
  write('bad.dx', '(fn main [] unit/T missing)')
  for (const mode of ['check', 'build', 'run']) {
    const result = invoke(mode, ['bad.dx'], 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /bad\.dx:1:.*missing/)
  }
  for (const output of ['main.dx', command, '.']) invoke('build', ['main.dx', '-o', output], 2)
  invoke('build', ['main.dx', '--format', 'wat'], 0)
  assert.equal(invoke('run', ['--source-map', 'main.dx', 'mapped'], 17).stdout, 'mapped\nstream\n')
  const timer = `(import std/clock :as timer)
(fn main [] unit/T :effects [timer/read-nanoseconds]
  (do (timer/now) ()))`
  write('timer.dx', timer)
  write('plain-timer.dx', timer.replace(' :effects [timer/read-nanoseconds]', ''))
  assert.equal(invoke('type', ['timer.dx', '2', '35'], 0).stdout, '(-> i64/T)\n')
  assert.match(invoke('definition', ['timer.dx', '2', '35'], 0).stdout, /std\/clock\.dx:\d+:12\n$/)
  assert.match(invoke('run', ['timer.dx'], 1).stderr, /requires --allow-clock/)
  invoke('run', ['--allow-clock', 'timer.dx'], 0)
  compareModules('timer', 'build')
  // An unused allowance must not keep the imported clock in the command.
  write('unused-timer.dx', timer.replace('(do (timer/now) ())', '()'))
  invoke('build', ['unused-timer.dx'], 0)
  const unused = new WebAssembly.Module(readFileSync(join(script, 'unused-timer.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(unused), [])
  write('unlisted.dx', `(import/fn read "env" "read" [] i32/T)
(import/fn write "env" "write" [] i32/T)
(fn helper [] i32/T (read))
(fn wide [] i32/T :effects [read write] (helper))
(fn main [] unit/T :effects [write] (do (helper) ()))`)
  for (const mode of ['check', 'build']) {
    rejected('unlisted.dx',
      /cannot verify :effects \[write\]: main -> helper -> read -> env\.read/, mode)
  }
}

if (import.meta.main) {
  const [, , flag, command] = process.argv
  if (flag !== '--compiler' || !command) throw new Error('Usage: node tests/script.mjs --compiler FILE.wasm')
  checkScripts(command)
}
