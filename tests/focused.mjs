import {moduleGroups} from './module-group.mjs'
import {cliGroups, runFixtures} from './cli-files.mjs'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {takeCompiler} from '../tools/standalone.mjs'
import {memoryFixtures, moduleCompiler} from './fixture.mjs'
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
    name, (work, compile) => check(compile, recoveryFixture ??= interfaceFixture(compile)),
  ])),
  'wasm-bodies': (work, compile) => checkFunctionSections(compile),
  'wasm-interface': (work, compile) => checkFunctionInterface(compile, work),
  'wasm-sections': (work, compile) => {
    checkBinaryEmission(compile, selected, work)
    checkTypeSection(compile)
    checkWasmSections(compile, work)
  },
}

const names = process.argv.slice(2)
const selected = takeCompiler(names)
const adapter = !selected && names[0] === '--adapter' ? names.splice(0, 2)[1] : null
// These groups only need the module compiler and never launch the command themselves.
const available = adapter
  ? Object.keys(groups).filter(name => name !== 'wasm-sections')
  : [...Object.keys(groups), ...cliGroups]
if (selected && !names.length) names.push(...available)
if (names.length === 1 && names[0] === '--list') {
  console.log(available.join('\n'))
} else if (!names.length || names.some(name => !available.includes(name))) {
  console.error('Available WasmGC test groups: ' + available.join(', '))
  process.exitCode = 2
} else {
  const work = mkdtempSync(join(tmpdir(), 'dx-focused-'))
  try {
    let compile = adapter ? memoryFixtures(adapter).compile : undefined
    // Share compiled code across recovery fixtures and give each one a fresh instance.
    const fullInterface = names.includes('wasm-interface')
    const precompile = fullInterface || names.some(name => Object.hasOwn(recoveryGroups, name)) ||
      names.includes('callback-recovery') || names.includes('gc-recovery') ||
      names.includes('wasm-bodies') || names.includes('wasm-sections')
    const included = fullInterface
      ? names.filter(name => Object.hasOwn(interfaceChecks, name))
      : []
    for (const name of names) {
      if (included.includes(name) || cliGroups.includes(name)) continue
      const start = performance.now()
      compile ??= moduleCompiler(work, selected, {precompile})
      if (name === 'wasm-interface' && included.length) {
        console.log('wasm-interface includes ' + included.join(', '))
      }
      groups[name](work, selected && precompile && name === 'depth' ? moduleCompiler(work, selected) : compile)
      console.log(`${name} passed in ${((performance.now() - start) / 1000).toFixed(1)}s`)
    }
    const cli = cliGroups.filter(name => names.includes(name))
    if (cli.length) await runFixtures(join(work, 'cli'), cli, selected)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
