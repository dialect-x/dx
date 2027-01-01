#!/usr/bin/env bash
# Follows the public catalog and runs the plugin example alongside nested guides.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
import json
from pathlib import Path
import subprocess
import tempfile

repo = Path.cwd()
catalog = json.loads((repo / '.claude-plugin/marketplace.json').read_bytes())
assert catalog['name'] == 'dialect-x'
language = next(p for p in catalog['plugins'] if p['name'] == 'dx-language')
assert language['source'] == './plugins/dx-language'
plugin = repo / language['source']
assert json.loads((plugin / 'plugin.json').read_bytes())['name'] == language['name']

comments = repo / 'tests/comment.test.dx'
readme = repo / 'README.md'
skill = plugin / 'skills/dx/SKILL.md'
editor = repo / 'plugins/vscode/README.md'
guides = repo / '.claude/skills/dx/references'
with tempfile.TemporaryDirectory(prefix='dx docs ') as directory:
    result = subprocess.run([repo / 'dx', 'test', '--markdown', comments, readme, skill, editor, guides],
                            cwd=directory, input=b'', capture_output=True)
assert result.returncode == 0, (result.stdout + result.stderr).decode()
lines = result.stdout.decode().splitlines()
for path in (comments, readme, guides / 'standard-library/arrays.md'):
    assert any(line.startswith(f'ok {path} · ') for line in lines), path
assert f'ok {skill} · two rounds score six' in lines, skill
assert f'ok {editor} · look up the second value' in lines, editor
PY

# Catch changes to the command walkthrough before the installer replays it after an upgrade.
repo=$PWD
source "$repo/tools/scratch.sh"
source "$repo/tests/release-loop.sh"
work=$(scratch_directory command-guide)
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH" DX_CACHE_DIR="$work/cache"
check_greet_example

# The editor walkthrough adds a test to its caller and a second suite beside it.
guide=$repo/plugins/vscode/README.md
mkdir "$work/editor"
cd "$work/editor"
release_example "$guide" dx 1 'Navigate code' > price.dx
release_example "$guide" dx 2 'Navigate code' > order.dx
release_example "$guide" lisp 1 'Run tests' >> order.dx
release_example "$guide" lisp 1 'Run affected tests' > order.test.dx
dx test order.dx order.test.dx > editor.out
grep -Fxq 'ok order.dx · two orders' editor.out
grep -Fxq 'ok order.test.dx · price of two' editor.out
grep -Fxq '2 passed, 0 failed, 0 file errors' editor.out
