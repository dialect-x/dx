import {readdirSync, readFileSync} from 'node:fs'

// The installed host and dX readers share the same expanded examples.
const root = new URL('./operation/', import.meta.url)
const files = new Set(readdirSync(root))

/** Reads the bundled examples for one standard module in declaration order. */
export function builtins(name) {
  const sources = []
  for (let i = 0; ; i++) {
    const file = name + '-' + i + '.dx'
    if (!files.has(file)) return sources
    sources.push(readFileSync(new URL(file, root), 'utf8'))
  }
}
