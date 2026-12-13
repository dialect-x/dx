import {coordinate} from './coordinate.mjs'
import {resolve} from 'node:path'
import {createCompilerSession, queryPosition} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'

const [mode, ...args] = process.argv.slice(2)
const usage = `Usage: dx ${mode} FILE LINE COLUMN`
const definition = mode === 'definition'
const [file, line, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log(usage)
  console.log(definition
    ? 'Print the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
    : 'Print a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
if (args.length !== 3 || !coordinate(line) || !coordinate(column)) {
  console.error(usage)
  process.exit(2)
}
try {
  const compiler = createCompilerSession(readFile)
  const result = queryPosition(compiler, resolve(file), mode, Number(line), Number(column))
  if (result) console.log(result)
  else {
    console.error(`${file}:${line}:${column}: no ${mode} at this position`)
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
