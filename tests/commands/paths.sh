#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > paths.dx <<'DX'
(import std/cli)
(import std/array)
(import std/path :as p)
(fn main [] unit/T
  (let args (cli/args)
    (do
      (cli/println (p/join (array/get args 0) (array/get args 1)))
      (array/fold args () (lambda [_ arg]
        (do
          (cli/println (p/parent arg))
          (cli/println (match (p/file-name arg) ((None) "<none>") ((Some name) name)))))))))
DX
"$repo/dx" run paths.dx 'dir//δ/' '../🙂' '' '/' '///' 'leaf' '/first//second///' > out
printf '%s\n' 'dir//δ/../🙂' 'dir' 'δ' '..' '🙂' '.' '<none>' '/' '<none>' '/' '<none>' '.' 'leaf' '/first' 'second' > expected
cmp expected out
"$repo/dx" run paths.dx 'base' '/absolute/' > out
printf '%s\n' '/absolute/' '.' 'base' '/' 'absolute' > expected
cmp expected out
for pair in 'base|leaf|base/leaf' '|leaf|leaf' 'base||base' '||' '/|leaf|/leaf'; do
  IFS='|' read -r base child joined <<< "$pair"
  "$repo/dx" run paths.dx "$base" "$child" > out
  IFS= read -r first < out
  [[ $first == "$joined" ]]
done
cat > normalize.dx <<'DX'
(import std/array)
(import std/cli)
(import std/path)
(fn main [] unit/T
  (array/fold (cli/args) () (lambda [_ path]
    (let normalized (path/normalize path)
      (do
        (if (text/= normalized (path/normalize normalized)) () (cli/exit 1))
        (cli/println normalized))))))
DX
"$repo/dx" run normalize.dx '' '.' '///' '/../../' 'a//./b/..' 'a/../..' \
  '../../a/../c' '/a/../../δ/🙂//' '.hidden/.../..' 'a\b/./c' 'x/../' > out
printf '%s\n' '.' '.' '/' '/' 'a' '..' '../../c' '/δ/🙂' '.hidden' 'a\b/c' '.' > expected
cmp expected out
