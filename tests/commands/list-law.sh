#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "$0")/replace-fixture.sh"
verify() {
  if [[ $module == text ]]; then
    ./dx run verify/text-prefix.dx --builder
  else
    ./dx run "verify/$module-law.dx"
  fi
}
# Keep the standard module identity required by try/result inside std/result.
check_revisions() {
  local replies expected
  replies=$(./dx run verify/check-source.dx "${revisions[@]}" | ./dx check --stdio "std/$module.dx")
  expected=$(printf '{"ok":true}%.0s\n' "${revisions[@]}")
  [[ $replies == "$expected" ]] || {
    printf 'Unexpected type checks for %s revisions\n%s\n' "$module" "$replies" >&2
    exit 1
  }
}
check_module() {
  module=$1
  revisions=()
  source_text=$(<"std/$module.dx")
  ./dx check "std/$module.dx"
  verify <<< "$source_text"
}
reject_change() {
  local original=$1 replacement=$2 expected=$3 changed diagnostic status=0
  replace_fixture changed "$source_text" "$original" "$replacement"
  revisions+=("$changed"$'\n')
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
reject_change '(export/fn (tail Item) [(items (T Item))] (T Item)' \
  '(export/fn (tail Item) [(items (T (T Item)))] (T (T Item))' \
  'missing, ambiguous or unsupported signature for tail'
check_revisions

check_module option
reject_change '((Some _) true) ((None) false)' '((Some _) false) ((None) false)' \
  'is-some on Some returned the wrong value'
reject_change '((Some _) false) ((None) true)' '((Some _) false) ((None) false)' \
  'is-none on None returned the wrong value'
reject_change '((Ok item) (variant T Some item))' '((Ok _) (variant T None))' \
  'of-result on Ok returned the wrong value'
reject_change '[(value (result/T Item E))] (T Item)' '[(value (result/T Item E)) (ignored E)] (T Item)' \
  'missing, ambiguous or unsupported signature for of-result'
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
reject_change '(variant T Some (transform item))' '(variant T Some (do (transform item) (transform item)))' \
  'map on Some called its callback more than once'
reject_change '(variant T Some (try/result (transform item)))' '(do (try/result (transform item)) (variant T None))' \
  'try-map on Some returned the wrong value'
reject_change '(try/result (transform item))' '(do (transform item) (try/result (transform item)))' \
  'try-map on Some called its callback more than once'
reject_change '((Some item) :when (keep item) value)' '((Some item) :when (keep item) value) ((Some _) value)' \
  'filter on Some returned the wrong value'
reject_change '(next item)' '(do (next item) (variant T None))' \
  'and-then on Some returned the wrong value'
reject_change '(next (-> Item (T U)))] (T U)' '(next (-> Item (T Item)))] (T Item)' \
  'missing, ambiguous or unsupported signature for and-then'
check_revisions

check_module result
reject_change '((Ok _) true) ((Err _) false)' '((Ok _) true) ((Err _) true)' \
  'is-ok on Err returned the wrong value'
reject_change '((Ok _) false) ((Err _) true)' '((Ok _) false) ((Err _) false)' \
  'is-err on Err returned the wrong value'
reject_change '((Some item) (variant T Ok item))' '((Some _) (variant T Err error))' \
  'of-option on Some returned the wrong value'
reject_change '((None) (variant T Err error))' '((None) (do (trap) (variant T Err error)))' \
  'of-option on None used an unsupported expression'
reject_change '((Ok item) item) ((Err _) fallback)' \
  '((Ok item) fallback) ((Err _) fallback)' \
  'value-or on Ok returned the wrong value'
reject_change '(fallback error)' '(do (fallback error) (fallback error))' \
  'value-or-else on Err called its callback more than once'
reject_change '(transform item)' '(do (transform item) (transform item))' \
  'map on Ok called its callback more than once'
reject_change '(transform error)' '(do (transform error) (transform error))' \
  'map-error on Err called its callback more than once'
reject_change '(next item)' '(variant T Ok (try/result (next item)))' \
  'and-then on Ok propagated an unknown result'
reject_change '(next item)' '(do (trap) (next item))' \
  'and-then on Ok used an unsupported expression'
reject_change '(recover error)' '(do (recover error) (recover error))' \
  'or-else on Err called its callback more than once'
reject_change '(recover (-> E (T Item F)))] (T Item F)' '(recover (-> E (T Item E)))] (T Item E)' \
  'missing, ambiguous or unsupported signature for or-else'
check_revisions

# Exercise the actual text definitions even on hosts without a solver.
./dx run verify/text-prefix.dx < std/text.dx | grep -Fx '(check-sat)' >/dev/null
check_module text >/dev/null
reject_change '(vector/get fragments index)' '(vector/get fragments 0)' \
  'unsupported builder prefix or fragment copy'
reject_change '(ref/cast u16-array/T part) 0 left)' '(ref/cast u16-array/T part) 1 left)' \
  'unsupported builder prefix or fragment copy'
reject_change '(1 (u16-array/set out at (text/code-unit-at source 0)))' '(1 ())' \
  'unsupported builder prefix or fragment copy'
reject_change '(u16-array/set out (+ at 1) (text/code-unit-at source 1))' \
  '(u16-array/set out (+ at 1) (text/code-unit-at source 0))' 'unsupported builder prefix or fragment copy'
reject_change '(+ limit 1)' '(builder-length out)' 'unsupported text prefix expression'
reject_change '(+ at length)' '(i32/* at length)' 'unsupported integer operation'
check_revisions
