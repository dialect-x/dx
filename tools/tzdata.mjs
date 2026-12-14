import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const {values: {check, update, output, archive}} = parseArgs({options: {
  check: {type: 'boolean'}, update: {type: 'boolean'}, output: {type: 'string'}, archive: {type: 'string'}
}})
if ((check && (update || output || archive)) || (update && archive)) {
  throw new Error('Use --check alone or choose one of --archive FILE and --update')
}

const pin = fileURLToPath(new URL('./tzdata.json', import.meta.url))
const current = JSON.parse(readFileSync(pin, 'utf8'))
const base = 'https://data.iana.org/time-zones/'
function download(path) {
  return execFileSync('curl', ['--fail', '--silent', '--show-error', '--location', '--proto', '=https',
    '--max-time', '60', '--retry', '2', base + path], {maxBuffer: 8 << 20})
}

const version = check || update ? download('tzdb/version').toString().trim() : current.version
if (!/^\d{4}[a-z]+$/.test(version)) throw new Error('Invalid tzdata version')
if (check) {
  console.log('Pinned ' + current.version + ', available ' + version)
  process.exitCode = version === current.version ? 0 : 1
} else {
  const root = output ? resolve(output) : fileURLToPath(new URL('../lib/tzdata/', import.meta.url))
  const dest = join(root, version)
  const data = archive ? readFileSync(archive) : download('releases/tzdata' + version + '.tar.gz')
  const sha256 = createHash('sha256').update(data).digest('hex')
  if (version === current.version && sha256 !== current.sha256) throw new Error('tzdata checksum mismatch')
  const work = mkdtempSync(join(tmpdir(), 'dx-tzdata-'))
  const sources = ['africa', 'antarctica', 'asia', 'australasia', 'europe', 'northamerica', 'southamerica',
    'etcetera', 'factory', 'backward']
  try {
    // Read only named source files and never run an upstream build script.
    for (const name of ['version', ...sources]) {
      const bytes = execFileSync('tar', ['-xzOf', '-', name], {input: data, maxBuffer: 8 << 20})
      writeFileSync(join(work, name), bytes, {flag: 'wx'})
    }
    if (readFileSync(join(work, 'version'), 'utf8').trim() !== version) throw new Error('tzdata version mismatch')
    mkdirSync(root, {recursive: true})
    const stage = mkdtempSync(join(root, '.stage-'))
    try {
      execFileSync('zic', ['-b', 'slim', '-d', stage, ...sources], {cwd: work})
      const marker = '.sha256'
      writeFileSync(join(stage, marker), sha256 + '\n', {flag: 'wx'})
      if (existsSync(dest)) {
        if (readFileSync(join(dest, marker), 'utf8').trim() !== sha256) throw new Error('Existing dataset differs')
      } else {
        renameSync(stage, dest)
      }
    } finally {
      rmSync(stage, {recursive: true, force: true})
    }
    if (update && version !== current.version) {
      writeFileSync(pin, JSON.stringify({version, sha256}, null, 2) + '\n')
    }
    console.log(dest)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}
