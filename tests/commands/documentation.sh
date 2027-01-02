#!/usr/bin/env bash
# Checks declaration summaries, local links and routes through a documentation index.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
from pathlib import Path
import subprocess
import tempfile

checker = Path.cwd() / 'tools/check-docs.sh'


def check(*args, out='', err=''):
    result = subprocess.run([checker, *args], cwd=root, input=b'', capture_output=True)
    actual = result.returncode, result.stdout, result.stderr
    expected = int(bool(err)), out.encode(), err.encode()
    assert actual == expected, (args, actual, expected)


with tempfile.TemporaryDirectory(prefix='dx docs ') as directory:
    root = Path(directory)
    (root / 'valid.dx').write_bytes(b'#!/usr/bin/env dx\n; Reads.\n(export/fn read [] i32/T 1)')
    check('valid.dx', out='1 documented dX declarations\n')
    (root / 'bad.dx').write_bytes(b'; @module\r\n; Attached.\r\n(export/fn f [] unit/T ())\r\n(export/struct Empty [])')
    check('bad.dx', err='bad.dx:1: expected a detached module header\n'
                        'bad.dx:3: expected a documentation summary for fn\n'
                        'bad.dx:4: expected a documentation summary for struct\n')

    guide = root / 'guide'
    guide.mkdir()
    (guide / 'helper.dx').write_bytes(b'(export/fn n [] i32/T 42)')
    index = root / 'index.md'
    entry = guide / 'notes.md'
    index.write_bytes(b'# Start\n[notes](guide/notes.md#tpoic)\n')
    entry.write_bytes(b'# Topic\n[back](../index.md#start) and [gone](missing.md)\n')
    missing = 'guide/notes.md:2: missing.md: missing file or directory\n'
    broken = missing + 'index.md:2: guide/notes.md#tpoic: missing heading in guide/notes.md (did you mean #topic?)\n'
    check('--links', err=broken)

    # Full-check failures precede selection and index errors and retain file order.
    combined = ['--links', '--all-first']
    last = root / 'last.md'
    last.write_bytes(b'[gone](gone.md) [title](gone2.md "Title") [read][r] and [r]\n\n'
                     b'[r]: gone3.md "Third"\n[unused]: <also missing.md>\n')
    check(*combined, '--from', 'absent.md', 'index.md', 'unknown',
          err=broken + 'last.md:1: gone.md: missing file or directory\n'
                       'last.md:1: gone2.md: missing file or directory\n'
                       'last.md:3: gone3.md: missing file or directory\n'
                       'last.md:4: also missing.md: missing file or directory\n')
    last.unlink()
    index.write_bytes(b'# Start\n[bad](guide/helper.dx#L2)\n')
    check('--links', 'index.md', err='index.md:2: guide/helper.dx#L2: invalid source line\n')
    index.write_bytes(b'# Start\n[notes](guide/notes.md#topic)\n[source](guide/helper.dx#L1)\n')
    check('--links', 'index.md', out='2 local links, 2 fragments in 1 Markdown file\n')
    check(*combined, 'index.md', err=missing)

    # The route to the selected page can cross an unselected directory index.
    (guide / 'README.md').write_bytes(b'# Guide\n[notes](notes.md#topic "Topic")\n[back](../index.md)\n')
    entry.write_bytes(b'# Topic\n[back](../index.md#start)\n')
    # Only the wrapped inline destination is broken and both reference labels provide routes.
    index.write_bytes(b'# Start\nSee [`run`] or [guide](it is short).\nRead [the\nnotes](missing.md).\n\n'
                      b'[`run`]: guide/notes.md\n[guide]: guide\n')
    check('--links', '--from', 'index.md', '--depth', '1', 'guide',
          out='3 local links, 2 fragments in 2 Markdown files\n')
    check('--links', 'index.md', err='index.md:4: missing.md: missing file or directory\n')
    # Image references and unused definitions do not make a route shorter.
    index.write_bytes(b'# Start\n[guide][dir] and [DIR][]\n![preview][picture]\n\n'
                      b'[dir]: guide (guide)\n[picture]: guide/notes.md\n[unused]: guide/alone.md\n')
    through = '1 local link, 1 fragment in 1 Markdown file\n'
    route = ['--from', './index.md', '--depth', '2', 'guide/notes.md']
    check('--links', *route, out=through)
    (guide / 'alone.md').write_bytes(b'[self](#alone)\n\n# Alone\n')
    too_far = ('guide/alone.md: unreachable from index.md\n'
               'guide/notes.md: 2 links from index.md (maximum 1)\n')
    shallow = ['--from', 'index.md', '--depth', '1', 'guide']
    check('--links', *shallow, err=too_far)
    total = '7 local links, 3 fragments in 4 Markdown files\n'
    check(*combined, *route, 'guide/./notes.md', out=total + through)
    check(*combined, *shallow, out=total, err=too_far)

    depth = '--depth requires --from\n'
    check('--links', '--depth', '1', err=depth)
    check(*combined, '--depth', '1', out=total, err=depth)
    invalid = 'guide/helper.dx: expected a Markdown index\n'
    check('--links', '--from', 'guide/helper.dx', 'index.md', err=invalid)
    check(*combined, '--from', 'guide/helper.dx', 'absent', 'index.md', out=total,
          err='absent: expected a Markdown file or directory\n' + invalid)
    # A valid relative link in the checkout would break in a GitHub release body.
    (root / 'releases').mkdir()
    notes = root / 'releases/v1.2.3.md'
    release = ['--links', '--release', 'v1.2.3']
    repo = 'https://github.com/dialect-x/dx'
    raw = 'https://raw.githubusercontent.com/dialect-x/dx/v1.2.3'
    notes.write_text(f'# Notes\n[heading]({repo}/blob/v1.2.3/guide/notes.md#topic)\n'
                     f'[dir]({repo}/tree/v1.2.3/guide) [source]({raw}/guide/helper.dx#L1)\n'
                     f'[older]({repo}/blob/v1.2.30/old.md) [site](https://example.org/)\n'
                     '[here](#notes) `[sample](bad)`\n```\n[example](bad)\n```\n')
    check(*release, out='4 local links, 3 fragments in 1 Markdown file\n')
    notes.write_text('[guide](../guide)\n')
    check('--links', 'releases/v1.2.3.md', out='1 local link, 0 fragments in 1 Markdown file\n')
    check(*release, err='releases/v1.2.3.md:1: ../guide: use a full URL for release notes\n')
    notes.write_text(f'[file]({repo}/blob/v1.2.3/removed.md)\n[line]({raw}/guide/helper.dx#L2)\n'
                     f'[heading]({repo}/blob/v1.2.3/guide/notes.md#gone)\n')
    check(*release, err=f'releases/v1.2.3.md:1: {repo}/blob/v1.2.3/removed.md: missing file or directory\n'
          f'releases/v1.2.3.md:2: {raw}/guide/helper.dx#L2: invalid source line\n'
          f'releases/v1.2.3.md:3: {repo}/blob/v1.2.3/guide/notes.md#gone: missing heading in guide/notes.md\n')
    check(*release, 'guide', err='--release takes a tag and no other arguments\n')
    check('--links', '--release', '../guide', err='Expected a release tag such as v1.2.3\n')
PY
