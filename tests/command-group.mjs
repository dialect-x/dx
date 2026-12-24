import {readFileSync} from 'node:fs'

/** Lists command groups in execution order, including the insertion point for shell groups. */
export const commandGroups = readFileSync(new URL('command-groups.txt', import.meta.url), 'utf8')
  .trimEnd().split('\n').map(line => line.split(/\s+/))

/** Lists the standalone emission selectors accepted by the comparison suite. */
export const emissionGroups = commandGroups.filter(([, , kind]) => kind === 'emit').map(([, name]) => {
  if (!name.endsWith('-emission')) throw new Error('Invalid emission group ' + name)
  return name.slice(0, -'-emission'.length)
})

/** Partitions standalone checker revisions into independent command tests. */
export const standaloneEditGroups = Object.fromEntries(commandGroups
  .filter(([, , kind]) => kind === 'edit').map(([, name, , ...checks]) => [name, checks]))
