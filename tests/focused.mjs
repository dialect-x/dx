import {moduleGroups} from './module-group.mjs'
import {cliGroups, runCliFiles} from './cli-files.mjs'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {takeCompiler} from '../tools/standalone.mjs'
import {moduleCompiler} from './fixture.mjs'
import {checkValuesRecovery, checkFloatRecovery, recoveryFixtures} from './recovery-fixtures.mjs'
import {interfaceChecks, interfaceFixture, checkFunctionSections, checkFunctionInterface, checkTypeSection, checkWasmSections} from './wasm-sections.mjs'
import {checkBinaryEmission} from './binary-emission.mjs'

let sourceRecovery
let recoveryFixture
const recoveryGroups = {
  'continuation-recovery': (work, compile) => (sourceRecovery ??= recoveryFixtures(work, selected, compile)).checkContinuations(),
  'values-recovery': (work, compile) => checkValuesRecovery((sourceRecovery ??= recoveryFixtures(work, selected, compile)).recoveredModules),
  'float-recovery': (work, compile) => {
    const {recoveredModules} = sourceRecovery ??= recoveryFixtures(work, selected, compile)
    checkFloatRecovery(work, recoveredModules, compile)
  },
}
const groups = {
  ...moduleGroups,
  ...recoveryGroups,
  ...Object.fromEntries(Object.entries(interfaceChecks).map(([name, check]) => [
    name, (work, compile) => check(compile, recoveryFixture ??= interfaceFixture(compile), Boolean(selected)),
  ])),
  'wasm-bodies': (work, compile) => checkFunctionSections(compile),
  'wasm-interface': (work, compile) => checkFunctionInterface(compile, work, Boolean(selected)),
  'wasm-sections': (work, compile, standalone) => {
    checkBinaryEmission(compile, selected, work)
    checkTypeSection(compile)
    checkWasmSections(compile, standalone, work)
  },
}

const names = process.argv.slice(2)
const selected = takeCompiler(names)
const available = [...Object.keys(groups), ...cliGroups]
if (selected && !names.length) names.push(...available)
if (names.length === 1 && names[0] === '--list') {
  console.log(available.join('\n'))
} else if (!names.length || names.some(name => !available.includes(name))) {
  console.error('Available WasmGC test groups: ' + available.join(', '))
  process.exitCode = 2
} else {
  const work = mkdtempSync(join(tmpdir(), 'dx-focused-'))
  try {
    let compile
    // The full interface group spreads precompilation over hundreds of modules.
    const fullInterface = names.includes('wasm-interface')
    const included = fullInterface
      ? names.filter(name => Object.hasOwn(interfaceChecks, name))
      : []
    for (const name of names) {
      if (included.includes(name) || cliGroups.includes(name)) continue
      const start = performance.now()
      compile ??= moduleCompiler(work, selected, {precompile: fullInterface})
      if (name === 'wasm-interface' && included.length) {
        console.log('wasm-interface includes ' + included.join(', '))
      }
      groups[name](work, compile, Boolean(selected))
      console.log(`${name} passed in ${((performance.now() - start) / 1000).toFixed(1)}s`)
    }
    const cli = cliGroups.filter(name => names.includes(name))
    if (cli.length) await runCliFiles(join(work, 'cli'), cli, selected)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
