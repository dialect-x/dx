import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {createCompiler} from '../tools/in-memory.mjs'
import {checkCallbackEdits} from './session-edits.mjs'

const [, , adapter, command] = process.argv
if (!adapter || !command) throw new Error('Usage: node tests/editor.mjs ADAPTER.wasm COMMAND.wasm')
const compiler = createCompiler(new WebAssembly.Module(readFileSync(adapter)))
const root = realpathSync(mkdtempSync(join(tmpdir(), 'dx editor ')))
const entry = 'app.dx'
const file = join(root, entry)
const dep = join(root, 'dep.dx')
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const child = spawn(dx, ['check', '--compiler', resolve(command), '--stdio', entry],
  {cwd: root, stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(child, 'close')
const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
let compared = 0
async function request(line = 'check') {
  const files = {[entry]: readFileSync(file, 'utf8')}
  if (existsSync(dep)) files['dep.dx'] = readFileSync(dep, 'utf8')
  const [mode, row, col] = line.split(' ')
  const project = compiler.snapshot(files)
  const result = mode === 'check' ? project.check(entry)
    : mode === 'type' ? project.typeAt(entry, Number(row), Number(col))
      : project.definitionAt(entry, Number(row), Number(col))
  child.stdin.write(line + '\n')
  const {value, done} = await lines.next()
  assert.equal(done, false, 'CLI checker stopped before replying')
  const expected = JSON.parse(value)
  for (const key of ['diagnostic', 'definition']) {
    if (expected[key]?.startsWith(root + '/')) expected[key] = expected[key].slice(root.length + 1)
  }
  assert.deepEqual(result, expected, line + ' for ' + files[entry])
  compared++
  return result
}

async function compare(ok) {
  assert.equal((await request()).ok, ok)
}

try {
  writeFileSync(file, '', {flag: 'wx'})
  writeFileSync(dep, '(fn value [] i32/T 42)', {flag: 'wx'})
  for (const source of [
    '(fn/private unused [] i32/T false)',
    '(fn answer [] i32/T 42) (export "answer" answer)',
    '(export "ghost" missing)',
    '(test "broken" 42)',
  ]) {
    writeFileSync(file, source)
    await compare(false)
  }
  writeFileSync(file, '(import dep)\r\n(fn run [] i32/T (do "🙂" (dep/value)))')
  await compare(true)
  await request('type 2 27')
  await request('definition 2 27')
  await request('definition 1 1')
  rmSync(dep)
  await compare(false)
  await request('type 2 27')
  await request('definition 2 27')
  writeFileSync(dep, '\n(fn value [] i32/T 43)', {flag: 'wx'})
  await compare(true)
  assert.deepEqual(await request('definition 2 27'), {ok: true, definition: 'dep.dx:2:5'})
  await checkCallbackEdits(file, dep, compare, request)
  console.log('Matched ' + compared + ' in-memory and CLI checker replies')
} finally {
  child.stdin.end()
  try {
    assert.deepEqual(await closed, [0, null])
  } finally {
    rmSync(root, {recursive: true, force: true})
  }
}
