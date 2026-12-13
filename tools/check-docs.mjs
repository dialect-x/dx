// Check the public declaration comments in maintained dX modules.
import {readdirSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {relative} from 'node:path'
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
    const lines = readFileSync(path, 'utf8').split(/\r?\n/)
    for (const [row, line] of lines.entries()) {
      const head = /^\(([^\s()]+)/.exec(line)?.[1]
      if (!head || ['import', 'impl', 'test'].includes(head) || head.split(/[&/]/).includes('private')) continue
      checked++
      if (/^;; Use (?:to|when you want to) .+\.$/.test(lines[row - 2]) &&
          /^;; [A-Z][A-Za-z]+,? .+\.$/.test(lines[row - 1])) continue
      console.error(relative(root, fileURLToPath(path)) + ':' + (row + 1) +
        ': expected a use case and an action on two ;; lines before ' + head)
      process.exitCode = 1
    }
  }
}

for (const folder of ['std', 'compiler', 'tools', 'examples', 'bench']) {
  check(new URL('../' + folder + '/', import.meta.url))
}
if (!process.exitCode) console.log(checked + ' documented dX declarations')
