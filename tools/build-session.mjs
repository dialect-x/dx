import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {lstatSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {compilerBinary, createCompilerSession} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'

const [entry, output, format] = process.argv.slice(2)
const assembler = fileURLToPath(new URL('./assemble-command.sh', import.meta.url))
let selected, compiler

function build() {
  // Recheck the compiler on every edit. Never run a previously selected
  // compiler when the current build fails.
  const bytes = compilerBinary({recover: true})
  if (!selected?.equals(bytes)) {
    compiler = createCompilerSession(readFile, bytes)
    selected = bytes
  }
  const source = readFile(entry)
  const result = format === 'wat'
    ? compiler.compile_command(entry, source)
    : compiler.compile_command_fixture(entry, source)

  // Assemble privately on the output filesystem, then publish in one rename.
  const work = mkdtempSync(join(dirname(output), '.dx-build-'))
  try {
    const path = join(work, 'command.' + format)
    if (result.startsWith('wasm:')) {
      writeFileSync(path, Buffer.from(result.slice(5), 'base64'), {flag: 'wx'})
    } else {
      writeFileSync(join(work, 'command.wat'), result + '\n', {flag: 'wx'})
      if (format === 'wasm') execFileSync('bash', ['-eu', assembler, work, ''], {stdio: 'pipe'})
    }
    const previous = lstatSync(output, {throwIfNoEntry: false})
    if (previous) {
      const input = statSync(entry)
      if (!previous.isFile() || (previous.dev === input.dev && previous.ino === input.ino)) {
        throw new Error('Invalid output path: ' + output)
      }
    }
    renameSync(path, output)
    return {ok: true}
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

for await (const line of createInterface({input: process.stdin, crlfDelay: Infinity})) {
  let reply
  try {
    reply = line === 'build' ? build() : {ok: false, diagnostic: 'expected build'}
  } catch (error) {
    reply = {ok: false, diagnostic: error.stderr?.toString().trim() || error.message}
  }
  if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
}
