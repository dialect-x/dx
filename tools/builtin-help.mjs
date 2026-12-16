// Keep the call and its type together so release checks can compile every example.
function operation(name, symbol, parameters, result, doc) {
  const call = '(' + name + '/' + symbol + ' ' + Object.keys(parameters).join(' ') + ')'
  const type = '(-> ' + Object.values(parameters).join(' ') + ' ' + result + ')'
  return {symbol, parameters, result, call, signature: call + '  ' + type, doc}
}

/** Lists compiler operations available without importing the corresponding standard module. */
export function builtins(name) {
  const entry = (symbol, parameters, result, doc) => operation(name, symbol, parameters, result, doc)
  if (name === 'array') {
    const items = '(array/T A)'
    const index = 'i32/T'
    return [
      entry('length', {items}, index, 'Returns the number of elements.'),
      entry('get', {items, index}, 'A', 'Reads a zero-based index and traps if it is out of bounds.\nUse array/maybe-get for a checked lookup.'),
      entry('set', {items, index, value: 'A'}, 'unit/T', 'Writes a zero-based index and traps if it is out of bounds.'),
      entry('repeat', {value: 'A', count: index}, items, 'Creates an array with the same value in every slot.'),
      entry('fill', {items, start: index, value: 'A', count: index}, 'unit/T', 'Writes count copies of value starting at start.'),
      entry('copy', {target: items, offset: index, source: items, start: index, count: index}, 'unit/T',
        'Copies count elements from source at start to target at offset, allowing overlap.'),
    ]
  }
  if (!['i32', 'i64', 'f32', 'f64'].includes(name)) return []
  const type = name + '/T'
  const integer = name.startsWith('i')
  const pair = {left: type, right: type}
  const arithmetic = {
    '+': 'Adds two values.', '-': 'Subtracts right from left.', '*': 'Multiplies two values.',
    '/': integer ? 'Divides signed integers toward zero and traps on zero or overflow.' : 'Divides left by right.',
  }
  const comparison = {
    '=': 'Tests equality.', '!=': 'Tests inequality.', '<': 'Tests whether left is smaller.',
    '<=': 'Tests whether left is smaller or equal.', '>': 'Tests whether left is greater.',
    '>=': 'Tests whether left is greater or equal.',
  }
  const bits = {
    '%': 'Returns the signed remainder and traps on a zero divisor.',
    '&': 'Computes bitwise AND.', '|': 'Computes bitwise OR.', '^': 'Computes bitwise XOR.',
    '<<': 'Shifts left.', '>>': 'Shifts right with sign extension.', '>>>': 'Shifts right with zero fill.',
  }
  return [
    ...Object.entries(arithmetic).map(([op, doc]) => entry(op, pair, type, doc)),
    ...Object.entries(comparison).map(([op, doc]) => entry(op, pair, 'bool/T', doc)),
    ...(integer ? Object.entries(bits).map(([op, doc]) => entry(op, pair, type, doc)) : []),
  ]
}
