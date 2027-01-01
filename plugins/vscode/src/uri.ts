import {URI} from 'vscode-uri'

type Name = (uri: string) => string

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

  private readonly accept = (uri: string) => {
    let canonical: string
    try { canonical = URI.parse(uri).toString() } catch { return uri }
    const [key, spelling] = [canonical, uri].map(name => name.replace(/\/$/, ''))
    if (key === spelling) this.known.delete(key)
    else this.known.set(key, spelling)
    return canonical
  }

  // An unopened file uses the client's spelling of its nearest known folder.
  private readonly restore = (uri: string) => {
    for (let end = uri.length; end > 0; end = uri.lastIndexOf('/', end - 1)) {
      const spelling = this.known.get(uri.slice(0, end))
      if (spelling !== undefined) return spelling + uri.slice(end)
    }
    return uri
  }

  /** Converts an incoming message to the server's spelling and remembers the client's choice. */
  incoming<T>(message: T): T {
    return rewrite(message, this.accept) as T
  }

  /** Converts an outgoing message to the spelling that the client used. */
  outgoing<T>(message: T): T {
    return rewrite(message, this.restore) as T
  }
}
