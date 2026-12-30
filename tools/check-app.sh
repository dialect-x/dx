#!/usr/bin/env bash
# Compares the staged application inputs with a reviewed Git revision.
set -euCo pipefail
unset CDPATH
repository=https://github.com/dialect-x/app.git

# Read committed trees so local builds and unstaged edits never enter a pin.
pin() {
  local source=$1 revision=$2 app wit
  app=$(git -C "$source" rev-parse --verify "$revision:app")
  wit=$(git -C "$source" rev-parse --verify "$revision:wit")
  printf '%s %s\napp %s\nwit %s\n' "$repository" "$revision" "$app" "$wit"
}

if [[ $# == 2 && $1 == --print-pin ]]; then
  revision=$(git -C "$2" rev-parse --verify HEAD)
  pin "$2" "$revision"
  exit
fi
if (( $# > 1 )) || [[ ${1-} == -* ]]; then
  echo 'Usage: tools/check-app.sh [APP_CHECKOUT | --print-pin APP_CHECKOUT]' >&2
  exit 2
fi

repo=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
record=$repo/support/app-source.txt
read -r url revision < "$record"
if [[ $url != "$repository" || ! $revision =~ ^[0-9a-f]{64}$ ]]; then
  echo 'Expected an application repository and full revision in support/app-source.txt' >&2
  exit 1
fi
if (( $# )); then
  pin "$1" "$revision" | diff -u "$record" -
fi

cd "$repo"
if ! git diff --quiet -- support/app support/wit ||
    [[ -n $(git ls-files --others --exclude-standard -- support/app support/wit) ]]; then
  echo 'Unstaged application inputs in support/app or support/wit' >&2
  exit 1
fi
app=$(git write-tree --prefix=support/app/)
wit=$(git write-tree --prefix=support/wit/)
printf '%s %s\napp %s\nwit %s\n' "$repository" "$revision" "$app" "$wit" | diff -u "$record" -
echo "Verified application inputs at $revision"
