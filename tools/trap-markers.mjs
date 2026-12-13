// Probe instructions have the same encoded width as the original opcodes.
// Addition and opposite-signed truncation preserve the operand and result types.
const probes = new Map([
  // Only assemble the probe.
  // Switching tail mode preserves all index bytes.
  // The last field counts unsigned LEB128 immediates after the opcode.
  ['call', [0x10, 'return_call', 0x12, 1]],
  ['call_indirect', [0x11, 'return_call_indirect', 0x13, 2]],
  ['return_call_indirect', [0x13, 'call_indirect', 0x11, 2]],
  ['call_ref', [0x14, 'return_call_ref', 0x15, 1]],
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

// Signed and unsigned truncations occupy consecutive single-byte opcodes.
for (const [op, signed] of [
  ['i32.trunc_f32', 0xa8], ['i32.trunc_f64', 0xaa],
  ['i64.trunc_f32', 0xae], ['i64.trunc_f64', 0xb0],
]) {
  probes.set(op + '_s', [signed, op + '_u', signed + 1])
  probes.set(op + '_u', [signed + 1, op + '_s', signed])
}

// Skip WAT strings, including quoted identifiers.
// A source string can contain the literal spelling of a compiler marker.
/**
 * Use to prepare WAT without diagnostic annotations.
 * Remove compiler trap markers while preserving matching text inside quoted strings.
 */
export function stripTrapMarkers(wat) {
  if (!wat.includes('(;dx.trap ')) return wat
  return wat.replace(/"(?:\\[\s\S]|[^"\\])*"| \(;dx\.trap \d+ \d+;\)/g,
    token => token.startsWith('"') ? token : '')
}

/**
 * Use to map potential traps back to source positions.
 * Produce probe WAT and record marked operations in binary instruction order.
 */
export function trapProbe(wat) {
  const traps = []
  if (!wat.includes('(;dx.trap ')) return {wat, traps}
  // The compiler emits folded WAT.
  // An operator follows its operands in the binary, so record its location when the enclosing form closes.
  const pending = []
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|\(([\w.]+) \(;dx\.trap (\d+) (\d+);\)|[()]/g
  const probe = wat.replace(tokens, (token, op, line, column) => {
    if (op) {
      const [original, replacement, changed, indexes = 0] = probes.get(op)
      pending.push({original, changed, indexes, line: Number(line), column: Number(column)})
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
