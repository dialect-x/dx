// Keep the call and its type together so release checks can compile every example.
function operation(name, symbol, parameters, result, doc, operands = Object.keys(parameters).join(' ')) {
  const call = '(' + name + '/' + symbol + ' ' + operands + ')'
  const type = '(-> ' + Object.values(parameters).join(' ') + ' ' + result + ')'
  return {symbol, parameters, result, call, signature: call + '  ' + type, doc}
}

/** Lists compiler operations and identifies those requiring the standard module. */
export function builtins(name) {
  const entry = (...args) => operation(name, ...args)
  if (name === 'text') {
    const call = '(text/format "score " 1)'
    return [{
      symbol: 'format', parameters: {}, result: 'text/T', call, signature: call + '  text/T', requiresImport: true,
      doc: [
        'Formats zero or more arguments and requires `(import std/text)`.',
        'This variadic form renders each argument in order without separators.',
        'Text passes through directly and other values must implement `text/Display`.',
        'The example returns `"score 1"` and `(text/format)` returns `""`.',
      ].join('\n'),
    }]
  }
  if (name === 'array' || name === 'immutable-array') {
    const items = `(${name}/T A)`
    const words = `(${name}/T i32/T)`
    const steps = `(${name}/T (FnRef i32/T i32/T))`
    const index = 'i32/T'
    const shared = [
      entry('length', {items}, index, 'Returns the number of elements.'),
      entry('get', {items, index}, 'A', `Reads a zero-based index and traps if it is out of bounds.\nUse ${name}/maybe-get for a checked lookup.`),
      entry('literal', {first: 'A', second: 'A'}, items,
        'Creates an array from zero or more values in order.\nUse _ for the element type when it can be inferred.', 'A first second'),
      entry('repeat', {value: 'A', count: index}, items, 'Evaluates the value once and stores it in every slot.'),
      entry('new-default', {count: index}, words,
        'Allocates slots with the default value of the element type.\nThis example uses zero-initialized i32/T slots.', 'i32/T count'),
      entry('from-data', {offset: index, count: index}, words,
        'Reads numeric elements from a passive data segment.\nThe offset counts bytes and the count measures elements.', 'i32/T seed offset count'),
      entry('from-elements', {offset: index, count: index}, steps,
        'Copies references from a passive element segment.\nThis example uses a segment of (FnRef i32/T i32/T) callbacks.', 'steps offset count'),
    ]
    if (name === 'immutable-array') return shared
    return [
      ...shared,
      entry('set', {items, index, value: 'A'}, 'unit/T', 'Writes a zero-based index and traps if it is out of bounds.'),
      entry('fill', {items, start: index, value: 'A', count: index}, 'unit/T', 'Writes count copies of value starting at start.'),
      entry('copy', {target: items, offset: index, source: items, start: index, count: index}, 'unit/T',
        'Copies count elements from source at start to target at offset, allowing overlap.'),
      entry('init-data', {target: words, start: index, offset: index, count: index}, 'unit/T',
        'Copies numeric elements from a passive data segment at a byte offset into existing slots.', 'seed target start offset count'),
      entry('init-elements', {target: steps, start: index, offset: index, count: index}, 'unit/T',
        'Copies references from a passive element segment into existing slots.', 'steps target start offset count'),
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
  const unsigned = {
    'less-unsigned': 'Compares unsigned integers and returns true when left is less than right.',
    'less-equal-unsigned': 'Compares unsigned integers and returns true when left is less than or equal to right.',
    'greater-unsigned': 'Compares unsigned integers and returns true when left is greater than right.',
    'greater-equal-unsigned': 'Compares unsigned integers and returns true when left is greater than or equal to right.',
  }
  const bits = {
    '%': 'Returns the signed remainder and traps on a zero divisor.',
    '&': 'Computes bitwise AND.', '|': 'Computes bitwise OR.', '^': 'Computes bitwise XOR.',
    '<<': 'Shifts left.', '>>': 'Shifts right with sign extension.', '>>>': 'Shifts right with zero fill.',
  }
  return [
    ...Object.entries(arithmetic).map(([op, doc]) => entry(op, pair, type, doc)),
    ...Object.entries(comparison).map(([op, doc]) => entry(op, pair, 'bool/T', doc)),
    ...(integer ? Object.entries(unsigned).map(([op, doc]) => entry(op, pair, 'bool/T', doc)) : []),
    ...(integer ? Object.entries(bits).map(([op, doc]) => entry(op, pair, type, doc)) : []),
  ]
}
