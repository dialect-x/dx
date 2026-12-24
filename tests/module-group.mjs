import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'

function dxGroup(name) {
  return (work, compile, selection) =>
    execFileSync('bash', ['tests/wasm/group.sh', name, ...selection], {stdio: 'inherit'})
}

/** Runs shared dX module checks in inventory order. */
export const moduleGroups = Object.fromEntries(
  readFileSync(new URL('./wasm-groups.txt', import.meta.url), 'utf8').trimEnd().split('\n')
    .map(line => line.split(' '))
    .filter(([, kind]) => kind === 'module')
    .map(([name]) => [name, dxGroup(name)]))

/** Lists independent dX drivers that can share the suite's worker pool. */
export const driverGroups = Object.keys(moduleGroups)
