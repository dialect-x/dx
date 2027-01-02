import type {TextEdit} from 'vscode-languageserver'
import {exchange, projectPath, type Ref} from './bridge'
import {unpack} from './kit'
import {protocol, type Buffer, type Report} from './document'
import type {Assets, BufferInput, Details, ExpressionReply, Hit, Installed, PackageInfo, Problem, Source, SymbolInfo, Target, TestCase} from './protocol'

type ImportChoice = {target: string, alias: string, member: string, at: number, text: string}
type ParameterHint = {start: number, label: string, insert: string}

/** Collects direct dependency nicknames for a resolved workspace manifest. */
export type PackageQuery = {target: string, visit(path: string, text: string, hits: Hit[]): void}

interface Editor {
  session(): Ref
  standard(session: Ref, path: Ref, source: Ref): void
  begin(session: Ref, path: Ref, source: Ref, bundled: boolean): Ref
  supply(revision: Ref, path: Ref, found: boolean, content: Ref): void
  prepare(revision: Ref): Ref
  expression(revision: Ref, request: Ref): Ref
  pending(revision: Ref, index: number): Ref
  'may-reference'(content: Ref, name: Ref, qualified: boolean): number
  occurrences(input: Ref, name: Ref, definition: Ref): Ref
  calls(input: Ref): Ref
  problem(revision: Ref, input: Ref): Ref
  'lint-report'(revision: Ref, input: Ref, calls: boolean): Ref
  'package-sites'(file: Ref, content: Ref): Ref
  'package-search'(directories: Ref): Ref
  'package-file'(scan: Ref, offset: number): Ref
  'package-supply'(scan: Ref, content: Ref): Ref
  'package-references'(scan: Ref, content: Ref, target: Ref): Ref
  packages(scan: Ref): Ref
  'check-begin'(): Ref
  'check-problem'(scan: Ref, revision: Ref, input: Ref): Ref
  'check-lint'(scan: Ref, revision: Ref, input: Ref, calls: boolean): Ref
  context(revision: Ref): Ref
  symbols(content: Ref, published: boolean): Ref
  parameter(content: Ref, at: number): Ref
  'test-source'(content: Ref): Ref
  'test-source-at'(content: Ref, at: number): Ref
  'test-list'(content: Ref): Ref
  'has-test'(source: Ref): number
  'affected-tests'(revision: Ref, file: Ref): Ref
  members(revision: Ref, alias: Ref): Ref
  'import-choices'(revision: Ref, at: number): Ref
  'call-at'(source: Ref, offset: number): Ref | null
  'call-suffix'(site: Ref): Ref
  'signature-help'(input: Ref, site: Ref): Ref
  'argument-labels'(input: Ref, site: Ref): Ref
  'argument-hints'(input: Ref, start: number, end: number, literals: boolean): Ref
  'label-arguments'(input: Ref, start: number, end: number): Ref
  details(input: Ref, offset: number): Ref
  references(input: Ref, offset: number): Ref
  local(input: Ref, offset: number): number
  rename(input: Ref, offset: number, name: Ref): Ref
  'rename-name'(input: Ref, offset: number): Ref
  'rename-begin'(input: Ref, offset: number, name: Ref): Ref
  'rename-visit'(plan: Ref, revision: Ref, input: Ref): Ref
  'rename-finish'(plan: Ref): Ref
  format(entry: Ref, source: Ref): Ref
  repair(source: Ref): Ref
  offset(source: Ref, line: number, column: number): number
}

type Read = (file: string) => Promise<Source>
type List = (directory: string) => Promise<string[]>

interface Preview {
  definition: string
  original: string
  replacement: string
  implicitWasmExport: boolean
  parameterOf?: string
  files: {path: string, spans: [number, number][]}[]
}

/** Identifies an individual entry that the editor cannot prepare within its resource limits. */
export class InputLimitError extends Error {}

/** Hosts the dX compiler and LSP document adapter in the same isolated worker. */
export function language(assets: Assets | Installed) {
  const {api, pack: transfer, text, answer} = exchange<Editor>(assets.editor)
  // An open buffer can hold half of a surrogate pair, which the compiler rejects with a trap.
  // Send U+FFFD in its place, as saving the file would, because it keeps every UTF-16 offset.
  const pack = (value: string) => transfer(value.toWellFormed())
  // That substitution alone must not look like a change to the buffer.
  const revised = (before: string, after: string) => after === before.toWellFormed() ? before : after
  const decoder = new TextDecoder('utf-8', {fatal: true})
  const standard = new Map<string, string>()
  const sources = 'kit' in assets ? unpack(assets.kit, assets.standard, false) : assets.standard
  for (const [name, bytes] of sources) {
    standard.set(name, decoder.decode(bytes))
  }

  const documents = protocol(assets.protocol, standard)
  const session = api.session()
  for (const [name, source] of standard) api.standard(session, pack(name), pack(source))

  function declarations(content: Ref, published: boolean): SymbolInfo[] {
    return JSON.parse(text(api.symbols(content, published)))
  }
  function symbols(source: string, published = false): SymbolInfo[] {
    return declarations(pack(source), published)
  }

  // A position restricts the test view to a cursor inside a marked example.
  function testSource(source: string, at?: number) {
    if (!source.includes('@example')) return
    const input = pack(source)
    const expanded = text(at === undefined ? api['test-source'](input) : api['test-source-at'](input, at))
    return revised(source, expanded) === source ? undefined : expanded
  }

  function tests(listing: string): TestCase[] {
    const rows: [string, number, number][] = JSON.parse(listing)
    return rows.map(([name, start, end]) => ({name, start, end}))
  }

  async function resolve(input: BufferInput, read: Read, query: (revision: Ref) => Ref, list?: List) {
    const revision = api.begin(session, pack(input.entry), pack(input.source), !!input.bundled)
    const files = new Map([[input.entry, input.source]])
    let remaining = 8 * 1024 * 1024 - input.source.length
    let inputs = 0
    // Continue an example import request on the same revision and within its original limits.
    async function resume(request: (revision: Ref) => Ref) {
      for (;;) {
        const prepared = request(revision)
        const paths = new Set<string>()
        for (let i = 0; ; i++) {
          const path = text(api.pending(revision, i))
          if (!path) break
          paths.add(path)
          if (paths.size + inputs > 512) throw new InputLimitError('The dX project exceeds the 512 input limit')
        }
        if (!paths.size) return prepared
        inputs += paths.size
        const pending = [...paths]
        for (let i = 0; i < pending.length; i += 8) {
          const batch = pending.slice(i, i + 8)
          const replies = await Promise.all(batch.map(async (path): Promise<Source> => {
            if (!path.endsWith('/')) return read(projectPath(path))
            if (!list) return {error: 'caller discovery unavailable'}
            const parent = path === './' ? '' : projectPath(path.slice(0, -1))
            return {content: (await list(parent)).join('\n')}
          }))
          for (const [j, path] of batch.entries()) {
            const reply = replies[j]
            if ('content' in reply) {
              remaining -= reply.content.length
              if (remaining < 0) throw new InputLimitError('The dX project exceeds the source size limit')
              if (!path.endsWith('/')) files.set(projectPath(path), reply.content)
              api.supply(revision, pack(path), true, pack(reply.content))
            } else {
              api.supply(revision, pack(path), false, pack(reply.error))
            }
          }
        }
      }
    }

    return {files, revision, prepared: await resume(query), resume}
  }

  async function prepare(input: BufferInput, read: Read, list?: List) {
    const {files, revision, prepared, resume} = await resolve(input, read, ref => api.prepare(ref), list)

    function locate(location: string | null) {
      const match = location?.match(/^(.+):(\d+):(\d+)$/)
      if (!match) return
      const [, path, row, column] = match
      const content = path.startsWith('std/') && !(input.bundled && input.entry === path) ?
        standard.get(path) : files.get(projectPath(path))
      if (content === undefined) return
      const offset = api.offset(pack(content), Number(row), Number(column))
      if (offset < 0) return
      const target: Target = {
        path, offset, line: Number(row) - 1,
        character: offset - Math.max(content.lastIndexOf('\n', offset - 1), content.lastIndexOf('\r', offset - 1)) - 1
      }
      return {target, content}
    }

    function problem(scan?: Ref): Problem | undefined {
      const report = text(scan ? api['check-problem'](scan, revision, prepared) : api.problem(revision, prepared))
      return report ? JSON.parse(report) : undefined
    }

    // A prepared revision owns the checked bindings for Quick Fixes.
    // Store only diagnostics in the workspace index.
    let review: ReturnType<typeof documents.lint> | undefined
    let discards: TextEdit[] | undefined
    function lint(file: Buffer, scan: Ref | undefined, unused: boolean, flow: boolean, resolve?: (path: string) => string): Report {
      if (review) return review.findings
      const reply = scan ? api['check-lint'](scan, revision, prepared, flow) : api['lint-report'](revision, prepared, flow)
      const error = text(api.diagnostic(reply))
      if (error) return {error: JSON.parse(error), warnings: []}
      review = documents.lint(file, input.entry, files, text(api.answer(reply)), unused, flow, resolve)
      return review.findings
    }

    function discardEdits() {
      return discards ??= review?.discards() ?? []
    }

    function details(at: number): Details {
      const [info] = JSON.parse(answer(api.details(prepared, at)))
      const found = locate(info.definition)
      if (!found) return {type: info.type}
      const {target, content} = found
      const source = pack(content)
      let symbol = declarations(source, projectPath(target.path) !== input.entry)
        .find(s => s.at <= target.offset && target.offset < s.to)
      if (!symbol) {
        const parameter = text(api.parameter(source, target.offset))
        if (parameter) symbol = JSON.parse(parameter)
      }
      return {type: info.type, definition: info.definition, target, symbol}
    }
    return {
      input, files, problem, details, lint, discardEdits,
      expression(request: string): ExpressionReply {
        const issue = problem()
        if (issue) throw new Error(issue.message)
        return JSON.parse(answer(api.expression(revision, pack(request))))
      },
      argumentHints: (start: number, end: number, literals: boolean): ParameterHint[] =>
        JSON.parse(text(api['argument-hints'](prepared, start, end, literals))),
      labelArguments: (start: number, end: number): ParameterHint[] =>
        JSON.parse(text(api['label-arguments'](prepared, start, end))),
      argumentLabels: (site: Ref) => documents.argumentLabels(text(api['argument-labels'](prepared, site))),
      signature: (site: Ref, offsets: boolean) => documents.signature(text(api['signature-help'](prepared, site)), offsets),
      context: (): {metadata: boolean, relative: boolean, modules: string[]} => JSON.parse(text(api.context(revision))),
      references: (at: number): Hit[] => JSON.parse(answer(api.references(prepared, at))),
      occurrences: (name: string, definition: string): Hit[] =>
        JSON.parse(answer(api.occurrences(prepared, pack(name), pack(definition)))),
      calls: () => documents.calls(files, answer(api.calls(prepared))),
      local: (at: number) => Boolean(api.local(prepared, at)),
      rename: (at: number, name: string): {spans: [number, number][], replacement: string} =>
        JSON.parse(answer(api.rename(prepared, at, pack(name)))),
      projectName: (at: number) => text(api['rename-name'](prepared, at)),
      beginRename: (at: number, name: string) => api['rename-begin'](prepared, at, pack(name)),
      async visitRename(plan: Ref) {
        const failure = text(await resume(ref => api['rename-visit'](plan, ref, prepared)))
        if (failure) throw new Error(failure)
      },
      members: (alias: string): SymbolInfo[] => JSON.parse(text(api.members(revision, pack(alias)))),
      importChoices: (at: number): ImportChoice[] => JSON.parse(text(api['import-choices'](revision, at)))
    }
  }

  return {
    documents, prepare, standard, symbols, testSource,
    /** Avoids project reads until the reader has located a call. */
    callAt(source: string, at: number) {
      const content = pack(source)
      const site = api['call-at'](content, at)
      return site && {site, suffix: text(api['call-suffix'](site))}
    },
    /** Reads the name, nickname and path spans of a local library declaration. */
    packageSites(file: string, content: string): {name: Hit, uses: {target: string, nickname: Hit, path: Hit}[]} | null {
      return JSON.parse(text(api['package-sites'](pack(file), pack(content))))
    },
    /** Drives the same incremental manifest reader as a pinned Git search. */
    async packages(dirs: string[], batchSize: number, read: (path: string) => Promise<string>,
      query?: PackageQuery): Promise<PackageInfo[]> {
      const target = query && pack(query.target)
      const scan = api['package-search'](pack(dirs.join('\0')))
      for (;;) {
        const paths: string[] = []
        while (paths.length < batchSize) {
          const path = text(api['package-file'](scan, paths.length))
          if (!path) break
          paths.push(path)
        }
        if (!paths.length) return query ? [] : JSON.parse(answer(api.packages(scan))).packages
        const contents = await Promise.all(paths.map(read))
        for (const [i, content] of contents.entries()) {
          if (query && target) {
            const hits = answer(api['package-references'](scan, pack(content), target))
            if (hits) query.visit(paths[i], content, JSON.parse(hits))
          } else {
            answer(api['package-supply'](scan, pack(content)))
          }
        }
      }
    },
    /** Starts a fresh compiler cache for a single folder check. */
    beginCheck: () => api['check-begin'](),
    finishRename: (plan: Ref): Preview => JSON.parse(answer(api['rename-finish'](plan))),
    tests: (source: string) => tests(text(api['test-list'](pack(source)))),
    /** Resolves the input graph through the compiler without running the test bodies. */
    async affected(input: BufferInput, file: string, read: Read) {
      const source = testSource(input.source) ?? input.source
      if (!input.entry.endsWith('.test.dx') && !api['has-test'](pack(source))) {
        return {files: new Map<string, string>(), tests: []}
      }
      const target = pack(file)
      const {files, prepared} = await resolve({...input, source}, read, ref => api['affected-tests'](ref, target))
      return {files, tests: tests(answer(prepared))}
    },
    mentions: (source: string, name: string, qualified: boolean) =>
      Boolean(api['may-reference'](pack(source), pack(name), qualified)),
    format: (entry: string, content: string) => revised(content, answer(api.format(pack(entry), pack(content)))),
    repair: (source: string) => revised(source, text(api.repair(pack(source))))
  }
}

/** Names one running editor and its incremental document store. */
export type Language = ReturnType<typeof language>

/** Represents the compiler state for one checked revision. */
export type Prepared = Awaited<ReturnType<Language['prepare']>>
