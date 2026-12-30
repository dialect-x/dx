import {projectPath} from './bridge'

/** Limits reads from a workspace to two MiB per input. */
export const inputLimit = 2 * 1024 * 1024

/** Caps explicit workspace navigation before returning incomplete results. */
export const searchLimit = 8192

/** Names generated or hidden directory trees excluded from caller discovery. */
export const skipped = ['.git', '.local', 'node_modules', '_build', 'target']

/** Accepts the relative source, data and manifest inputs of a dX build. */
export function inputPath(path: string) {
  if (!/\.(?:dx|json|csv|wit)$|(?:^|\/)dx\.lock$/.test(path)) throw new Error('Unsupported dX input')
  return projectPath(path)
}
