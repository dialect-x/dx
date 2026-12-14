// Both paths use the same immutable command and independent fixture directories.
export async function checkPhases({traits, runtime, scripts, launcher, compare}, parallel) {
  async function commands() {
    await traits()
    if (!parallel) await runtime()
    await scripts()
    await launcher()
    await compare()
  }
  if (!parallel) return commands()
  // Even a failing check must leave the compiler available until its sibling exits.
  const results = await Promise.allSettled([commands(), runtime()])
  const errors = results.filter(r => r.status === 'rejected').map(r => r.reason)
  if (errors.length) throw new AggregateError(errors, 'Self-host checks failed')
}
