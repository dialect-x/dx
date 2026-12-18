import {readFileSync} from 'node:fs'

const shared = new Map()

function example(file) {
  if (!shared.has(file)) shared.set(file, readFileSync(new URL('./builtin/' + file + '.dx', import.meta.url), 'utf8'))
  return shared.get(file)
}

/**
 * Selects compilable example modules in declaration order.
 * Shared examples use the mutable array and 32-bit scalar spellings.
 */
export function builtins(name) {
  if (name === 'text') return [example('format')]
  if (name === 'array') return [example('array'), example('array-write')]
  if (name === 'immutable-array') return [example('array').replaceAll(/\barray\//g, 'immutable-array/')]
  if (!['i32', 'i64', 'f32', 'f64'].includes(name)) return []
  const integer = name.startsWith('i')
  const files = ['arithmetic', integer ? 'signed-division' : 'float-division', 'comparison']
  if (integer) files.push('integer')
  return files.map(file => example(file).replaceAll(/\b[if]32\//g, name + '/'))
}
