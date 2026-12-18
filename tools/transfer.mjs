/** Exchanges packed bytes and text through the fixed page of a dX tool. */
export function transfer(api) {
  const page = Buffer.from(api.memory.buffer)
  const capacity = page.length / 2

  function input(bytes) {
    const target = api.buffer(bytes.length)
    for (let offset = 0; offset < bytes.length; offset += page.length) {
      api['copy-input'](target, offset, bytes.copy(page, 0, offset))
    }
    return target
  }

  // Split by unit count so a pair may straddle adjacent pages in either direction.
  function inputText(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a string')
    const target = api['text-buffer'](text.length)
    for (let offset = 0; offset < text.length; offset += capacity) {
      const count = page.write(text.slice(offset, offset + capacity), 'utf16le') / 2
      api['copy-units'](target, offset, count)
    }
    return target
  }

  // A bounded preview can request just its visible prefix.
  function readText(value, length = api.units(value)) {
    let result = ''
    for (let offset = 0; offset < length; offset += capacity) {
      const count = Math.min(length - offset, capacity)
      api['copy-text'](value, offset, count)
      result += page.toString('utf16le', 0, count * 2)
    }
    return result
  }

  function readBytes(value) {
    const bytes = Buffer.allocUnsafe(api.size(value))
    for (let offset = 0; offset < bytes.length; offset += page.length) {
      const count = Math.min(bytes.length - offset, page.length)
      api['copy-bytes'](value, offset, count)
      page.copy(bytes, offset, 0, count)
    }
    return bytes
  }

  return {input, inputText, readText, readBytes}
}
