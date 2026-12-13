// Track all fences so a quoted example inside a longer fence stays inert.
// Keep offsets in the original text, including indentation and CRLF.
function* scan(source, prose) {
  const lines = /[^\r\n]*(?:\r\n|\n|\r|$)/g
  let open, line = 0
  while (lines.lastIndex < source.length) {
    const match = lines.exec(source)
    line++
    const fence = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(match[0])
    if (!fence || (!open && fence[1][0] === '`' && fence[2].includes('`'))) {
      if (prose && !open) yield match[0].replace(/[\r\n]+$/, '')
      continue
    }
    const [, marker, info] = fence
    if (!open) {
      open = {marker, language: info.trim().split(/\s+/, 1)[0], line, start: lines.lastIndex}
    } else if (marker.startsWith(open.marker) && !info.trim()) {
      if (!prose) yield {...open, end: match.index}
      open = null
    }
  }
}

/** Yields closed code blocks with their opening line, language and original offsets. */
export function codeBlocks(source) {
  return scan(source, false)
}

/** Yields lines outside Markdown code fences, excluding the fence markers. */
export function proseLines(source) {
  return scan(source, true)
}
