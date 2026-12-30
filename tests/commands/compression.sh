#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname -- "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
./dx build support/app/checksum.dx -o "$work/checksum.wasm"
./dx build support/app/inflate.dx -o "$work/inflate.wasm"
./dx build support/app/deflate.dx -o "$work/deflate.wasm"
cd "$work"

# Use the system zlib as an independent encoder, decoder and checksum reference.
python3 -I - <<'PY'
import gzip
import hashlib
import subprocess
import zlib


def run(name, args, data, error=''):
    result = subprocess.run(['wasmtime', name + '.wasm', *args], input=data,
                            capture_output=True, timeout=15)
    assert result.returncode == int(bool(error)), (name, args, result.returncode, result.stderr)
    assert result.stderr == ((error + '\n').encode() if error else b''), (name, args, result.stderr)
    return result.stdout


def check(name, args, data, expected, error=''):
    assert run(name, args, data, error) == expected, (name, args, len(data), 'output mismatch')


def reject(fmt, data, error, *args):
    check('inflate', [fmt, *args], data, b'', error)


def encode(data, bits, **options):
    encoder = zlib.compressobj(wbits=bits, **options)
    return encoder.compress(data) + encoder.flush()


noise = b''.join(hashlib.sha256(str(i).encode()).digest() for i in range(2049))
block = noise[:512]
corpus = bytes(range(256)) + block * 133
distant = noise[:32768] * 2
samples = (b'', b'123456789', corpus)
formats = [('raw', -15), ('gzip', 31), ('zlib', 15)]
for data in samples:
    for name, checksum in [('crc32', zlib.crc32), ('adler32', zlib.adler32)]:
        check('checksum', [name], data, f'{checksum(data):08x}\n'.encode())
    for fmt, bits in formats:
        for options in [{'level': 0}, {'strategy': zlib.Z_FIXED}, {}]:
            stream = encode(data, bits, **options)
            check('inflate', [fmt, '--limit', str(len(data)), '--input-limit', str(len(stream))],
                  stream, data)
        if data:
            reject(fmt, stream, 'output limit exceeded', '--limit', str(len(data) - 1))
        reject(fmt, stream, 'input limit exceeded', '--input-limit', str(len(stream) - 1))
        reject(fmt, stream[:-1], 'truncated input')
        reject(fmt, stream + b'\0', 'trailing data')

for fmt, bits in formats:
    for data in (*samples, distant, noise[:65535], noise):
        stream = run('deflate', [fmt], data)
        decoded = gzip.decompress(stream) if fmt == 'gzip' else zlib.decompress(stream, bits)
        assert decoded == data, (fmt, len(data), 'round trip')
        if data in (distant, corpus):
            assert len(stream) < len(data), (fmt, len(data), len(stream))
        check('deflate', [fmt, '--limit', str(len(stream)), '--input-limit', str(len(data))],
              data, stream)
        check('deflate', [fmt, '--limit', str(len(stream) - 1)], data, b'', 'output limit exceeded')
    check('deflate', [fmt, '--input-limit', '0'], block, b'', 'input limit exceeded')

joined = bytearray((encode(b'', 31) + encode(block, 31)) * 32)
output = block * 32
check('inflate', ['gzip', '--limit', str(len(output))], joined, output)
reject('gzip', joined, 'output limit exceeded', '--limit', str(len(output) - 1))
joined[-8] ^= 1
reject('gzip', joined, 'gzip checksum mismatch')

wrapped = bytearray(zlib.compress(corpus))
wrapped[-1] ^= 1
reject('zlib', wrapped, 'zlib checksum mismatch')
reject('zlib', encode(corpus, 15, zdict=block), 'preset dictionary required')

# Advertise a 256-byte window for a stream containing a 512-byte back-reference.
reject('zlib', b'\x08\x1d' + zlib.compress(block * 2)[2:], 'invalid deflate stream')
PY
