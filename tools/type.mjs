import {coordinate} from './coordinate.mjs'
import {resolve} from 'node:path'
import {createCompilerSession} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'

const args = process.argv.slice(2)
const [file, line, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log('Usage: dx type FILE LINE COLUMN\nPrint a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
if (args.length !== 3 || !coordinate(line) || !coordinate(column)) {
  console.error('Usage: dx type FILE LINE COLUMN')
  process.exit(2)
}
try {
  const compiler = createCompilerSession(readFile)
  const result = compiler.type_at(resolve(file), Number(line), Number(column))
  if (result) console.log(result)
  else {
    console.error(`${file}:${line}:${column}: no type at this position`)
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
