#!/usr/bin/env bash
# Exercises scoped jobs with a real controlling terminal and a separate command stream.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-jobs.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
fixture=$repo/tests/fixtures/cli/terminal-job.dx
driver=$repo/tests/fixtures/cli/job-control.py
export SLEEP_BIN=$(type -P sleep)
python=$(python3 -IS -c 'import sys; print(sys.executable)')
flags=(--allow-terminal --write-dir "$work" --allow-run "$python" --allow-run "$SLEEP_BIN" --allow-run /bin/cat)
mkdir grant
printf 'Ada\n' > grant/input
"$repo/dx" build "${flags[@]}" "$fixture" --format native -o jobs
python3 -IS "$driver" --batch denied "$repo/dx" run --allow-run /bin/cat "$fixture"
python3 -IS "$driver" --batch unavailable "$PWD/jobs"
python3 -IS "$driver" group,capture,modes,twins,reader,idle,busy,record,pipe,scoped-pipe,wait,eof,exit,throw,terminate,terminate-capture "$PWD/jobs"
python3 -IS "$driver" denied,missing,scopes,plan "$PWD/jobs"
printf 'Ada x y\n' | cmp - grant/output
printf '\000\377\303\251' | cmp - grant/generated
python3 -IS "$driver" group,capture,idle,pipe,scoped-pipe "$repo/dx" run "${flags[@]}" "$fixture"

# Keep fault injection outside the production runner.
export REAL_CC=${CC:-cc} JOB_FAULTS=$repo/tests/fixtures/cli/job-fault.h
cat > build <<'END'
#!/usr/bin/env bash
exec "$REAL_CC" -include "$JOB_FAULTS" "$@"
END
chmod +x build
CC="$PWD/build" "$repo/dx" build "${flags[@]}" "$fixture" --format native -o inject
faults=fork,handoff,restore,restore-capture,continue
if [[ $OSTYPE == linux* ]]; then faults+=,join; fi
python3 -IS "$driver" "$faults" "$PWD/inject"
