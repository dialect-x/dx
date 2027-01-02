/** Names the opaque WasmGC values exchanged with a dX module. */
export type Ref = object

/** Provides bounded UTF-16 transfers without a Node buffer or a WASI import. */
export function bridge<T>(bytes: Uint8Array<ArrayBuffer>) {
  const module = new WebAssembly.Module(bytes)
  const api = new WebAssembly.Instance(module).exports as unknown as T & {
    memory: WebAssembly.Memory
    length(text: Ref): number
    'copy-text'(text: Ref, offset: number, count: number): void
  }
  const page = new Uint8Array(api.memory.buffer)
  const view = new DataView(page.buffer)
  function text(value: Ref, length = api.length(value)): string {
    const chunk = new Array<number>(Math.min(8192, length))
    let result = ''
    for (let i = 0; i < length; i += chunk.length) {
      chunk.length = Math.min(chunk.length, length - i)
      api['copy-text'](value, i, chunk.length)
      for (let j = 0; j < chunk.length; j++) chunk[j] = view.getUint16(j * 2, true)
      result += String.fromCharCode(...chunk)
    }
    return result
  }
  return {api, page, view, text}
}

// The compiler prefixes a project file under std/ to tell it from a bundled module.
function unprefixed(file: string) {
  return file.startsWith('./std/') ? file.slice(2) : file
}

/** Recognizes names that can identify a project input, which excludes some valid file names. */
export function isProjectPath(file: string) {
  const path = unprefixed(file)
  return !/[\\:\u0000-\u001f]/.test(path) && path.split('/').every(p => p && p !== '.' && p !== '..')
}

/** Validates a workspace path before either host resolves it against a directory grant. */
export function projectPath(file: string): string {
  if (!isProjectPath(file)) throw new Error('Expected a relative dX project path')
  return unprefixed(file)
}

/** Rejects oversized streams before buffering the entire response or archive. */
export async function bounded(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new Error('dX compiler download or archive exceeded the size limit')
      parts.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const result = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}

interface TextApi {
  units(length: number): Ref
  'copy-units'(input: Ref, at: number, size: number): void
  pack(input: Ref): Ref
  diagnostic(reply: Ref): Ref
  answer(reply: Ref): Ref
}

/** Shares the compiler's UTF-16 and result conventions with the protocol adapter. */
export function exchange<T>(bytes: Uint8Array<ArrayBuffer>) {
  const {api, page, view, text} = bridge<T & TextApi>(bytes)
  function pack(value: string) {
    const buffer = api.units(value.length)
    const capacity = page.length / 2
    for (let i = 0; i < value.length; i += capacity) {
      const count = Math.min(value.length - i, capacity)
      for (let j = 0; j < count; j++) view.setUint16(j * 2, value.charCodeAt(i + j), true)
      api['copy-units'](buffer, i, count)
    }
    return api.pack(buffer)
  }

  function answer(reply: Ref) {
    const message = text(api.diagnostic(reply))
    if (message) throw new Error(message)
    return text(api.answer(reply))
  }

  return {api, pack, text, answer}
}
