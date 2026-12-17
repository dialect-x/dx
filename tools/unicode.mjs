import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'

const args = process.argv.slice(2)
const write = args[0] === '--write'
if (write) args.shift()
assert(args.length <= 1, 'Usage: node tools/unicode.mjs [--write] [UCD_DIRECTORY]')
const url = 'https://www.unicode.org/Public/17.0.0/ucd/'
function read(name, hash) {
  const data = args.length ? readFileSync(args[0] + '/' + name) :
    execFileSync('curl', ['-fsSL', url + name], {maxBuffer: 4 * 1024 * 1024})
  assert.equal(createHash('sha256').update(data).digest('hex'), hash, name)
  return data.toString().split('\n')
}

const fold = new Map(), upper = new Map(), lower = new Map()
const canonical = new Map(), compatibility = new Map(), combining = []
for (const line of read('CaseFolding.txt', 'ff8d8fefbf123574205085d6714c36149eb946d717a0c585c27f0f4ef58c4183')) {
  const [source, status, target] = line.split('; ')
  if (status === 'C' || status === 'F') fold.set(parseInt(source, 16), target)
}
for (const line of read('UnicodeData.txt', '2e1efc1dcb59c575eedf5ccae60f95229f706ee6d031835247d843c11d96470c')) {
  const fields = line.split(';')
  const code = parseInt(fields[0], 16)
  if (Number(fields[3])) combining.push(...scalar(code), Number(fields[3]))
  if (fields[5]) {
    const mapping = fields[5].replace(/^<[^>]+> /, '').split(' ').map(s => parseInt(s, 16))
    compatibility.set(code, mapping)
    if (!fields[5].startsWith('<')) canonical.set(code, mapping)
  }
  if (fields[12]) upper.set(code, fields[12])
  if (fields[13]) lower.set(code, fields[13])
}
for (const line of read('SpecialCasing.txt', 'efc25faf19de21b92c1194c111c932e03d2a5eaf18194e33f1156e96de4c9588')) {
  const [source, small, , capital, condition] = line.split('#')[0].split(';').map(s => s.trim())
  if (!source) continue
  if (condition) {
    if (!/^[a-z]{2}\b/.test(condition)) {
      assert.deepEqual([source, small, condition], ['03A3', '03C2', 'Final_Sigma'])
    }
    continue
  }
  const code = parseInt(source, 16)
  lower.set(code, small)
  upper.set(code, capital)
}

// Case-ignorable characters take precedence even when they are also cased.
const classes = new Uint8Array(0x110000)
for (const line of read('DerivedCoreProperties.txt', '24c7fed1195c482faaefd5c1e7eb821c5ee1fb6de07ecdbaa64b56a99da22c08')) {
  const [range, property] = line.split('#')[0].split(';').map(s => s.trim())
  if (property !== 'Cased' && property !== 'Case_Ignorable') continue
  const [start, end = start] = range.split('..').map(s => parseInt(s, 16))
  for (let i = start; i <= end; i++) classes[i] = Math.max(classes[i], property === 'Cased' ? 1 : 2)
}
function transitions(classes) {
  const units = []
  for (let i = 0; i < classes.length; i++) {
    if (classes[i] !== classes[i - 1]) units.push(i >>> 12, (i & 4095) * 4 + classes[i])
  }
  return units
}

// Split scalars below the surrogate range so the generated string always contains valid UTF-16.
function scalar(code) {
  return [code >>> 12, code & 4095]
}

const excluded = new Set()
const quick = new Map(['NFD_QC', 'NFC_QC', 'NFKD_QC', 'NFKC_QC'].map(key => [key, new Uint8Array(0x110000)]))
for (const line of read('DerivedNormalizationProps.txt', '71fd6a206a2c0cdd41feb6b7f656aa31091db45e9cedc926985d718397f9e488')) {
  const [range, property, value] = line.split('#')[0].split(';').map(s => s.trim())
  if (property !== 'Full_Composition_Exclusion' && !quick.has(property)) continue
  const [start, end = start] = range.split('..').map(s => parseInt(s, 16))
  if (property === 'Full_Composition_Exclusion') {
    for (let i = start; i <= end; i++) excluded.add(i)
  } else {
    assert(start >= 128 && (value === 'N' || (value === 'M' && property.endsWith('C_QC'))))
    quick.get(property).fill(value === 'N' ? 1 : 2, start, end + 1)
  }
}

function decompositions(name, mappings) {
  function expand(code) {
    return mappings.has(code) ? mappings.get(code).flatMap(expand) : [code]
  }
  const index = [], pool = [], offsets = new Map()
  for (const code of mappings.keys()) {
    assert(code >= 160)
    const sequence = expand(code)
    const key = sequence.join(',')
    if (!offsets.has(key)) {
      offsets.set(key, pool.length)
      pool.push(sequence.length, ...sequence.flatMap(scalar))
    }
    index.push(...scalar(code), offsets.get(key))
  }
  return [literal(name + '-index', index), literal(name + '-pool', pool)]
}

const pairs = []
for (const [code, direct] of canonical) {
  if (!excluded.has(code)) {
    assert.equal(direct.length, 2)
    pairs.push([...direct, code])
  }
}
pairs.sort(([a, b], [x, y]) => a - x || b - y)

function tables(name, map) {
  const planes = [[], []]
  const expansions = []
  for (const [code, target] of [...map].sort(([a], [b]) => a - b)) {
    const values = target.split(' ').map(hex => parseInt(hex, 16))
    if (values.length === 1 && values[0] === code) continue
    const plane = code >>> 16
    assert(plane <= 1 && values.every(value => value >>> 16 === plane))
    assert(plane === 0 || values.length === 1)
    planes[plane].push([code & 65535, ...values.map(value => value & 65535)])
  }
  const basic = pack(planes[0], expansions)
  const first = name === 'upper' ? 97 : 65
  assert.deepEqual(basic.slice(0, 3), [first, 52, first ^ 32])
  return [literal(name + '-basic', basic), literal(name + '-supplementary', pack(planes[1], expansions)),
    literal(name + '-expansions', expansions)]
}

function pack(rows, expansions) {
  const table = []
  for (let i = 0; i < rows.length; i++) {
    const [start, ...values] = rows[i]
    if (values.length > 1) {
      table.push(start, 0, expansions.length)
      expansions.push(values.length, ...values)
      continue
    }
    const step = rows[i + 1]?.[0] - start
    let end = start
    while (step === 1 || step === 2) {
      const next = rows[i + 1]
      if (next?.length !== 2 || next[0] !== end + step || next[1] - next[0] !== values[0] - start) break
      end = next[0]
      i++
    }
    table.push(start, 2 * (end - start + 1) + Number(end > start && step === 2), values[0])
  }
  return table
}

function literal(name, units) {
  assert(units.every(n => n >= 0 && n <= 65535 && (n < 0xd800 || n > 0xdfff)))
  const encoded = units.map(n => '\\u' + n.toString(16).padStart(4, '0')).join('')
  return '(fn/private ' + name + ' [] text/T\n  "' + encoded + '")\n'
}

const file = new URL('../std/unicode.dx', import.meta.url)
const source = readFileSync(file, 'utf8')
const marker = '; Generated by tools/unicode.mjs'
const parts = source.split(marker)
assert.equal(parts.length, 2)
const generated = parts[0] + marker + ' from ' + url + '.\n; See unicode-license.txt.\n' +
  [...tables('fold', fold), ...tables('upper', upper), ...tables('lower', lower),
    literal('case-classes', transitions(classes)),
    ...Array.from(quick, ([key, values]) => literal(key.slice(0, -3).toLowerCase() + '-quick', transitions(values))),
    literal('combining-classes', combining),
    ...decompositions('canonical', canonical), ...decompositions('compatibility', compatibility),
    literal('compositions', pairs.flatMap(row => row.flatMap(scalar)))].join('\n')
if (write) writeFileSync(file, generated)
else assert(source === generated, 'Regenerate with node tools/unicode.mjs --write')
