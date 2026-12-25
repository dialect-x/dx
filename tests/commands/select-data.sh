#!/usr/bin/env bash
# Compares projected ranges across JSON and CSV edits in both resident modes.
set -euCo pipefail
source "$(dirname -- "$0")/select-fixture.sh"
prepare tests/fixtures/select-data.dx

sequence() {
  local fields='(inside (file "item.json") (form field))'
  local cells='(inside (file "item.json") (text "a"))'
  printf '%s' '(field "a\u2028b\u2029c" 1)' >code.dx
  cp ../first item.json
  compare first "$fields"
  compare readonly "(remove $fields)"
  cmp ../first item.json
  cp ../second item.json
  compare second "$fields"
  cp ../nested item.json
  compare arrays '(inside (file "item.json") (form array))'
  compare strings "$cells"
  cp ../shifted item.json
  compare shifted "$cells"
  cp ../invalid item.json
  compare invalid "$fields"
  rm item.json
  compare removed "$fields"

  local rows='(inside (file "item.csv") (form row))'
  cp ../crlf item.csv
  compare crlf "$rows"
  compare empty '(inside (file "item.csv") (text ""))'
  compare quoted '(inside (file "item.csv") (nth (form row) 3))'
  cp ../lf item.csv
  compare lf "$rows"
  cp ../crlf item.csv
  printf '"' >>item.csv
  compare broken "$rows"
  : >|item.csv
  compare blank '(inside (file "item.csv") (form csv))'
  rm item.csv code.dx
}
replay
