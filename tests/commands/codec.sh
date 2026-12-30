#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "$0")/replace-fixture.sh"
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$repo"
runner=(./dx run)
if command -v timeout >/dev/null; then runner=(timeout 30 ./dx run); fi

check_codec_file() {
  local expected_status=$1 stdout=$2 stderr=$3 status=0
  shift 3
  printf '%s' "$stdout" > "$work/expected-out"
  printf '%s' "$stderr" > "$work/expected-err"
  "${runner[@]}" "$@" < "$work/input" > "$work/out" 2> "$work/err" || status=$?
  if [[ $status != "$expected_status" ]]; then
    printf '%s: expected status %s, got %s\n' "$1" "$expected_status" "$status" >&2
    cat "$work/err" >&2
    return 1
  fi
  cmp "$work/expected-out" "$work/out"
  cmp "$work/expected-err" "$work/err"
}

check_codec() {
  local input=$1
  shift
  printf '%s' "$input" > "$work/input"
  check_codec_file "$@"
}

# These expected form encodings come from URLSearchParams.
check_codec '' 0 $'k=a+b&k=%2B&missing=&=yes&%7E*=x%3Dy\n' '' support/app/query.dx 'k=a+b&&k=%2b&missing&=yes&~*=x=y'
check_codec '' 0 $'%F0%9F%8D%8B=caf%C3%A9&%E5%88%87=%23%26%3F\n' '' support/app/query.dx '🍋=café&切=%23%26%3f'
ascii=$(printf '%%%02x' {0..127})
ascii_expected='bytes=%00%01%02%03%04%05%06%07%08%09%0A%0B%0C%0D%0E%0F'
ascii_expected+='%10%11%12%13%14%15%16%17%18%19%1A%1B%1C%1D%1E%1F+%21%22%23%24%25%26%27%28%29*%2B%2C-.%2F'
ascii_expected+='0123456789%3A%3B%3C%3D%3E%3F%40ABCDEFGHIJKLMNOPQRSTUVWXYZ%5B%5C%5D%5E_%60abcdefghijklmnopqrstuvwxyz%7B%7C%7D%7E%7F'
check_codec '' 0 "$ascii_expected"$'\n' '' support/app/query.dx "bytes=$ascii"
check_codec '' 1 '' $'invalid UTF-8 at offset 6\n' support/app/query.dx 'a=1&b=%ff'

id='014B070A-148F-47B4-aE24-274dbf0224D0'
invalid_id='014B070A_148F-47B4-aE24-274dbf0224D0'
check_codec '' 0 $'014b070a-148f-47b4-ae24-274dbf0224d0\n' '' support/app/uuid.dx "$id"
check_codec '' 0 $'014b070a148f47b4ae24274dbf0224d0\n' '' support/app/uuid.dx --compact "$id"
check_codec '' 1 '' $'expected a hyphen at offset 8\n' support/app/uuid.dx "$invalid_id"

local_server='{"host":"localhost","port":8080}'
invalid_server='{"host":"","port":-1}'
wrong_port='{"host":"localhost","port":"80"}'
port_error='$["servers"][1]["port"]: expected number, got string'
check_codec '{"servers":['"$local_server"',{"host":"🍋","port":65535}]}' 0 $'valid\n' '' support/app/check-config.dx
check_codec '{"servers":[]}' 1 '' '$["servers"]: expected at least one server'$'\n' support/app/check-config.dx
check_codec '{"servers":['"$local_server,$wrong_port"']}' 1 '' "$port_error"$'\n' support/app/check-config.dx
check_codec '{"servers":['"$local_server"',{"host":"localhost","port":0}]}' \
  1 '' '$["servers"][1]["port"]: expected a port from 1 through 65535'$'\n' support/app/check-config.dx

config_issues() {
  local index
  for index in "$@"; do
    printf '$["servers"][%s]["host"]: expected a nonempty host\n' "$index"
    printf '$["servers"][%s]["port"]: expected a port from 1 through 65535\n' "$index"
  done
}

check_codec '{"servers":['"$invalid_server,$local_server,$invalid_server"']}' \
  1 '' "$(config_issues 0 2)"$'\n' support/app/check-config.dx
four_invalid="$invalid_server,$invalid_server,$invalid_server,$invalid_server"
five_invalid='{"servers":['"$four_invalid,$invalid_server"']}'
full_issues=$(config_issues 0 1 2 3)
check_codec '{"servers":['"$four_invalid,$local_server"']}' 1 '' "$full_issues"$'\n' support/app/check-config.dx
check_codec "$five_invalid" 1 '' "$full_issues"$'\n...\n' support/app/check-config.dx
check_codec '{"servers":['"$invalid_server,$wrong_port"']}' 1 '' "$port_error"$'\n' support/app/check-config.dx
check_codec '{' 1 '' $'invalid JSON at offset 1\n' support/app/check-config.dx

check_codec '{"servers":['"$local_server"']}' 0 '{"issues":[],"truncated":false}'$'\n' '' support/app/check-config.dx --json
check_codec '{' \
  1 '' '{"issues":[{"path":[],"reason":"invalid JSON at offset 1"}],"truncated":false}'$'\n' support/app/check-config.dx --json
check_codec '{"servers":[{"host":"private"}]}' \
  1 '' '{"issues":[{"path":["servers",0,"port"],"reason":"missing field"}],"truncated":false}'$'\n' support/app/check-config.dx --json
check_codec '{"servers":[{"host":"private","port":98765432101234}]}' \
  1 '' '{"issues":[{"path":["servers",0,"port"],"reason":"expected a signed 32-bit integer"}],"truncated":false}'$'\n' \
  support/app/check-config.dx --json

report_issues='{"issues":['
for index in {0..3}; do
  report_issues+='{"path":["servers",'"$index"',"host"],"reason":"expected a nonempty host"},'
  report_issues+='{"path":["servers",'"$index"',"port"],"reason":"expected a port from 1 through 65535"},'
done
check_codec "$five_invalid" 1 '' "${report_issues%,}"'],"truncated":true}'$'\n' support/app/check-config.dx --json

event='{"id":"'"$id"'","at":"2024-02-29T00:30:00+01:00","data":"old"}'
latest='{"id":"014b070a-148f-47b4-ae24-274dbf0224d0","at":"2024-02-28T23:30:00.000000001Z","data":{"nested":[null,"🍋"]}}'
first='{"id":"00000000-0000-0000-0000-000000000000","at":"1970-01-01T00:00:00Z","data":false}'
tie='{"id":"'"$id"'","at":"2024-02-29T00:30:00.000000001+01:00","data":"tied"}'
lines="$event"$'\r\n'"$latest"$'\r\n'"$first"$'\r\n'"$tie"$'\r\n'"$event"
check_codec "$lines" 0 "$first"$'\n'"$latest"$'\n' '' support/app/latest-event.dx
check_codec '' 0 '' '' support/app/latest-event.dx
check_codec "$lines"$'\n''{"🙂🍋":}' 1 '' $'line 6, column 7: invalid JSON\n' support/app/latest-event.dx
replace_fixture invalid_event "$event" "$id" "$invalid_id"
check_codec "$lines"$'\n'"$invalid_event" \
  1 '' 'line 6, $["id"]: validation failed: "expected a hyphen at offset 8"'$'\n' support/app/latest-event.dx
check_codec "$first"$'\n''{"id":"'"$id"'","at":0,"data":"old"}' \
  1 '' 'line 2, $["at"]: expected string, got number'$'\n' support/app/latest-event.dx

# An unfinished scalar starts at the last byte of a 4096-byte read.
LC_ALL=C printf '%-4095s\xf0\x9f' "$latest"$'\r\n' > "$work/input"
check_codec_file 1 '' $'line 2: invalid UTF-8 at byte 4095\n' support/app/latest-event.dx
