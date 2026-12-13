import {cliGroups, runCliFiles} from './cli-files.mjs'
import {checkBase64} from './base64.mjs'
import {checkPackedReferences} from './packed-references.mjs'
import {checkExternReferences} from './extern-references.mjs'
import {checkByteFields} from './byte-fields.mjs'
import {checkProjectedArrays} from './projected-arrays.mjs'
import {checkReferenceArrays} from './reference-arrays.mjs'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixtureCompiler} from '../tools/moonbit.mjs'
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
import {checkValuesRecovery, checkFloatRecovery, recoveryFixtures} from './recovery-fixtures.mjs'
import {interfaceChecks, interfaceFixture, checkFunctionSections, checkFunctionInterface, checkWasmSections} from './wasm-sections.mjs'
import {checkBinaryEmission} from './binary-emission.mjs'

let sourceRecovery
let recoveryFixture
// Keep tools/test-group.dx in sync.
// Check with tests/commands.sh test-report.
const groups = {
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
  stdin: (work, compile) => checkStdinLines(compile),
  csv: (work, compile) => checkCsv(compile, work),
  jsonrpc: (work, compile) => checkJsonRpc(compile, work),
  websocket: (work, compile) => checkWebSocket(compile, work),
  json: (work, compile) => checkJson(compile, work),
  text: (work, compile) => checkTextFields(compile),
  iterators: (work, compile) => checkIterators(compile),
  trees: (work, compile) => checkTrees(compile),
  process: (work, compile) => checkProcess(compile, work),
  args: (work, compile) => checkArgs(compile, work),
  random: (work, compile) => checkRandom(compile),
  'continuation-recovery': work => (sourceRecovery ??= recoveryFixtures(work)).checkContinuations(),
  'values-recovery': work => checkValuesRecovery((sourceRecovery ??= recoveryFixtures(work)).recoveredModules),
  'float-recovery': work => {
    const {recoveredModules} = sourceRecovery ??= recoveryFixtures(work)
    checkFloatRecovery(work, recoveredModules)
  },
  ...Object.fromEntries(Object.entries(interfaceChecks).map(([name, check]) => [
    name, (work, compile) => check(compile, recoveryFixture ??= interfaceFixture(compile)),
  ])),
  'wasm-bodies': (work, compile) => checkFunctionSections(compile),
  'wasm-interface': (work, compile) => checkFunctionInterface(compile, work),
  'wasm-sections': (work, compile) => {
    checkBinaryEmission(compile)
    checkWasmSections((source, modules) => [compile(source, modules, 'moon-wasm-opt')], [])
  },
}
const available = [...Object.keys(groups), ...cliGroups]
const names = process.argv.slice(2)
if (names.length === 1 && names[0] === '--list') {
  console.log(available.join('\n'))
} else if (!names.length || names.some(name => !available.includes(name))) {
  console.error('Available WasmGC test groups: ' + available.join(', '))
  process.exitCode = 2
} else {
  const work = mkdtempSync(join(tmpdir(), 'dx-focused-'))
  try {
    const compile = fixtureCompiler(work)
    const included = names.includes('wasm-interface')
      ? names.filter(name => Object.hasOwn(interfaceChecks, name))
      : []
    for (const name of names) {
      if (included.includes(name) || cliGroups.includes(name)) continue
      const start = performance.now()
      if (name === 'wasm-interface' && included.length) {
        console.log('wasm-interface includes ' + included.join(', '))
      }
      groups[name](work, compile)
      console.log(`${name} passed in ${((performance.now() - start) / 1000).toFixed(1)}s`)
    }
    const cli = cliGroups.filter(name => names.includes(name))
    if (cli.length) await runCliFiles(join(work, 'cli'), cli)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
