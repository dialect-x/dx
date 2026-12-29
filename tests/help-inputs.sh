#!/usr/bin/env bash
# Creates identical input bytes for offline verification and release queries in a private directory.
set -euC
cat > array.dx <<'SOURCE'
; @module
; Local **tools**.

(import unavailable)
; Hides the representation.
(export/struct/opaque Box [(secret i32/T)])
; Keeps `x` unchanged.
; @returns a value like (fn pretend [] i32/T)
(export/fn (keep A) [(x A)] A :effects [] (helper x))
(fn helper [(x i32/T)] i32/T x)
(export/fn count [] i32/T 42) ; Counts items.
(test "private test" true)
SOURCE
printf '\377' > invalid.dx
# The second name starts on another line inside its generic parameter list.
printf '; 🦊\r\n  (export/fn a [] i32/T 1) (export/fn ( ; name follows\r\n  keep A) [(x A)] A x)' > buffer
# Preserve a next-line character, an ideographic space and the unfinished edit after the last declaration.
printf '%s\r\n' '#!/usr/bin/env dx (fn hidden [] unit/T ())' \
  $'\302\205;   Keeps spacing.  ' '(export/fn keep [] text/T ";)")' \
  $'(export/struct Empty [])\343\200\200; Tail.' '(fn broken [] unit/T ()]' > partial
printf '%s' '(export/fn unreachable [] unit/T ())' >> partial
