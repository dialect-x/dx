/** Exchanges packed bytes and text through the fixed page of a dX tool. */
export function transfer(api) {
  const page = Buffer.from(api.memory.buffer)

  function input(bytes) {
    const target = api.buffer(bytes.length)
    for (let offset = 0; offset < bytes.length; offset += page.length) {
      api['copy-input'](target, offset, bytes.copy(page, 0, offset))
    }
    return target
  }

  function readText(value) {
    const length = api.units(value)
    const capacity = page.length / 2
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

  return {input, readText, readBytes}
}
