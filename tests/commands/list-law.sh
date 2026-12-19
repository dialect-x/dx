#!/usr/bin/env bash
set -euo pipefail
verify() {
  ./dx run "verify/$module-law.dx"
}
check_module() {
  module=$1
  source_text=$(<"std/$module.dx")
  ./dx check - <<< "$source_text"
  verify <<< "$source_text"
}
reject_change() {
  local original=$1 replacement=$2 expected=$3 changed diagnostic status=0
  changed=${source_text/"$original"/"$replacement"}
  [[ $changed != "$source_text" && ${source_text#*"$original"} != *"$original"* ]]
  ./dx check - <<< "$changed"
  diagnostic=$(verify <<< "$changed" 2>&1) || status=$?
  [[ $status == 1 && $diagnostic == "$expected" ]] || {
    printf 'Unexpected %s law result (%s) %s\n' "$module" "$status" "$diagnostic" >&2
    exit 1
  }
}

check_module list
reject_change '((Link first _) (variant (option/T Item) Some first))' '((Link first _) (variant (option/T Item) None))' 'head did not return the original item'
reject_change '((Link _ rest) rest)' '((Link _ rest) items)' 'tail did not return the original list'
reject_change 'Link item items' 'Link item (empty)' 'unsupported expression in list law'
reject_change '(fn (tail Item) [(items (T Item))] (T Item)' \
  '(fn (tail Item) [(items (T (T Item)))] (T (T Item))' \
  'missing, ambiguous or unsupported signature for tail'

check_module option
reject_change '((None) fallback) ((Some item) item)' \
  '((None) fallback) ((Some item) fallback)' \
  'value-or on Some returned the wrong value'
reject_change '((Some item) item) ((None) (fallback))' \
  '((Some item) (do (fallback) item)) ((None) (fallback))' \
  'value-or-else on Some used its callback incorrectly'
reject_change $'(fallback (-> Item))] Item\n  (match value ((Some item) item) ((None) (fallback)))' \
  $'(trap (-> Item))] Item\n  (match value ((Some item) item) ((None) (trap)))' \
  'missing, ambiguous or unsupported signature for value-or-else'
reject_change '((Some _) value)' '((Some item) (variant T Some item))' \
  'or-else on Some returned the wrong value'
reject_change '(transform item)' '(do (transform item) (transform item))' \
  'map on Some called its callback more than once'
reject_change '((Some item) :when (keep item) value)' '((Some item) :when (keep item) value) ((Some _) value)' \
  'filter on Some returned the wrong value'
reject_change '(next item)' '(do (next item) (variant T None))' \
  'and-then on Some returned the wrong value'
reject_change '(next (-> Item (T U)))] (T U)' '(next (-> Item (T Item)))] (T Item)' \
  'missing, ambiguous or unsupported signature for and-then'
