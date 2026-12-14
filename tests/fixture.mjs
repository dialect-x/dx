import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {compileStandalone} from '../tools/standalone.mjs'
import {fixtureCompiler} from '../tools/moonbit.mjs'

/** Compiles independent module graphs with the selected compiler. */
export function moduleCompiler(work, compiler) {
  if (!compiler) return fixtureCompiler(work)
  return (source, modules = new Map(), assembler) => {
    if (assembler) throw new Error('An assembler comparison requires the bootstrap compiler')
    // Each fixture needs a fresh import tree so a previous dependency cannot mask a missing file.
    const dir = mkdtempSync(join(work, 'module-'))
    const entry = join(dir, 'entry.dx')
    writeFileSync(entry, source, {flag: 'wx'})
    for (const [name, body] of modules) {
      if (name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid fixture path ' + name)
      const file = join(dir, name + '.dx')
      mkdirSync(dirname(file), {recursive: true})
      writeFileSync(file, body, {flag: 'wx'})
    }
    return compileStandalone(compiler, entry, 'module')
  }
}
