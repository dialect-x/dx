import {checkScopedFile} from './scoped-file.mjs'
import {checkLink} from './link.mjs'
import {checkFunctionReferences} from './function-reference.mjs'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {checkNativeWide, checkWide} from './wide.mjs'
import {checkExceptions} from './exception.mjs'
import {checkPackedReferences} from './packed-references.mjs'
import {checkExternReferences} from './extern-references.mjs'
import {checkWebSocket} from './websocket.mjs'
import {checkProcess} from './process.mjs'
import {checkRandom} from './random.mjs'

function dxGroup(name) {
  return (work, compile, selection) =>
    execFileSync('bash', ['tests/wasm/group.sh', name, ...selection], {stdio: 'inherit'})
}

const remaining = {
  link: (work, compile) => checkLink(compile),
  'function-refs': (work, compile) => checkFunctionReferences(compile),
  wide(work, compile) {
    checkWide(compile)
    checkNativeWide(compile, work)
  },
  exceptions: (work, compile) => checkExceptions(compile),
  'packed-refs': (work, compile) => checkPackedReferences(compile),
  'extern-refs': (work, compile) => checkExternReferences(input => compile(input)),
  'scoped-file': (work, compile) => checkScopedFile(compile),
  websocket: (work, compile) => checkWebSocket(compile),
  process: (work, compile) => checkProcess(compile),
  random: (work, compile) => checkRandom(compile),
}

/** Runs shared modules in inventory order, using the dX driver for each migrated group. */
export const moduleGroups = Object.fromEntries(
  readFileSync(new URL('./wasm-groups.txt', import.meta.url), 'utf8').trimEnd().split('\n')
    .map(line => line.split(' '))
    .filter(([, kind]) => kind === 'module')
    .map(([name]) => [name, remaining[name] ?? dxGroup(name)]))
