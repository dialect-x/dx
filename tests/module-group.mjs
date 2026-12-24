import {checkScopedFile} from './scoped-file.mjs'
import {checkLink} from './link.mjs'
import {checkConstants} from './constant.mjs'
import {checkFunctionReferences} from './function-reference.mjs'
import {checkDepth} from './depth.mjs'
import {execFileSync} from 'node:child_process'
import {checkNativeWide, checkWide} from './wide.mjs'
import {checkExceptions} from './exception.mjs'
import {checkLoops} from './loop.mjs'
import {checkBranchHints} from './branch-hint.mjs'
import {checkBooleans} from './boolean.mjs'
import {checkTraitObjects} from './trait-objects.mjs'
import {checkModuleName} from './module-name.mjs'
import {checkPackedReferences} from './packed-references.mjs'
import {checkExternReferences} from './extern-references.mjs'
import {checkByteFields} from './byte-fields.mjs'
import {checkProjectedArrays} from './projected-arrays.mjs'
import {checkReferenceArrays} from './reference-arrays.mjs'
import {checkBase64} from './base64.mjs'
import {checkStreamingUtf8} from './utf8.mjs'
import {checkDirectory} from './directory.mjs'
import {checkStdinLines} from './stdin-lines.mjs'
import {checkCsv} from './csv.mjs'
import {checkJsonRpc} from './jsonrpc.mjs'
import {checkWebSocket} from './websocket.mjs'
import {checkJson} from './json.mjs'
import {checkTextFields} from './text-fields.mjs'
import {checkIterators} from './iterators.mjs'
import {checkTrees} from './trees.mjs'
import {checkProcess} from './process.mjs'
import {checkArgs} from './args.mjs'
import {checkRandom} from './random.mjs'

function dxGroup(name) {
  return (work, compile, selection) =>
    execFileSync('bash', ['tests/wasm/group.sh', name, ...selection], {stdio: 'inherit'})
}

/**
 * Lists the runtime checks shared by the command and in-memory compiler.
 * Run tests/commands.sh test-report to check agreement with tools/test-group.dx.
 */
export const moduleGroups = {
  link: (work, compile) => checkLink(compile),
  constants: (work, compile) => checkConstants(compile),
  'function-refs': (work, compile) => checkFunctionReferences(compile),
  depth: (work, compile) => checkDepth(compile),
  calls: dxGroup('calls'),
  arithmetic: dxGroup('arithmetic'),
  wide(work, compile) {
    checkWide(compile)
    checkNativeWide(compile, work)
  },
  exceptions: (work, compile) => checkExceptions(compile),
  loops: (work, compile) => checkLoops(compile),
  'branch-hints': (work, compile) => checkBranchHints(compile),
  booleans: (work, compile) => checkBooleans(compile),
  'trait-objects': (work, compile) => checkTraitObjects(compile),
  'module-name': (work, compile) => checkModuleName(compile),
  'packed-refs': (work, compile) => checkPackedReferences(compile),
  'extern-refs': (work, compile) => checkExternReferences(input => compile(input)),
  bytes: (work, compile) => checkByteFields(compile),
  arrays: (work, compile) => {
    checkProjectedArrays(compile)
    checkReferenceArrays(compile)
  },
  base64: (work, compile) => checkBase64(compile),
  utf8: (work, compile) => checkStreamingUtf8(compile),
  directory: (work, compile) => checkDirectory(compile),
  'scoped-file': (work, compile) => checkScopedFile(compile),
  stdin: (work, compile) => checkStdinLines(compile),
  csv: (work, compile) => checkCsv(compile, work),
  jsonrpc: (work, compile) => checkJsonRpc(compile, work),
  websocket: (work, compile) => checkWebSocket(compile, work),
  json: (work, compile) => checkJson(compile, work),
  text: (work, compile) => checkTextFields(compile, work),
  iterators: (work, compile) => checkIterators(compile),
  trees: (work, compile) => checkTrees(compile),
  process: (work, compile) => checkProcess(compile, work),
  args: (work, compile) => checkArgs(compile, work),
  random: (work, compile) => checkRandom(compile),
}
