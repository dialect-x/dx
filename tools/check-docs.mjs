// Check the public declaration comments in maintained dX modules.
import {readdirSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {relative} from 'node:path'
import {declarations, moduleHeader, problem} from './documentation.mjs'
import {isModuleFile} from './check-source.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
let checked = 0

function check(dir) {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const path = new URL(entry.name, dir)
    if (entry.isDirectory()) {
      check(new URL(entry.name + '/', dir))
      continue
    }
    if (!isModuleFile(entry.name)) continue
    const source = readFileSync(path, 'utf8')
    if (/^; @module(?:\r|\n|$)/.test(source)) {
      const header = moduleHeader(source)
      const issue = header ? problem({markdown: header.markdown.trim()}) : 'expected a detached module header'
      if (issue) {
        console.error(relative(root, fileURLToPath(path)) + ':1: ' + issue)
        process.exitCode = 1
      }
    }
    for (const form of declarations(source)) {
      const {row, head} = form
      if (!head || ['import', 'impl', 'test'].includes(head) || head.split(/[&/]/).includes('private')) continue
      checked++
      const issue = problem(form)
      if (!issue) continue
      console.error(relative(root, fileURLToPath(path)) + ':' + (row + 1) + ': ' + issue + ' for ' + head)
      process.exitCode = 1
    }
  }
}

for (const folder of ['std', 'pkg', 'compiler', 'tools', 'examples', 'bench']) {
  check(new URL('../' + folder + '/', import.meta.url))
}
if (!process.exitCode) console.log(checked + ' documented dX declarations')
