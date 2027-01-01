import {URI} from 'vscode-uri'

type Name = (uri: string) => string

function canonical(uri: string) {
  try { return URI.parse(uri).toString() } catch { return uri }
}

// Copy a message because outgoing diagnostics can also belong to a retained workspace report.
function rewrite(value: unknown, name: Name): unknown {
  if (Array.isArray(value)) return value.map(item => rewrite(item, name))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (typeof item === 'string') return [key, key === 'uri' || key === 'rootUri' ? name(item) : item]
    // A workspace edit without document versions uses URIs as its property names.
    if (key === 'changes' && item && typeof item === 'object' && !Array.isArray(item)) {
      return [key, Object.fromEntries(Object.entries(item).map(([uri, edits]) => [name(uri), edits]))]
    }
    return [key, rewrite(item, name)]
  }))
}

/**
 * Translates between the client's URIs and the spelling produced by the server.
 * Clients may leave characters such as `@` and parentheses unescaped.
 */
export class Spellings {
  private readonly known = new Map<string, string>()

  private readonly remember = (uri: string) => {
    const normalized = canonical(uri)
    const [key, spelling] = [normalized, uri].map(name => name.replace(/\/$/, ''))
    this.known.delete(key)
    // An open document can use a different escaping convention from its root.
    if (this.restore(key) !== spelling) this.known.set(key, spelling)
    return normalized
  }

  // An unopened file uses the client's spelling of its nearest known folder.
  private readonly restore = (uri: string) => {
    for (let end = uri.length; end > 0; end = uri.lastIndexOf('/', end - 1)) {
      const spelling = this.known.get(uri.slice(0, end))
      if (spelling !== undefined) return spelling + uri.slice(end)
    }
    return uri
  }

  /** Remembers folder and document spellings without letting file watchers change them. */
  incoming<T extends object>(message: T): T {
    const method = 'method' in message && message.method
    const remember = method === 'initialize' || method === 'workspace/didChangeWorkspaceFolders' ||
      method === 'textDocument/didOpen'
    return rewrite(message, remember ? this.remember : canonical) as T
  }

  /** Converts an outgoing message to the spelling that the client used. */
  outgoing<T>(message: T): T {
    return this.known.size ? rewrite(message, this.restore) as T : message
  }
}
