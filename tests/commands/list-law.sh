#!/usr/bin/env bash
set -euo pipefail
source_text=$(<std/list.dx)
verify() {
  ./dx run verify/list-law.dx
}
verify < std/list.dx
reject_change() {
  local original=$1 replacement=$2 expected=$3 changed diagnostic status=0
  changed=${source_text/"$original"/"$replacement"}
  [[ $changed != "$source_text" && ${source_text#*"$original"} != *"$original"* ]]
  ./dx check - <<< "$changed"
  diagnostic=$(verify <<< "$changed" 2>&1) || status=$?
  [[ $status == 1 && $diagnostic == "$expected" ]] || {
    printf 'Unexpected list law result (%s) %s\n' "$status" "$diagnostic" >&2
    exit 1
  }
}
reject_change '((Link first _) (variant (option/T Item) Some first))' '((Link first _) (variant (option/T Item) None))' 'head did not return the original item'
reject_change '((Link _ rest) rest)' '((Link _ rest) items)' 'tail did not return the original list'
reject_change 'Link item items' 'Link item (empty)' 'unsupported expression in list law'
reject_change '(fn (tail Item) [(items (T Item))] (T Item)' \
  '(fn (tail Item) [(items (T (T Item)))] (T (T Item))' \
  'missing, ambiguous or unsupported signature for tail'
