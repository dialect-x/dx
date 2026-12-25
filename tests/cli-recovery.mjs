import {recoveryFixtures, checkFloatRecovery} from './recovery-fixtures.mjs'
import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {moduleCompiler} from './fixture.mjs'

const compiler = process.argv[3]
const root = resolve(process.argv[2], 'source project')
const compile = moduleCompiler(root, compiler, {precompile: true})

mkdirSync(root, {recursive: true})
execFileSync('bash', [fileURLToPath(new URL('./commands/recover-format.sh', import.meta.url)), '--compiler', compiler])
const {recoveredModules, checkContinuations} = recoveryFixtures(root, compiler, compile)

checkContinuations()
checkFloatRecovery(root, recoveredModules, compile)
