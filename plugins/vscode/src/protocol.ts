import type {Range} from 'vscode-languageserver'

/** Carries one immutable editor buffer and its workspace revision. */
export interface BufferInput {
  uri: string
  bundled?: boolean
  entry: string
  stamp: number
  source: string
}

/** Bounds requests in UTF-16 code units before the language server reads project files. */
export const expressionLimit = 8192

/** Carries a checked expression with the same display metadata as the command preview. */
export interface ExpressionProgram {
  type: string
  wasm: string
  shape: unknown
  limit: number
  reader?: string
  textLimit?: number
}

/** Distinguishes a displayable reply from a value that only the client may execute. */
export type ExpressionReply = ExpressionProgram | {type: string} | {help: string}

/** Uses half-open UTF-16 ranges, including the name inside a declaration. */
export interface SymbolInfo {
  name: string
  kind: string
  signature: string
  docs: string
  start: number
  end: number
  at: number
  to: number
}

/** Identifies a zero-based UTF-16 position in a loaded source. */
export interface Target {
  path: string
  line: number
  character: number
  offset: number
}

/** Describes the compiler result at one token. */
export interface Details {
  definition?: string
  type?: string
  target?: Target
  symbol?: SymbolInfo
}

/** Locates one entry reference by its half-open UTF-16 span. */
export interface Hit {
  start: number
  end: number
}

/** Identifies a named test by its compiler export and half-open expression offsets. */
export interface TestCase {
  name: string
  start: number
  end: number
}

/** Locates selected tests in a workspace snapshot, including files with no open editor. */
export interface AffectedTests {
  selection: number
  suites: {uri: string, tests: (TestCase & {range: Range})[]}[]
}

/** Links a compiler error to the input that caused it. */
export interface Problem {
  message: string
  target?: {path: string, range: Range}
}

/** Counts checked entries, distinct diagnostics and skipped entries in a completed scan. */
export interface WorkspaceSummary {
  checked: number
  errors: number
  warnings?: number
  skipped: number
}

/** Supplies a verified release archive to the isolated compiler. */
export interface ReleaseInput {
  archive: Uint8Array<ArrayBuffer>
  version: string
}

/** Supplies the extension's offline modules and standard library. */
export interface Assets {
  protocol: Uint8Array<ArrayBuffer>
  editor: Uint8Array<ArrayBuffer>
  kit: Uint8Array<ArrayBuffer>
  standard: Uint8Array<ArrayBuffer>
}

/** Supplies the sources that a standalone editor can open directly from disk. */
export type Installed = Pick<Assets, 'editor' | 'protocol'> & {standard: Map<string, Uint8Array<ArrayBuffer>>}

/** Distinguishes a missing file from an empty source. */
export type Source = {content: string} | {error: string}

/** Carries one resolved invocation and its declaration offset. */
export interface Edge {
  start: number
  end: number
  path: string
  at: number
}

/** Describes a discovered library using the compiler's registry report fields. */
export interface PackageInfo {
  name: string
  directory: string
  source: string
  expose: string[]
  targets: string[]
  subjects?: string[]
}

/** Associates a package with its manifest in one of the granted workspace folders. */
export type WorkspacePackage = PackageInfo & {uri: string}

/** Connects the protocol server to a trusted workspace or an editor's virtual filesystem. */
export interface Files {
  /**
   * Lists sources or just manifests recursively, or returns names in one caller directory.
   * A name ending in a slash is a nested directory that could not be read.
   */
  list(root: string, directory?: string, manifests?: boolean): Promise<string[]>
  read(root: string, path: string): Promise<Source>
}
