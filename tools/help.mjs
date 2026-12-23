import {existsSync, readFileSync, readdirSync} from 'node:fs'
import {isModuleFile, readFile, SourceError} from './check-source.mjs'
import {builtins} from './builtin-help.mjs'

const root = new URL('../std/', import.meta.url)
const args = process.argv.slice(2)
const sexp = args[0] === '--sexp'
const topics = sexp ? args.slice(1) : args
const [topic, arg, member] = topics
const libraryTopic = topic === 'std' || topic?.startsWith('std/') || topic === '--search'
const modules = libraryTopic && readdirSync(root).filter(isModuleFile)
  .map(name => name.slice(0, -3)).sort()

function fail(message) {
  console.error(message)
  process.exitCode = 2
}

let catalog
if (topic === '--file' || (libraryTopic && (topic !== 'std' || sexp || arg))) {
  // Checkout help runs offline even without a seed and never needs the compiler or its cache.
  catalog = existsSync(new URL('../lib/catalog.wasm', import.meta.url))
    ? (await import('./documentation.mjs')).catalogReader().catalog
    : (await import('./checkout-catalog.mjs')).catalog
}

function library(name, symbol, term) {
  return catalog(readFileSync(new URL(name + '.dx', root), 'utf8'), 'std/' + name,
    {sexp, symbol, term, extra: builtins(name)})
}

function showLibrary(name, symbol) {
  if (!modules.includes(name)) return fail('Unknown module std/' + name + '. Try dx help std.')
  const text = library(name, symbol)
  if (!text) return fail('Unknown symbol ' + symbol + '. Try dx help std/' + name + '.')
  console.log(text)
}

function showFile(path, symbol, term) {
  try {
    const source = readFile(path === '-' ? 0 : path)
    const name = path === '-' ? '<stdin>' : path
    const text = catalog(source, name, {sexp, symbol, term, local: true})
    if (!text && term) return fail('No documentation in ' + name + ' matches ' + term + '.')
    if (!text) return fail('Unknown symbol ' + symbol + '. Try dx help --file ' + JSON.stringify(path) + '.')
    console.log(text)
  } catch (error) {
    if (error instanceof SourceError) return fail(error.message)
    throw error
  }
}

function help() {
  if (topic === '--file') {
    if (arg && member === '--search' && topics.length === 4 && topics[3]) return showFile(arg, '', topics[3])
    if (!arg || topics.length > 3 || member === '--search' || member === '') return fail('Usage: dx help [--sexp] --file FILE [SYMBOL | --search TERM]')
    return showFile(arg, member)
  }
  if (sexp && topic !== 'std' && !topic?.startsWith('std/') && topic !== '--search') {
    return fail('Usage: dx help --sexp {std[/MODULE[/SYMBOL]] | --search TERM | --file FILE [SYMBOL | --search TERM]}')
  }
  if (topic === '--search' && arg && topics.length === 2) {
    let matched = false
    for (const name of modules) {
      const text = library(name, '', arg)
      if (!text) continue
      matched = true
      console.log(text)
    }
    if (!matched) return fail('No standard library documentation matches ' + arg + '.')
    return
  }
  if (topic === 'std' && topics.length === 1) {
    if (sexp) return modules.forEach(name => showLibrary(name))
    console.log('Use dx help std/MODULE or dx help std/MODULE/SYMBOL.\n')
    for (const name of modules) console.log('std/' + name)
    return
  }
  if (topic === 'std' && arg && topics.length <= 3) return showLibrary(arg, member)
  const path = /^std\/([^/]+)(?:\/(.+))?$/.exec(topic)
  if (path && topics.length <= (path[2] ? 1 : 2)) return showLibrary(path[1], path[2] ?? arg)
  fail('Unknown help topic.' +
    ' Try dx help.')
}
help()
