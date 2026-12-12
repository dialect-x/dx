// Skip WAT strings, including quoted identifiers. A source string can contain
// the literal spelling of a compiler marker.
export function replaceTrapMarkers(wat, replace) {
  if (!wat.includes('(;dx.trap ')) return wat
  return wat.replace(/"(?:\\[\s\S]|[^"\\])*"|unreachable \(;dx\.trap (\d+) (\d+);\)/g,
    (token, line, column) => line === undefined ? token : replace(Number(line), Number(column)))
}
