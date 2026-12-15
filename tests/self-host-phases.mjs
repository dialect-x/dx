// All phases use the same immutable command and independent fixture directories.
export async function checkPhases({traits, runtime, scripts, launcher, compare, suites, sessions}, jobs) {
  async function commands() {
    await traits()
    if (jobs === 1) await runtime()
    await scripts()
    await launcher()
  }
  async function suiteWorker(ready) {
    await suites()
    try {
      await ready
    } catch {
      // The comparison task already reports the prerequisite failure.
      return
    }
    await sessions()
  }
  // Wait for every started group before the shared compiler can be removed.
  if (jobs === 1) {
    await commands()
    await compare()
    await suites()
    return sessions()
  }
  const ready = commands()
  // Launch comparison first because session checks run synchronous child processes.
  const tasks = [ready.then(compare), runtime()]
  if (jobs >= 3) tasks.push(suiteWorker(ready))
  const results = await Promise.allSettled(tasks)
  const errors = results.filter(r => r.status === 'rejected').map(r => r.reason)
  if (errors.length) throw new AggregateError(errors, 'Self-host checks failed')
  if (jobs === 2) {
    await suites()
    await sessions()
  }
}
