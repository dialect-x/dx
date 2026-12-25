#!/usr/bin/env bash
# Replays queries in order across source changes and errors without restarting either reader.
set -euCo pipefail
source "$(dirname -- "$0")/select-fixture.sh"
prepare tests/fixtures/select-resident.dx

sequence() {
  local names='(any (form fn b) (form fn c))'
  local header="(replace $names #!bad)"
  local absent='(patch (remove (atom missing)) (remove (atom elsewhere)))'
  local query='(enclosing (form fn) (atom read))'
  local rewrite='(rewrite (form read) (load (:use 1)))'
  cp ../first code.dx
  compare splice '(splice (form fn a) [(:use) (fn b [] i32/T (a))] :expect 1)'
  compare header "$header"
  if [[ $mode == directory ]]; then
    invoke 2 select --compiler "$compiler" --check --write "$header" code.dx
    cmp ../header.err error
    cmp ../first code.dx
    rm actual error
  fi
  compare empty "$names"
  compare count "(remove $names :expect 1)"
  compare empty "$absent"
  compare a "$query"
  compare name-a '(at 4)'
  compare header "$header"
  compare read '(any (atom absent) (atom read) (at 18))'
  compare any '(any (atom read))'
  compare empty '(atom absent)'
  compare next '(replace (atom read) next)'
  compare count '(remove (atom missing) :expect 1)'
  compare next '(replace (atom read) next :expect 1)'
  compare remove '(remove (form read))'
  compare load-one "$rewrite"
  compare vector '(rewrite (form read) [(:use 1) (:use)])'
  compare missing '(rewrite (form read) (:use 2))'
  compare patch '(patch (replace (atom read) next) (replace (atom a) b))'
  compare overlap '(patch (replace (atom a) b) (replace (form fn) x))'
  compare overlap '(replace (form) next)'
  compare a "$query"
  cmp ../first code.dx

  cp ../second code.dx
  compare b "$query"
  compare load-two "$rewrite"
  compare b "$names"
  compare name-b '(at 4)'
  printf '%s' '(fn b [] i32/T (reed 2))' >|code.dx
  compare empty "$query"
  cp ../second code.dx
  compare b "$query"
  printf '%s' '(invalid' >extra.sexp
  compare broken "$names" b
  compare broken "$absent"
  compare broken "$query" b
  compare broken '(atom absent)'
  cp ../third extra.sexp
  compare both "$query"
  rm code.dx
  compare c "$query"
  compare invalid '(invalid)'
  compare scope '(enclosing (atom x) (atom y))'
  compare child '(child (form))'
  cp ../struct extra.sexp
  compare record '(form new Row)'
  compare record '(rows Row)'
  compare three '(atom 3)'
  compare listing '(file)'

  cp ../fields code.dx
  compare empty "$absent"
  compare expression '(exact ((get box op) x))'
  compare field '(exact (field "\u0061" 1))'
  compare empty '(exact (field "a" 1))'
  compare field '(form field "a")'
  compare field '(any (atom absent) (form field "a"))'
  compare escaped '(text "a")'
  printf '%s' '(field "b" 1)' >|code.dx
  compare empty '(text "a")'
  compare plain '(text)'
  printf '%s' '(field "a\u2028b\u2029c" 1)' >|code.dx
  compare separators $'(text "a\u2028b\u2029c")'

  cp ../many code.dx
  printf '%s' '(missing' >|extra.sexp
  compare broken '(form read)' partial
  printf '%s' '(read 2)' >|extra.sexp
  compare all '(form read)'
  rm extra.sexp code.dx
  compare empty "$query"
}
replay
