import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {compilerFeatures, compileStandalone} from '../tools/standalone.mjs'

/** Lists examples that expose module exports instead of a command entry point. */
export const moduleExamples = new Set(['extension'])

const features = ['-W', compilerFeatures]
const commands = {
  measure: [
    [['-u', 'bytes', '🙂'], 0, '4\n'],
    [['--unit=utf16', '🙂'], 0, '2\n'],
    [['--help'], 0, /^Usage: measure .*--unit <UNIT> <text>\n[\s\S]*choices: bytes, utf16/],
    [['--dx-complete', '--unit='], 0, '--unit=bytes\0--unit=utf16\0'],
    [['--unit=wrong', 'x'], 2, '', /invalid --unit 'wrong', expected one of bytes, utf16/],
  ],
  greet: [
    [[], 0, 'Hello\n'],
    [['-lLfr'], 0, 'BONJOUR\n'],
    [['--language=es'], 2, '', /invalid --language 'es', expected one of en, fr/],
  ],
  scale: [
    [['-v', '0.1', '-v', '2'], 0, '0.05\n1\n'],
    [['--factor=-1.5', '--value=2'], 0, '-3\n'],
    [['-v', 'bad'], 2, '', /invalid --value 'bad', expected a finite decimal/],
  ],
  'in-range': [
    [['--min=0.5', '--max=2'], 0, '0.5\n1.5\n2\n', '', '0.25\n0.5\n1.5\n2\n2.1\n'],
    [['--min=1'], 1, '2\n', 'in-range: expected one finite decimal per line\n', '2\ninvalid\n'],
    [['--min=2', '--max=1'], 2, '', "in-range: --max must be at least --min\nTry 'in-range --help' for usage.\n"],
  ],
  'json-total': [
    [[], 0, '17\n', '', '{"payments":[{"paid":true,"cents":17},{"paid":false,"cents":9}]}\n'],
    [[], 1, '0\n', 'line 2, column 15: $["payments"][0]["paid"]: missing field\n', '{"payments":[]}\n{"payments":[{}]}\n'],
    [[], 1, '', 'line 1, column 2: invalid JSON\n', '{\n'],
  ],
}

function checkOutput(bytes, expected, label) {
  if (expected instanceof RegExp) assert.match(bytes.toString(), expected, label)
  else assert.deepEqual(bytes, Buffer.from(expected), label)
}

function checkClock(files, cwd) {
  // Each run sees two clock reads exactly 2.5 ms apart and no real child process.
  writeFileSync(join(cwd, 'clock.wat'), `(module (global $tick (mut i64) (i64.const 0))
    (func (export "now") (result i64)
      (global.set $tick (i64.add (global.get $tick) (i64.const 2500000)))
      (global.get $tick)))`, {flag: 'wx'})
  writeFileSync(join(cwd, 'process.wat'),
    '(module (func (export "run") (param i32 i32) (result i32) (i32.const 0)))', {flag: 'wx'})
  for (const file of files) {
    for (const [limit, status] of [['1ms', 1], ['2.5ms', 0], ['3ms', 0]]) {
      const result = spawnSync('wasmtime', ['run', ...features,
        '--preload', 'wasi:clocks/monotonic-clock@0.2.0=clock.wat', '--preload', 'dx_process_v1=process.wat',
        file, '--max', limit, '/example'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, status, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr, '2.5 ms\n' + (status ? 'time: exceeded 1 ms\n' : ''))
    }
    checkProcess(new WebAssembly.Module(readFileSync(file)), cwd)
  }
}

// Wasmtime restricts command exits to 0 through 125.
// Inspect higher exit codes directly and verify the request bytes before returning each child status.
function checkProcess(module, cwd) {
  const {WASI} = process.getBuiltinModule('node:wasi')
  for (const [code, status, message, limits = ['--max', '1ms'], expected = ['clock', 'run', 'clock']] of [
    // An invalid limit stops before the first clock read even when another limit follows.
    [0, 2, "time: invalid --max '-1ns', expected at least 0 ns\nTry 'time --help' for usage.\n", ['-m-1ns', '--max=1ms'], []],
    [17, 17, '2.5 ms\n'],
    [256 + 15, 143, '2.5 ms\n'],
    [-1, 2, 'requires --allow-run /example\n'],
    [-2, 2, 'cannot launch child\n'],
  ]) {
    const path = join(cwd, 'output-' + code)
    const fd = openSync(path, 'wx')
    const stdout = openSync(path + '.out', 'wx')
    try {
      const host = new WASI({version: 'preview1', args: ['time', ...limits, '/example', '🙂'],
        stdout, stderr: fd, returnOnExit: true})
      const events = []
      const guest = new WebAssembly.Instance(module, {
        ...host.getImportObject(),
        'wasi:clocks/monotonic-clock@0.2.0': {
          now() {
            events.push('clock')
            return events.length === 1 ? 0n : 2500000n
          },
        },
        dx_process_v1: {
          run(size, limit) {
            events.push('run')
            assert.equal(limit, -1)
            assert.deepEqual(Buffer.from(guest.exports.dx_process_memory.buffer, 0, size), Buffer.from('/example\0🙂\0'))
            return code
          },
        },
      })
      assert.equal(host.start(guest), status)
      assert.deepEqual(events, expected)
    } finally {
      closeSync(fd)
      closeSync(stdout)
    }
    assert.equal(readFileSync(path, 'utf8'), message)
    assert.equal(readFileSync(path + '.out').length, 0)
    rmSync(path)
    rmSync(path + '.out')
  }
}

function checkExtension(file) {
  const plugin = new WebAssembly.Module(readFileSync(file))
  assert.deepEqual(WebAssembly.Module.imports(plugin), [])
  const {memory, transform} = new WebAssembly.Instance(plugin).exports
  const data = Buffer.from(memory.buffer)
  assert.equal(data.length, 65536)
  assert.equal(transform(-1), -1)
  assert.equal(transform(data.length + 1), -1)
  data[0] = 0xff
  assert.equal(transform(1), -2)
  // Reject an expanding result without partially overwriting the original input.
  data.fill('->')
  assert.equal(transform(data.length), -1)
  assert.deepEqual(data, Buffer.alloc(data.length, '->'))
  for (const input of ['a->b', '🙂->β', '->'.repeat(21845) + '!']) {
    const length = data.write(input)
    const output = Buffer.from(input.replaceAll('->', '→'))
    assert.equal(transform(length), output.length)
    assert.deepEqual(data.subarray(0, output.length), output)
  }
}

/** Checks application behavior using prebuilt examples or a fresh build of each selected program. */
export function checkApplications(command, {directory} = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'dx application '))
  const checked = new Set()
  function example(name) {
    const file = join(directory ?? cwd, name + '.wasm')
    if (!directory) {
      const kind = moduleExamples.has(name) ? 'module' : 'build'
      const root = moduleExamples.has(name) ? 'examples' : 'tests/fixtures/cli'
      writeFileSync(file, compileStandalone(command, join(root, name + '.dx'), kind), {flag: 'wx'})
    }
    assert.ok(WebAssembly.validate(readFileSync(file)), name)
    checked.add(name)
    return file
  }
  try {
    for (const [name, calls] of Object.entries(commands)) {
      const file = example(name)
      for (const [args, status, out, err = '', input = ''] of calls) {
        const actual = spawnSync('wasmtime', [...features, file, ...args], {cwd, input})
        const label = [name, ...args].join(' ')
        assert.equal(actual.status, status, label + '\n' + actual.stderr)
        checkOutput(actual.stdout, out, label)
        checkOutput(actual.stderr, err, label)
      }
    }
    assert.equal(execFileSync('./dx', ['effects', '--compiler', command, 'examples/http-server.dx', 'router/route'],
      {encoding: 'utf8'}), '(effects)\n')
    const server = execFileSync('./dx', ['effects', '--compiler', command, 'examples/serve.dx', 'main', 'respond'],
      {encoding: 'utf8'})
    assert.match(server, /\(report "main" \(effects/)
    assert.match(server, /\(import\/fn "dx_tcp_v1" "listen"/)
    assert.match(server, /\(report "respond" \(effects\)\)/)
    assert.doesNotMatch(server, /\(unresolved /)
    const feed = execFileSync('./dx', ['effects', '--compiler', command, 'examples/change-feed.dx',
      'main', 'changes/create', 'changes/handle'], {encoding: 'utf8'})
    assert.match(feed, /\(import\/fn "dx_tcp_v1" "listen"/)
    assert.match(feed, /\(report "changes\/create" \(effects\)\)/)
    assert.match(feed, /\(report "changes\/handle" \(effects\)\)/)
    assert.doesNotMatch(feed, /\(unresolved |"path_open"/)
    checkClock([example('time')], cwd)
    checkExtension(example('extension'))
    console.log('Checked application output, routing effects, simulated time and extension memory')
    return checked
  } finally {
    rmSync(cwd, {recursive: true, force: true})
  }
}

if (import.meta.main) {
  const [, , command, directory] = process.argv
  if (!command) throw new Error('Usage: node tests/application.mjs COMMAND.wasm [EXAMPLE_DIRECTORY]')
  checkApplications(resolve(command), {directory: directory && resolve(directory)})
}
