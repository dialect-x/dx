import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'dx-calendar-'))
function run(name, args, input, status = 0, error = '') {
  const result = spawnSync('wasmtime', [join(work, name + '.wasm'), ...args], {input, encoding: 'utf8', timeout: 15000})
  assert.equal(result.status, status, result.stderr)
  assert.equal(result.stderr, error)
  return result.stdout
}

// A synthetic zone with recurring Central European changes and no explicit transitions.
function recurringZone() {
  const header = Buffer.alloc(44)
  header.write('TZif2')
  header.writeUInt32BE(1, 36)
  header.writeUInt32BE(4, 40)
  const type = Buffer.alloc(6)
  type.writeInt32BE(3600)
  const block = Buffer.concat([header, type, Buffer.from('CET\0')])
  return Buffer.concat([block, block, Buffer.from('\nCET-1CEST,M3.5.0,M10.5.0/3\n')])
}

try {
  for (const name of ['log-filter', 'zone']) {
    execFileSync('./dx', ['build', 'app/' + name + '.dx', '-o', join(work, name + '.wasm')])
  }
  const times = [
    '0000-02-29T00:00:00Z', '1900-03-01T00:00:00+00:01', '1969-12-31T23:59:59.999999999Z',
    '1970-01-01T05:45:00+05:45', '2000-02-29T23:59:59.1-07:00', '9999-12-31T23:59:59Z'
  ]
  const input = times.map(t => t + '\t event 🍋').join('\r\n')
  const expected = times.map(t => Temporal.Instant.from(t).toString() + '\t event 🍋\n').join('')
  assert.equal(run('log-filter', ['--utc'], input), expected)
  const first = '2026-10-25T02:30:00+02:00 first\n'
  const second = '2026-10-25T02:30:00+01:00 second\n'
  const args = ['--since', '2026-10-25T00:30:00Z', '--before', '2026-10-25T01:30:00Z']
  assert.equal(run('log-filter', args, second + first), first)
  assert.equal(run('log-filter', ['--since', times[4], '--before', times[0]], '', 2,
    '--since must precede --before\n'), '')
  assert.equal(run('log-filter', ['--since', '2000-02-30T00:00:00Z', '--before', 'bad'], first, 2,
    '--since: expected a Gregorian date in YYYY-MM-DD form\n'), '')
  assert.equal(run('log-filter', ['--before', '2000-02-29T00:00:00'], first, 2,
    '--before: expected Z or a signed HH:MM offset\n'), '')
  assert.equal(run('log-filter', [], first + '2000-02-2🚀T00:00:00Z', 1,
    'line 2: expected a Gregorian date in YYYY-MM-DD form\n'), first)

  const instants = ['2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z', '2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z']
  assert.equal(run('zone', instants, recurringZone()), [
    '2026-03-29T01:59:59+01:00', '2026-03-29T03:00:00+02:00',
    '2026-10-25T02:30:00+02:00', '2026-10-25T02:30:00+01:00', ''
  ].join('\n'))
  const gap = '2026-03-29T02:30:00.000000001'
  const fold = '2026-10-25T02:30:00.5'
  const ordinary = '2026-03-28T12:00:00'
  for (const disambiguation of ['earlier', 'later']) {
    const local = [ordinary, gap, fold]
    const utc = local.map(value => Temporal.PlainDateTime.from(value)
      .toZonedDateTime('Europe/Zurich', {disambiguation}).toInstant().toString())
    assert.equal(run('zone', ['--resolve', disambiguation, ...local], recurringZone()), utc.join('\n') + '\n')
  }
  for (const [value, kind] of [[gap, 'skipped'], [fold, 'repeated']]) {
    assert.equal(run('zone', ['--resolve', 'reject', ordinary, value], recurringZone(), 1,
      value + ': ' + kind + ' local time\n'), '')
  }
  assert.equal(run('zone', instants, 'TZif', 1, 'invalid or unsupported TZif file\n'), '')
  assert.equal(run('zone', instants, Buffer.alloc(1048577), 1, 'zone file exceeds 1 MiB\n'), '')
} finally {
  rmSync(work, {recursive: true, force: true})
}
