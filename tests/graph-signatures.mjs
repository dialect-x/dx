import {readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {parentPort, workerData} from 'node:worker_threads'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {isModuleFile, readFile} from '../tools/check-source.mjs'

// Scan declarations independently of the dX compiler's import graph.
const compiler = createCompilerSession(readFile, workerData)
const signatures = []
const files = readdirSync('compiler').sort().filter(isModuleFile)
for (const file of files) {
  const path = resolve('compiler', file)
  const lines = readFile(path).split('\n')
  for (const [row, line] of lines.entries()) {
    const found = /^(\((?:fn(?:\/private)?|import\/(?:fn|values))\s+\(?)([^\s)]+)/.exec(line)
    if (!found) continue
    const key = file.slice(0, -3) + '/' + found[2]
    signatures.push([key, compiler.type_at(path, row + 1, found[1].length + 1)])
  }
}
parentPort.postMessage(signatures)
