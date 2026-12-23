// Only source checkouts need this reader.
// Match the public forms and source offsets in pkg/documentation/declaration.dx.
const visible = new Set(['fn', 'struct', 'enum', 'struct/opaque', 'enum/opaque', 'type/alias',
  'trait', 'trait/view', 'import/fn', 'import/values', 'memory'])

function overview(source) {
  if (!source.startsWith('; @module')) return ''
  const lines = source.split(/\r\n?|\n/)
  if (lines[0] !== '; @module') return ''
  const body = []
  let row = 1
  while (lines[row]?.startsWith(';')) body.push(lines[row++].replace(/^; ?/, ''))
  return lines[row] ? '' : body.join('\n')
}

// An example function contributes its call and the types of its named parameters.
function declarations(source, examples = false) {
  const members = []
  const stack = []
  let line = 1, lastForm = 0, nextLine = 0
  let leading = [], member, fields, parameter, types, requiresImport = false
  const tokens = /^#![^\r\n]*|;[^\r\n]*|\r\n?|\n|"(?:\\.|[^"\\])*"|["()[\]{}]|[^\p{White_Space},;()[\]{}"]+|,/gsu
  let token
  while ((token = tokens.exec(source))) {
    const {0: value, index} = token
    if (index === 0 && value.startsWith('#!')) continue
    if (value === '\n' || value.startsWith('\r')) {
      line++
      continue
    }
    if (value[0] === ';') {
      if (stack.length) continue
      const note = value.replace(/^; ?/, '')
      if (line === lastForm) member.doc ||= note
      else {
        if (line !== nextLine) leading = []
        leading.push(note)
        nextLine = line + 1
      }
      continue
    }
    if (value === ',' && stack.length) continue
    const open = value.length === 1 ? '([{'.indexOf(value) : -1
    const close = value.length === 1 ? ')]}'.indexOf(value) : -1
    if (value === '"' || (close >= 0 && stack[stack.length - 1] !== close)) break
    if (!stack.length) {
      if (open < 0) break
      member = {line, offset: index, doc: line === nextLine ? leading.join('\n') : ''}
      if (examples) types = []
      fields = []
      nextLine = 0
    } else if (close >= 0 && stack.length === 1) {
      lastForm = line
      const head = fields?.[0]
      if (head && fields.length >= (head === 'fn' ? 4 : 2)) {
        if (examples && head === 'fn' && fields.length === 5) {
          const call = fields[4]
          const target = call.slice(1).split(/[ )]/, 1)[0]
          const symbol = target.slice(target.indexOf('/') + 1)
          const result = fields[3]
          const signature = call + '  ' + (types.length ? '(-> ' + types.join(' ') + ' ' + result + ')' : result)
          Object.assign(member, {call, symbol, signature, requiresImport})
          members.push(member)
        } else if (!examples) {
          if (head === 'fn') fields.pop()
          if (head.endsWith('/opaque')) fields.length = 2
          member.symbol = fields[1].startsWith('(') ? fields[1].slice(1).split(/[ )]/, 1)[0] : fields[1]
          member.signature = '(' + fields.join(' ') + ')'
          members.push(member)
        }
      }
    } else if (fields) {
      // Skip the rest of a private declaration without assembling its body.
      if (examples && stack.length === 1 && !fields.length && value === 'import') requiresImport = true
      if (stack.length === 1 && !fields.length && !visible.has(value)) fields = undefined
      else {
        if (stack.length === 1) fields.push('')
        const previous = fields[fields.length - 1]
        if (fields.length === 2 && (!previous || previous === '(' && close < 0)) member.nameOffset = index
        const space = previous && !'([{'.includes(previous[previous.length - 1]) && close < 0
        fields[fields.length - 1] += (space ? ' ' : '') + value
        // Keep the full nested type when a parameter contains another group.
        if (examples && fields.length === 3) {
          if (stack.length === 2 && open === 0) parameter = fields[2].length
          if (stack.length === 3 && close === 0) types.push(fields[2].slice(fields[2].indexOf(' ', parameter) + 1, -1))
        }
      }
    }
    if (open >= 0) stack.push(open)
    if (close >= 0) stack.pop()
    if (value[0] === '"') line += value.match(/\r\n?|\n/g)?.length ?? 0
  }
  return {header: overview(source), members}
}

/** Supplies offline help before the packaged dX documentation reader is available. */
export function catalog(source, name, {symbol, term, sexp, local, extra = []} = {}) {
  const {header, members} = declarations(source)
  const needle = !symbol && term?.toLowerCase()
  const operations = extra.flatMap(example => symbol && !example.includes('/' + symbol) ? [] : declarations(example, true).members)
  const found = members.concat(operations).filter(item => (!symbol || item.symbol === symbol) &&
    (!needle || ((local ? '' : name + '/') + item.symbol + ' ' + item.doc).toLowerCase().includes(needle)))
  if ((symbol || needle) && !found.length) return ''
  const lines = []
  if (sexp) {
    lines.push('(module ' + JSON.stringify(name))
    if (header) lines.push('  (doc ' + JSON.stringify(header) + ')')
    for (const item of found) {
      lines.push('  (member ' + JSON.stringify(name + '/' + item.symbol),
        '    ' + (item.call ? '(builtin ' + item.signature + ')' : item.signature))
      if (local) lines.push(`    (location ${item.line} ${item.offset} ${item.nameOffset})`)
      lines.push('    (doc ' + JSON.stringify(item.doc) + '))')
    }
    return lines.join('\n') + ')'
  }
  if (!symbol && !needle) {
    lines.push(local ? name : '(import ' + name + ')', '')
    if (header) lines.push(header, '')
  }
  for (const item of found) {
    if (symbol) {
      if (item.call) lines.push(item.requiresImport ? 'Built-in operation' : 'Built-in operation (no import required)', '')
      lines.push(item.signature, '', item.doc)
    } else if (needle) {
      lines.push(name + '/' + item.symbol + '  ' + item.doc.split('\n')[0])
    } else {
      if (item === operations[0]) lines.push('', item.requiresImport ? 'Built-in operations' : 'Built-in operations (no import required)', '')
      lines.push(item.signature, '  ' + item.doc.split('\n')[0])
    }
  }
  return lines.join('\n')
}
