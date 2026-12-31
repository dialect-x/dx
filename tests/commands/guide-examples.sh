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
guides = repo / '.claude/skills/dx/references'
with tempfile.TemporaryDirectory(prefix='dx docs ') as directory:
    result = subprocess.run([repo / 'dx', 'test', '--markdown', comments, readme, skill, guides],
                            cwd=directory, input=b'', capture_output=True)
assert result.returncode == 0, (result.stdout + result.stderr).decode()
lines = result.stdout.decode().splitlines()
for path in (comments, readme, guides / 'standard-library/arrays.md'):
    assert any(line.startswith(f'ok {path} · ') for line in lines), path
assert f'ok {skill} · two rounds score six' in lines, skill
PY

# Catch changes to the command walkthrough before the installer replays it after an upgrade.
repo=$PWD
source "$repo/tools/scratch.sh"
source "$repo/tests/release-loop.sh"
work=$(scratch_directory command-guide)
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH" DX_CACHE_DIR="$work/cache"
check_greet_example
