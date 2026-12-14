import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {constants, crc32, deflateRawSync, deflateSync, gunzipSync, gzipSync, inflateRawSync, inflateSync} from 'node:zlib'

const work = mkdtempSync(join(tmpdir(), 'dx-compression-'))
const empty = Buffer.alloc(0)

function run(name, args, input, error = '') {
  const {status, stdout, stderr} = spawnSync('wasmtime', [join(work, name + '.wasm'), ...args], {input, timeout: 15000})
  assert.equal(status, error ? 1 : 0, String(stderr))
  assert.equal(String(stderr), error ? error + '\n' : '')
  return stdout
}

function check(name, args, input, expected, error = '') {
  const stdout = run(name, args, input, error)
  assert.ok(stdout.equals(expected), name + ' ' + args.join(' ') + ' output mismatch')
}

function reject(format, input, error, ...args) {
  check('inflate', [format, ...args], input, empty, error)
}

try {
  for (const name of ['checksum', 'inflate', 'deflate']) {
    execFileSync('./dx', ['build', 'examples/' + name + '.dx', '-o', join(work, name + '.wasm')])
  }

  const block = Buffer.concat(Array.from({length: 16}, (_, i) => createHash('sha256').update(String(i)).digest()))
  const corpus = Buffer.concat([Buffer.from(Array.from({length: 256}, (_, i) => i)), ...Array(133).fill(block)])
  for (const input of [empty, Buffer.from('123456789'), corpus]) {
    const adler = deflateSync(input).subarray(-4).readUInt32BE()
    for (const [name, value] of [['crc32', crc32(input)], ['adler32', adler]]) {
      check('checksum', [name], input, Buffer.from(value.toString(16).padStart(8, '0') + '\n'))
    }
    for (const [format, encode] of [['raw', deflateRawSync], ['gzip', gzipSync], ['zlib', deflateSync]]) {
      for (const options of [{level: 0}, {strategy: constants.Z_FIXED}, {}]) {
        const data = encode(input, options)
        check('inflate', [format, '--limit', String(input.length), '--input-limit', String(data.length)], data, input)
      }
      const data = encode(input)
      if (input.length) reject(format, data, 'output limit exceeded', '--limit', String(input.length - 1))
      reject(format, data, 'input limit exceeded', '--input-limit', String(data.length - 1))
      reject(format, data.subarray(0, -1), 'truncated input')
      reject(format, Buffer.concat([data, Buffer.of(0)]), 'trailing data')
    }
  }

  const noise = Buffer.concat(Array.from({length: 2049}, (_, i) => createHash('sha256').update(String(i)).digest()))
  const distant = Buffer.concat([noise.subarray(0, 32768), noise.subarray(0, 32768)])
  for (const [format, decode] of [['raw', inflateRawSync], ['gzip', gunzipSync], ['zlib', inflateSync]]) {
    for (const input of [empty, Buffer.from('123456789'), corpus, distant, noise.subarray(0, 65535), noise]) {
      const encoded = run('deflate', [format], input)
      assert.ok(decode(encoded).equals(input), format + ' round trip of ' + input.length + ' bytes')
      if (input === distant || input === corpus) assert.ok(encoded.length < input.length)
      check('deflate', [format, '--limit', String(encoded.length), '--input-limit', String(input.length)], input, encoded)
      check('deflate', [format, '--limit', String(encoded.length - 1)], input, empty, 'output limit exceeded')
    }
    check('deflate', [format, '--input-limit', '0'], block, empty, 'input limit exceeded')
  }

  const members = Array.from({length: 64}, (_, i) => i % 2 ? block : empty)
  const joined = Buffer.concat(members.map(input => gzipSync(input)))
  const output = Buffer.concat(members)
  check('inflate', ['gzip', '--limit', String(output.length)], joined, output)
  reject('gzip', joined, 'output limit exceeded', '--limit', String(output.length - 1))
  joined[joined.length - 8] ^= 1
  reject('gzip', joined, 'gzip checksum mismatch')

  const wrapped = deflateSync(corpus)
  wrapped[wrapped.length - 1] ^= 1
  reject('zlib', wrapped, 'zlib checksum mismatch')
  reject('zlib', deflateSync(corpus, {dictionary: block}), 'preset dictionary required')

  // Advertise a 256-byte window for a stream containing a 512-byte back-reference.
  const narrow = deflateSync(Buffer.concat([block, block]))
  narrow.set([0x08, 0x1d])
  reject('zlib', narrow, 'invalid deflate stream')
} finally {
  rmSync(work, {recursive: true, force: true})
}
