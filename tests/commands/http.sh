#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

# Receive the exit status on a separate pipe so a complete request cannot rely on EOF.
inspect() (
  local request=$1 end=$2 expected=$3 stdout=$4 stderr=$5
  shift 5
  coproc HTTP {
    # Wait until the parent has saved the pipe descriptors, even for immediate usage errors.
    IFS= read -r start
    status=0
    "$repo/dx" run "$repo/app/http.dx" "$@" >out 2>err || status=$?
    printf '%d\n' "$status"
  }
  pid=$HTTP_PID
  input=${HTTP[1]}
  exec 3<&"${HTTP[0]}"
  printf '\n' >&"$input"
  if [[ -s $request ]]; then cat "$request" >&"$input"; fi
  if [[ $end == eof ]]; then exec {input}>&-; fi
  if ! IFS= read -r -t 30 status <&3; then
    echo "Expected HTTP completion with $end input for $request $*" >&2
    if [[ $end == open ]]; then exec {input}>&-; fi
    kill "$pid" 2>/dev/null || true
    exit 1
  fi
  wait "$pid"
  if [[ $status != "$expected" ]]; then
    cat err >&2
    echo "$request $* returned $status, expected $expected" >&2
    exit 1
  fi
  cmp "$stdout" out
  cmp "$stderr" err
)

: > empty
head=$'POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 5000\r\n\r\n'
printf '%s' "$head" > upload
printf 'x%.0s' {1..5000} >> upload
printf '%sx' "$head" > short
printf 'GET / HTTP/1.1\r\nHost: x\r\nHost: y\r\n\r\n' > duplicate
echo 'POST /upload 5000 bytes' > summary
echo 'incomplete request' > incomplete
echo 'invalid or unsupported request' > invalid
inspect upload open 0 summary empty
inspect short eof 1 empty incomplete
inspect duplicate open 1 empty invalid

# Repeat all byte values across the read boundary, then append another request.
printf -v octets '\\%03o' {0..255}
printf '%b' "$octets" > block
for i in {1..19}; do printf '%b' "$octets"; done > body
head -c 136 block >> body
printf 'GET /next HTTP/1.1\r\nHost: x\r\n\r\n' > suffix
printf 'HTTP/1.1 200 OK\r\nContent-Length: 5000\r\nConnection: close\r\nContent-Type: application/octet-stream\r\n\r\n' > headers
cat headers body > response
printf %s "$head" > post
cat body >> post
cat post suffix > pipeline
printf %s "${head/POST/HEAD}" > head-upload
cat body >> head-upload
inspect pipeline open 0 response empty --mode echo
inspect head-upload open 0 headers empty --mode echo
inspect short eof 1 empty incomplete --mode echo

query=$'GET /query?a=x%20y&a=z HTTP/1.1\r\nHost: localhost\r\n\r\n'
printf %s "$query" > get
cat suffix >> get
printf %s "${query/GET/HEAD}" > head-query
printf 'HTTP/1.1 200 OK\r\nContent-Length: 9\r\nConnection: close\r\nContent-Type: application/x-www-form-urlencoded\r\n\r\n' > normalized
cp normalized form
printf 'a=x+y&a=z' >> form
inspect get open 0 form empty --mode replay
inspect head-query open 0 normalized empty --mode replay
inspect post open 0 response empty --mode replay

# An application rejection is still a successful replay of a complete request.
printf %s "${query/x%20y/%FF}" > bad-query
printf 'HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n' > rejected
inspect bad-query open 0 rejected empty --mode replay
inspect short eof 1 empty incomplete --mode replay
inspect duplicate open 1 empty invalid --mode replay
printf '%s\n' "http: invalid --mode 'wrong', expected one of summary, echo, replay" "Try 'http --help' for usage." > usage
inspect empty eof 2 empty usage --mode wrong
