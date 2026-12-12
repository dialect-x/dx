// Exercise the suite driver against small stand-ins, including a silent
// failure and a second job that completes before the first one.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const cwd = mkdtempSync(join(tmpdir(), 'dx suite driver-'))
try {
  const dir = join(cwd, 'tests/commands')
  mkdirSync(dir, {recursive: true})
  copyFileSync(new URL('commands.mjs', import.meta.url), join(cwd, 'tests/commands.mjs'))
  writeFileSync(join(dir, 'paths.sh'), 'sleep 0.1\necho first\necho diagnostic >&2\n')
  writeFileSync(join(dir, 'lines.sh'), 'exit 7\n')
  writeFileSync(join(dir, 'display.sh'), 'echo last\n')
  // Model a clean build's recursive tool call. Bound its wait so a
  // regression in the build lock reports a failure instead of hanging.
  writeFileSync(join(cwd, 'moon'), `#!/bin/sh
case "$1" in
  build) exec node -e "const r = require('node:child_process').spawnSync('moon', ['tool', 'embed'], {timeout: 3000}); process.exit(r.status ?? 1)" ;;
  tool) test "$2" = embed ;;
  *) exit 1 ;;
esac
`, {mode: 0o700})
  writeFileSync(join(dir, 'formats.sh'), 'moon build\n')
  const env = {...process.env, PATH: cwd + ':' + process.env.PATH}
  function run(...args) {
    return spawnSync(process.execPath, ['tests/commands.mjs', ...args], {cwd, env, encoding: 'utf8'})
  }
  assert.equal(run('--jobs', '0').status, 2)
  assert.equal(run('unknown').status, 2)
  assert.equal(run('--list').stdout.includes('process-host'), false)
  assert.equal(run('--native', '--list').stdout.includes('process-host'), true)
  for (const jobs of ['1', '2']) {
    if (jobs === '2' && spawnSync('bash', ['-c', 'command -v flock']).status !== 0) continue
    const result = run('--jobs', jobs, 'paths', 'lines', 'display', 'paths', 'formats')
    assert.equal(result.status, 1)
    assert.equal(result.stdout, 'first\nlast\n')
    assert.equal(result.stderr, 'diagnostic\nlines failed (7)\n')
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
