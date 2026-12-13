// Track all fences so a quoted example inside a longer fence stays inert.
// Keep offsets in the original text, including indentation and CRLF.
/**
 * Use to locate fenced examples in a Markdown document.
 * Yield each closed block with its opening line, language and original content offsets.
 */
export function* codeBlocks(source) {
  const lines = /[^\r\n]*(?:\r\n|\n|\r|$)/g
  let open, line = 0
  while (lines.lastIndex < source.length) {
    const match = lines.exec(source)
    line++
    const fence = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(match[0])
    if (!fence) continue
    const [, marker, info] = fence
    if (!open) {
      if (marker[0] === '`' && info.includes('`')) continue
      open = {marker, language: info.trim().split(/\s+/, 1)[0], line, start: lines.lastIndex}
    } else if (marker.startsWith(open.marker) && !info.trim()) {
      yield {...open, end: match.index}
      open = null
    }
  }
}
