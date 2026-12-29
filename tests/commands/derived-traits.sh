#!/usr/bin/env bash
# Checks derived traits, their effect bounds and their diagnostics.
set -euo pipefail

source "$(dirname -- "$0")/project-fixture.sh"
stdout=$work/stdout
stderr=$work/stderr

write() (
  set -C
  printf '%s' "$2" >"$1"
)

invoke() {
  local mode=$1 file=$2 expected=$3 status=0
  "$repo/dx" "$mode" --compiler "$compiler" "$file" </dev/null >"$stdout" 2>"$stderr" || status=$?
  if [[ $status != "$expected" ]]; then
    printf '%s %s returned %s, expected %s\n' "$mode" "$file" "$status" "$expected" >&2
    cat "$stdout" "$stderr" >&2
    exit 1
  fi
}

expect_text() {
  local file=$1 expected=$2
  if [[ $(<"$file") != *"$expected"* ]]; then
    printf 'Expected %s in %s\n' "$expected" "$file" >&2
    cat "$file" >&2
    exit 1
  fi
}

check_bounded() {
  local name=$1 source=$2
  write "$name.dx" "$source"
  write "$name-plain.dx" "${source// :effects \[\]/}"
  invoke run "$name.dx" 0
  printf '%s' true | cmp - "$stdout"
  invoke build "$name.dx" 0
  invoke build "$name-plain.dx" 0
  cmp "$name.wasm" "$name-plain.wasm"
}

check_denied() {
  local file=$1-access.dx source=$2 path=$3 mode
  write "$file" "$source"
  for mode in check build; do
    invoke "$mode" "$file" 1
    expect_text "$stderr" "cannot verify :effects []: bad -> $path -> signal -> env.signal"
  done
}

bounded=$(cat <<'DX'
(import std/cli)
(import std/equal)
(import std/hash)
(import std/order)
(export/struct (Point A) [(x A) (y A)] :derive [equal/Eq hash/Hash order/Ord])
(export/enum (Tree A) (End) (Node (Point A) (Tree A)) :derive [equal/Eq hash/Hash order/Ord])
(export/fn (via (A equal/Eq)) [(a A) (b A)] bool/T (equal/same a b))
(export/fn compare [(a (Tree i32/T)) (b (Tree i32/T))] bool/T :effects []
  (and (via a b) (= (hash/of a) (hash/of b))
    (match (order/compare a b) ((Equal) true) (_ false))))
(export/fn point [(x (Point i32/T))] bool/T :effects [] (method equal/Eq equal x x))
(fn main [] unit/T
  (let/* [
    (p (new (Point i32/T) 1 2))
    (t (variant (Tree i32/T) Node p (variant _ End)))]
    (cli/print (and (point p) (compare t t) (! (compare t (variant _ End)))))))
DX
)
check_bounded bounded "$bounded"

# A prior proof of equality on Box cannot discharge hashing or ordering on Box.
key_source() {
  cat <<DX
(import std/equal)
(import std/hash)
(import std/order)
(export/struct Key [(n i32/T)])
(export/fn same [(a Key) (b Key)] bool/T
  (do $1 (= (get a n) (get b n))))
(impl equal/Eq Key (equal same))
(import/fn signal "env" "signal" [] unit/T)
(export/fn code [(a Key)] i32/T (do (signal) (get a n)))
(export/fn compare [(a Key) (b Key)] order/T (do (signal) (order/compare (get a n) (get b n))))
(impl hash/Hash Key (hash code))
(impl order/Ord Key (compare compare))
(export/struct Box [(x Key)] :derive [equal/Eq hash/Hash order/Ord])
(fn main [] unit/T ())
$2
DX
}
equal_key=$(key_source '(signal)' '')
safe_key=$(key_source '()' '(export/fn safe [(a Box)] bool/T :effects [] (equal/same a a))')
check_denied equal "$equal_key"$'\n\n''(export/fn bad [(a Box)] bool/T :effects [] (equal/same a a))' \
  'equal/same -> Box -> same'
check_denied hash "$safe_key"$'\n''(export/fn bad [(a Box)] i32/T :effects [] (hash/of a))' \
  'hash/of -> Box -> code'
check_denied order "$safe_key"$'\n''(export/fn bad [(a Box)] order/T :effects [] (order/compare a a))' \
  'order/compare -> Box -> compare'

generated=$(cat <<'DX'
(import std/default :as d)
(import std/enum)
(import std/array)
(import std/cli)
(import std/json)
(import std/result)
(import std/text)
(import std/option)
(export/enum Choice (Off) (On) :derive [enum/Values])
(export/enum Mode (Off) (More Mode) :derive [text/Display json/Encode json/Decode])
(export/struct (Box A) [(item A)] :derive [d/T text/Display json/Encode json/Decode])
(export/struct Settings [
  (mode Mode :default (variant _ Off))
  (port i32/T :default 42)
  (items (array/T Mode))
  (next (option/T Settings) :optional)] :derive [d/T])
(export/fn config [] (Box Settings) :effects [] (d/value))
(export/fn modes [] (array/T Choice) :effects [] (enum/values))
(export/fn render [(x (Box Mode))] text/T :effects [] (text/of x))
(export/fn encode [(x (Box Mode))] json/T :effects [] (json/of x))
(export/fn decode [(x json/T)] (result/T (Box Mode) json/DecodeError) :effects [] (json/decode x))
(fn main [] unit/T
  (let/* [
    (s (get (config) item))
    (m (get s mode))
    (x (new (Box Mode) (variant Mode More m)))]
    (cli/print (and (= (get s port) 42) (= (array/length (modes)) 2)
      (match (decode (encode x))
        ((Ok y) (text/= (render y) (render x)))
        (_ false))))))
DX
)
check_bounded generated "$generated"

factories=$(cat <<'DX'
(import std/default :as d)
(import std/text)
(import std/json)
(import std/result)
(import std/option)
(import/fn signal "env" "signal" [] unit/T)
(export/enum Key (Off))
(export/fn factory [] Key (do (signal) (variant _ Off)))
(export/fn show [(x Key)] text/T (do (signal) "key"))
(export/fn encode [(x Key)] json/T (do (signal) (json/of 1)))
(export/fn decode [(x json/T)] (result/T Key json/DecodeError) (do (signal) (variant _ Ok (variant _ Off))))
(impl d/T Key (value factory))
(impl text/Display Key (display show))
(impl json/Encode Key (encode encode))
(impl json/Decode Key (decode decode))
(export/struct (Box A) [(key A)] :derive [d/T text/Display json/Encode json/Decode])
(export/struct Settings [(mode Key :default (variant _ Off)) (key (option/T Key) :optional)] :derive [d/T])
(export/fn safe [] Settings :effects [] (d/value))
(fn main [] unit/T ())
DX
)
write omitted.dx "$factories"
invoke check omitted.dx 0
check_denied default "$factories"$'\n''(export/fn bad [] (Box Key) :effects [] (d/value))' \
  'd/value -> Box -> factory'
check_denied display "$factories"$'\n''(export/fn bad [(x (Box Key))] text/T :effects [] (text/of x))' \
  'text/of -> Box -> show'
check_denied encode "$factories"$'\n''(export/fn bad [(x (Box Key))] json/T :effects [] (json/of x))' \
  'json/of -> Box -> json/of -> encode'
check_denied decode "$factories"$'\n''(export/fn bad [(x json/T)] (result/T (Box Key) json/DecodeError) :effects [] (json/decode x))' \
  'json/decode -> Box -> json/decode-field -> json/decode -> decode'

patch="$factories"$'\n''(export/struct (Patch A) [(key (option/T A) :json/optional)] :derive [json/Encode json/Decode])'
check_denied patch-encode "$patch"$'\n''(export/fn bad [(x (Patch Key))] json/T :effects [] (json/of x))' \
  'json/of -> Patch -> json/optional-member -> json/of -> encode'
check_denied patch-decode "$patch"$'\n''(export/fn bad [(x json/T)] (result/T (Patch Key) json/DecodeError) :effects [] (json/decode x))' \
  'json/decode -> Patch -> json/decode-optional-field -> json/decode-field -> json/decode -> decode'

effectful_values=$(cat <<'DX'
(import std/enum)
(import std/array)
(import/fn signal "env" "signal" [] unit/T)
(export/enum Mode (Off))
(export/fn custom [] (array/T Mode) (do (signal) (array/literal Mode (variant Mode Off))))
(impl enum/Values Mode (values custom))
(export/fn bad [] (array/T Mode) :effects [] (enum/values))
(fn main [] unit/T ())
DX
)
check_denied values "$effectful_values" 'enum/values -> custom'

invoke test "$repo/tests/fixtures/default.dx" 0
expect_text "$stdout" '6 passed, 0 failed'

invalid() {
  local file=$work/invalid-$1.dx
  write "$file" "(import std/default :as d) $2"
  invoke check "$file" 1
}

selected='(export/struct (Selected A) [(item A) (seen (set/T A))] :derive [d/T]) (export/fn bad [] (Selected Key) (d/value))'
traits='(import std/set) (import std/equal) (import std/hash)'
invalid 0 "$traits (export/struct Key [] :derive [equal/Eq d/T]) $selected"
expect_text "$stderr" "'d/value' requires Key to implement hash/Hash
  required by d/T for (set/T Key)
  required by d/T for (Selected Key) (field seen)"
invalid 1 "$traits (export/struct Key [] :derive [equal/Eq hash/Hash]) $selected"
expect_text "$stderr" "'d/value' requires Key to implement d/T
  required by d/T for (Selected Key) (field item)"
invalid 2 '(export/enum Mode (Open) :derive [d/T])'
expect_text "$stderr" "cannot derive 'd/T' on an enum"
invalid 3 '(export/struct Bad [(callback (-> i32/T i32/T))] :derive [d/T])'
if ! grep -Eq 'field callback requires .* to implement d/T' "$stderr"; then
  cat "$stderr" >&2
  exit 1
fi
invalid 4 '(export/struct Link [(next Link)] :derive [d/T])'
expect_text "$stderr" 'recursive default construction'
invalid 5 '(export/struct X [(y Y)] :derive [d/T]) (export/struct Y [(x X)] :derive [d/T])'
expect_text "$stderr" 'recursive default construction'
invalid 6 '(export/struct (Box A) [(item A)] :derive [d/T]) (export/struct Loop [(box (Box Loop))] :derive [d/T])'
expect_text "$stderr" 'recursive default construction'

reject() {
  local file=$work/$1.dx source=$2
  shift 2
  write "$file" "$source"
  invoke check "$file" 1
  printf '%s\n' "$file:$1" "${@:2}" | diff -u - "$stderr"
}

# The diagnostic belongs to the declaration even when the importing file has no trait aliases.
reject_import() {
  local name=$1 owner=$2 trait=$3 body=$4 column=$5 field=$6
  local model=$work/$name-model.dx client=$work/$name-client.dx
  write "$model" "$(printf '%s\n' "(import std/$owner :as wire)" '(import std/option :as opt)' \
    '(export/struct Token [])' "$body :derive [wire/$trait])")"
  write "$client" "(import $name-model)"
  invoke check "$client" 1
  printf '%s\n' \
    "$model:4:$column: cannot derive implementation for Row: field $field requires Token to implement wire/$trait" \
    "  required by wire/$trait for (opt/T Token)" | diff -u - "$stderr"
}
reject_import display text Display '(export/enum Row (Add i32/T) (Delete (opt/T Token))' 39 'Delete[1]'
reject_import encode json Encode '(export/struct Row [(key (opt/T Token))]' 27 key
reject_import decode json Decode '(export/struct Row [(key (opt/T Token))]' 27 key

reject_import optional-encode json Encode '(export/struct Row [(key (opt/T Token) :json/optional)]' 27 key
reject_import optional-decode json Decode '(export/struct Row [(key (opt/T Token) :json/optional)]' 27 key
reject json-field $'(import std/json)\n(struct Patch [(key i32/T :json/optional)] :derive [json/Encode])' \
  "2:27: :json/optional field 'key' expects (option/T Item)"
reject json-required $'(import std/option)\n(struct Patch [(key (option/T i32/T) :json/optional)])\n(fn bad [] Patch (new Patch {}))' \
  "3:29: record 'Patch' requires field 'key'"
reject packed-json "$(printf '%s\n' '(import std/json :as wire)' \
  '(struct Row [(x i32/T :packed 8)] :derive [wire/Decode])')" \
  "2:17: packed field 'x' requires a custom JSON decoder to check its range"

values='(import std/enum :as e)'
state='(enum State (Off) :derive [e/Values])'
reject duplicate-values "$(printf '%s\n' "$values" '(enum State (Off) :derive [e/Values e/Values])')" \
  '2:37: duplicate derived trait e/Values'
reject custom-values "$(printf '%s\n' "$values" "$state" '(fn custom [] (array/T State) (array/literal State))' \
  '(impl e/Values State (values custom))')" \
  '4:16: overlapping implementations of e/Values for State' \
  '  conflicts with derived implementation for State at custom-values.dx:2:28'
reject missing-values "$(printf '%s\n' "$values" '(enum State (Off))' '(fn states [] (array/T State) (e/values))')" \
  "3:32: 'e/values' requires State to implement e/Values"
reject payload-values "$(printf '%s\n' "$values" '(enum Mode (A) (B) (C) (D) (E) (F) (G) (H)' \
  '  (Last i32/T) :derive [e/Values])')" \
  "3:4: cannot derive 'e/Values' because case 'Last' takes a payload"

write dep.dx "$(cat <<'DX'
(import std/default :as init)
(import std/map :as table)
(export/type (Entries V K) (table/T K V))
(export/struct (Index K V) [(entries (Entries V K)) (other (Entries V K))] :derive [init/T])
(export/struct (Catalog V K) [(index (Index K V))] :derive [init/T])
DX
)"
imports=(
  '(import dep :as store)'
  '(import std/default :as d)'
  '(import std/map :as m)'
  '(import std/hash :as h)'
  '(struct Key [])'
)
path=(
  '  required by d/T for (m/T Key i32/T)'
  '  required by d/T for (store/Index Key i32/T) (field entries)'
  '  required by d/T for (store/Catalog i32/T Key) (field index)'
)
reject call "$(printf '%s\n' "${imports[@]}" '(fn bad [] (store/Catalog i32/T Key) (d/value))')" \
  "6:39: 'd/value' requires Key to implement h/Hash" "${path[@]}"
reject declaration "$(printf '%s\n' "${imports[@]}" '(struct Bad [(data (store/Catalog i32/T Key))] :derive [d/T])')" \
  '6:21: cannot derive implementation for Bad: field data requires Key to implement h/Hash' "${path[@]}"
reject recursive "$(cat <<'DX'
(import std/equal :as e)
(import std/set :as s)
(struct Key [])
(enum (Chain A) (End (s/T A)) (Next (Chain A)) :derive [e/Eq])
(fn bad [(x (Chain Key))] bool/T (e/same x x))
DX
)" \
  "5:35: 'e/same' requires Key to implement hash/Hash" \
  '  required by e/Eq for (s/T Key)' \
  '  required by e/Eq for (Chain Key) (field End[1])'
reject independent "$(cat <<'DX'
(import std/default :as d)
(import std/map)
(struct Key [])
(struct Other [])
(struct (Both A B) [(first (map/T A B)) (second B)] :derive [d/T])
(fn bad [] (Both Key Other) (d/value))
DX
)" \
  "6:30: 'd/value' requires Key to implement hash/Hash" \
  '  required by d/T for (map/T Key Other)' \
  '  required by d/T for (Both Key Other) (field first)'

# Each layer uses the previous requirement twice.
repeated=$work/repeated.dx
layers=('(import std/equal :as e) (struct Key []) (struct (Layer0 A) [(x A)] :derive [e/Eq])')
for ((i = 0; i < 10; i++)); do
  inner=Layer$i
  layers+=("(struct (Layer$((i + 1)) A) [(item ($inner ($inner A)))] :derive [e/Eq])")
done
layers+=('(fn bad [(x (Layer10 Key))] bool/T (e/same x x))')
write "$repeated" "$(printf '%s\n' "${layers[@]}")"
invoke check "$repeated" 1
if [[ $(wc -l < "$stderr") -ne 18 ||
      $(head -n 1 "$stderr") != "$repeated:12:37: 'e/same' requires Key to implement e/Eq" ||
      $(tail -n 1 "$stderr") != '  required by e/Eq for (Layer10 Key) (field item)' ||
      $(grep -Fc 'additional requirements omitted' "$stderr") != 1 ]]; then
  cat "$stderr" >&2
  exit 1
fi
