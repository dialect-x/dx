// Probe instructions have the same encoded width as the original opcodes.
// Integer addition also preserves the operand and result types.
const probes = new Map([
  ['unreachable', [0x00, 'nop', 0x01]],
  ['i32.div_s', [0x6d, 'i32.add', 0x6a]],
  ['i32.div_u', [0x6e, 'i32.add', 0x6a]],
  ['i32.rem_s', [0x6f, 'i32.add', 0x6a]],
  ['i32.rem_u', [0x70, 'i32.add', 0x6a]],
  ['i64.div_s', [0x7f, 'i64.add', 0x7c]],
  ['i64.div_u', [0x80, 'i64.add', 0x7c]],
  ['i64.rem_s', [0x81, 'i64.add', 0x7c]],
  ['i64.rem_u', [0x82, 'i64.add', 0x7c]],
])

// Skip WAT strings, including quoted identifiers. A source string can contain
// the literal spelling of a compiler marker.
export function stripTrapMarkers(wat) {
  if (!wat.includes('(;dx.trap ')) return wat
  return wat.replace(/"(?:\\[\s\S]|[^"\\])*"| \(;dx\.trap \d+ \d+;\)/g,
    token => token.startsWith('"') ? token : '')
}

export function trapProbe(wat) {
  const traps = []
  if (!wat.includes('(;dx.trap ')) return {wat, traps}
  // The compiler emits folded WAT. An operator follows its operands in
  // the binary, so record its location when the enclosing form closes.
  const pending = []
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|\(([\w.]+) \(;dx\.trap (\d+) (\d+);\)|[()]/g
  const probe = wat.replace(tokens, (token, op, line, column) => {
    if (op) {
      const [original, replacement, changed] = probes.get(op)
      pending.push({original, changed, line: Number(line), column: Number(column)})
      return '(' + replacement
    }
    if (token === '(') pending.push(null)
    if (token === ')') {
      const trap = pending.pop()
      if (trap) traps.push(trap)
    }
    return token
  })
  return {wat: probe, traps}
}
