import {
  DiagnosticSeverity, type CancellationToken, type Connection, type Diagnostic, type WorkDoneProgressReporter
} from 'vscode-languageserver'
import type {Buffer, Finding, Report} from './document'
import type {Project} from './project'
import type {Problem, WorkspaceSummary} from './protocol'

const start = {line: 0, character: 0}
const first = {start, end: start}

function diagnostic(error: Problem): Diagnostic {
  return {source: 'dX', severity: DiagnosticSeverity.Error, message: error.message, range: error.target?.range ?? first}
}

/** Shows a live error on the open caller and links to the failing import. */
export function problem(project: Project, file: Buffer, error: Problem): Diagnostic {
  if (error.target) {
    const uri = project.target(file, error.target.path)
    if (uri !== file.uri) {
      return {
        ...diagnostic({message: error.target.path + ': ' + error.message}),
        relatedInformation: [{location: {uri, range: error.target.range}, message: error.message}]
      }
    }
  }
  return diagnostic(error)
}

/** Keeps problems on an open caller and points back to an invalid annotation in its import. */
export function live(project: Project, file: Buffer, {error, warnings, annotation}: Report): Diagnostic[] {
  if (error) return [problem(project, file, error)]
  if (!annotation) return warnings
  const {path, diagnostic} = annotation
  const uri = project.target(file, path)
  if (uri === file.uri) return [...warnings, diagnostic]
  const {message, range} = diagnostic
  const relatedInformation = project.relatedInformation ? [{location: {uri, range}, message}] : undefined
  return [...warnings, {...diagnostic, message: path + ': ' + message, range: first, relatedInformation}]
}

/** Publishes a completed workspace check and withdraws reports when their inputs change. */
export class WorkspaceChecks {
  private shown: Finding[] = []
  private readonly live = new Map<string, number>()

  constructor(private readonly connection: Connection) {}

  /** Protects a completed check from an older timer on the same revision. */
  covers(uri: string, revision: number) {
    return this.live.get(uri) === revision
  }

  /** Returns open files to live diagnostics and removes errors whose inputs changed. */
  invalidate(project: Project) {
    for (const [uri, revision] of this.live) {
      if (!project.open.has(uri) || project.version(uri) !== revision) this.live.delete(uri)
    }
    // A caller can stop reporting a problem on an import without changing the open import itself.
    const visible = this.shown.filter(item => !project.open.has(item.uri) || this.live.has(item.uri))
    const removed = new Set<string>()
    this.shown = visible.filter(item => {
      if (this.live.has(item.entry) || project.hasCheck(item.entry)) return true
      removed.add(item.entry)
      return false
    })
    for (const report of project.engine.documents.reports(visible, [...removed])) {
      void this.connection.sendDiagnostics({...report, version: project.open.get(report.uri)?.version})
    }
  }

  /** Checks each source once and groups shared errors at the file where they originate. */
  async run(project: Project, token: CancellationToken, progress: WorkDoneProgressReporter): Promise<WorkspaceSummary> {
    const check = project.checkpoint(token)
    const pendingFindings: Finding[] = []
    const relative = new Set<string>()
    const modules = new Set<string>()
    const live = new Set<string>()
    let checked = 0
    let skipped = 0
    let visited = 0
    for await (const {uri, file, error, warnings, annotation, context, skipped: why} of project.checks(check)) {
      visited++
      if (visited === 1 || visited % 12 === 0) progress.report(visited === 1 ? '1 file' : visited + ' files')
      if (!file) {
        pendingFindings.push({entry: uri, uri, diagnostic: diagnostic({message: why})})
        skipped++
        continue
      }
      if (project.open.has(uri)) live.add(uri)
      if (!context.metadata) checked++
      for (const path of context.modules) modules.add(project.target(file, path))
      for (const item of warnings) pendingFindings.push({entry: uri, uri, diagnostic: item})
      if (annotation) pendingFindings.push({entry: uri, uri: project.target(file, annotation.path), diagnostic: annotation.diagnostic})
      if (!error) continue
      if (context.relative) relative.add(uri)
      const target = error.target ? project.target(file, error.target.path) : uri
      pendingFindings.push({entry: uri, uri: target, diagnostic: diagnostic(error)})
    }
    // Stage the whole scan so a cancellation or concurrent edit cannot publish partial results.
    check()
    // A loose module can resolve from a caller discovered later in this scan.
    const findings = pendingFindings.filter(item => !relative.has(item.entry) || !modules.has(item.entry))
    const reports = project.engine.documents.reports(findings)
    const clear = new Set(this.shown.map(item => item.uri))
    // Replace any live link to a dependency that this check now reports at its source.
    for (const uri of live) clear.add(uri)
    this.shown = findings
    const pending: Promise<void>[] = []
    const publish = (uri: string, diagnostics: Diagnostic[]) => {
      const buffer = project.open.get(uri)
      if (buffer) this.live.set(uri, project.version(uri))
      pending.push(this.connection.sendDiagnostics({uri, version: buffer?.version, diagnostics}))
    }
    let errors = 0
    let warnings = 0
    for (const {uri, diagnostics} of reports) {
      clear.delete(uri)
      for (const item of diagnostics) {
        if (item.severity === DiagnosticSeverity.Warning) warnings++
        else errors++
      }
      publish(uri, diagnostics)
    }
    for (const uri of clear) publish(uri, [])
    await Promise.all(pending)
    return project.unusedLocals || project.flow ? {checked, errors, warnings, skipped} : {checked, errors, skipped}
  }
}
