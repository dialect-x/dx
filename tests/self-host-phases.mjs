// All phases use the same immutable command and independent fixture directories.
export async function checkPhases({traits, runtime, scripts, launcher, compare, suites}, jobs) {
  async function commands() {
    await traits()
    if (jobs === 1) await runtime()
    await scripts()
    await launcher()
    await compare()
  }
  // Wait for every started group before the shared compiler can be removed.
  if (jobs === 1) {
    await commands()
    return suites()
  }
  const tasks = [commands(), runtime()]
  if (jobs >= 3) tasks.push(suites())
  const results = await Promise.allSettled(tasks)
  const errors = results.filter(r => r.status === 'rejected').map(r => r.reason)
  if (errors.length) throw new AggregateError(errors, 'Self-host checks failed')
  if (jobs === 2) await suites()
}
