import {readdirSync} from 'node:fs'

/** Lists the Markdown guides under a reference directory in a stable order. */
export function guidePages(root) {
  return readdirSync(root, {recursive: true}).filter(name => name.endsWith('.md')).sort()
}
