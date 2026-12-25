#!/usr/bin/env bash
# Creates every file, runs every command and compares every output in the WASI component guide.
set -euCo pipefail
cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx guide XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
python3 -I - "$work" <<'PYTHON'
from pathlib import Path
import os
import re
import subprocess
import sys

work = Path(sys.argv[1])
page = Path("docs/guide/component.md").read_text()
fences = list(re.finditer(r"(?:^Create `([^`\n]+)`:\n\n)?^```(\w+)\n(.*?)^```$", page, re.MULTILINE | re.DOTALL))
assert len(fences) == page.count("\n```") // 2

# One shell runs the whole page because later steps use its variables and directory.
script = ["set -euo pipefail"]
expected = {}
command = None
for index, fence in enumerate(fences):
    name, language, body = fence.groups()
    if name:
        (work / f"file-{index}").write_text(body)
        script.append(f'(set -C; cat "$GUIDE/file-{index}" > {name})')
    elif language == "sh":
        command = index
        expected[index] = ""
        script.append(f'exec >"$GUIDE/output-{index}"\n{body}')
    else:
        assert language == "text" and command == index - 1, fence[0]
        expected[command] = body
(work / "tmp").mkdir()
result = subprocess.run(("bash", "-c", "\n".join(script)), stdin=subprocess.DEVNULL, capture_output=True, text=True,
                        env={**os.environ, "GUIDE": str(work), "TMPDIR": str(work / "tmp")})
assert result.returncode == 0 and not result.stderr, result.stderr
for index, output in expected.items():
    actual = (work / f"output-{index}").read_text()
    assert actual == output, f"{fences[index][0]}\nprinted:\n{actual}"
assert len(expected) == 6, len(expected)
PYTHON
echo 'WASI component guide passed'
