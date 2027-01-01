#!/usr/bin/env bash
# Checks delimiter repair on files, stdin and closed output pipes.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
fix=(fix --compiler "$compiler")
broken=$'(fn f [] i32/T\r\n  (+ 1 2 ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)"'
fixed=$'(fn f [] i32/T\r\n  (+ 1 2)) ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)")'
edits="code.dx:2:9: insert '))'"$'\n'"code.dx:4:22: insert ')'"$'\n'
printf %s "$broken" >code.dx
printf %s "$fixed" >repaired
invoke 0 "$fixed" code.dx "${fix[@]}" -
invoke 0 "${edits//code.dx/<stdin>}" code.dx "${fix[@]}" --edits -
invoke 0 "$edits" /dev/null "${fix[@]}" --edits code.dx
invoke 1 '' /dev/null "${fix[@]}" --edits --write code.dx
grep -Fq 'Usage: dx fix' err
invoke 1 '' /dev/null "${fix[@]}" --write --edits code.dx
grep -Fq 'Usage: dx fix' err
printf %s "$broken" | cmp - code.dx

for mode in fix fmt; do
  closed_output 1 repaired "$mode" --compiler "$compiler" -
  full_output 1 repaired "$mode" --compiler "$compiler" -
done

invoke 1 '' code.dx "${fix[@]}" --write -
grep -Fq 'Cannot write to stdin' err
invoke 0 "$fixed" /dev/null "${fix[@]}" code.dx
printf %s "$broken" | cmp - code.dx
invoke 0 '' /dev/null "${fix[@]}" --write code.dx
cmp repaired code.dx
invoke 0 "$fixed" /dev/null "${fix[@]}" code.dx

# Interrupt the process removing the repair directory after replacement.
(
  set -C
  mkdir bin
  export remove_tool
  remove_tool=$(type -P rm)
  cat >bin/rm <<'SH'
#!/usr/bin/env bash
set -euC
for file do
  case ${file##*/} in
    .dx-repair-*)
      printf '%s\n' "$file" > removed
      for pulse in HUP INT TERM; do kill -s "$pulse" "$$" || exit 1; done ;;
  esac
done
exec "$remove_tool" "$@"
SH
  chmod +x bin/rm
  printf %s "$broken" > interrupted.dx
  PATH="$work/bin:$PATH" invoke 0 '' /dev/null "${fix[@]}" --write interrupted.dx
  cmp repaired interrupted.dx
  IFS= read -r path < removed
  [[ ! -e $path && ! -s err ]]
)

# Check both declarations after repair and preserve the CRLF boundaries during a write.
invoke 0 '{"path":"code.dx","line":4,"column":1,"start":40,"end":63,"text":"(fn g [] text/T \"🙂;)\")","head":"fn","name":"g"}'$'\n' \
  /dev/null select --compiler "$compiler" --json '(form fn g)' code.dx
invoke 0 '{"path":"code.dx","line":2,"column":3,"start":18,"end":25,"text":"(+ 1 2)","head":"+","name":"1","replacement":"(+ 1 3)"}'$'\n' \
  /dev/null select --compiler "$compiler" --json --write '(replace (child (form fn f) (form +)) (+ 1 3))' code.dx
printf %s "${fixed/1 2/1 3}" | cmp - code.dx

# A comment containing a bracket must survive repair of the preceding binding.
pair=$'(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2)] ; ]\n    answer))'
complete=$'(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2))] ; ]\n    answer))'
printf %s "$pair" >code.dx
invoke 0 "code.dx:2:32: insert ')'"$'\n' /dev/null "${fix[@]}" --edits code.dx
invoke 0 "$complete" /dev/null "${fix[@]}" code.dx
printf %s "$pair" | cmp - code.dx
invoke 0 '' /dev/null "${fix[@]}" --write code.dx
printf %s "$complete" | cmp - code.dx
invoke 0 '' /dev/null check --compiler "$compiler" code.dx

printf '(f :' >code.dx
invoke 1 '' /dev/null "${fix[@]}" --edits code.dx
mv err diagnostic
invoke 1 '' /dev/null "${fix[@]}" --write code.dx
cmp diagnostic err
grep -Fq 'code.dx:1:4: expected a name' err
printf '(f :' | cmp - code.dx
printf '(fn f [] i32/T\n 1' >code.dx
invoke 1 '' /dev/null "${fix[@]}" --write code.dx
grep -Fq 'code.dx:2:2: ambiguous indentation' err
printf '(fn f [] i32/T\n 1' | cmp - code.dx

# Name the failed step when a full disk prevents staging beside the source.
if [[ $OSTYPE == linux* ]] && unshare -rm true 2>/dev/null; then
  printf '; %0200d\n' {1..60} >padding
  { cat padding; printf '(fn main [] unit/T\n  (let x 1\n    ())\n'; } >broken.dx
  { cat padding; printf '(fn main [] unit/T\n  (let x 1\n    ()))\n'; } >complete.dx
  unshare -rm bash -euc '
    dx=$1 compiler=$2
    mkdir full
    mount -t tmpfs -o size=256k tmpfs full
    cp broken.dx complete.dx full
    cat /dev/zero >full/fill 2>/dev/null || :
    refuse() {
      local code=$1 message=$2 status=0
      shift 2
      "$dx" "$@" >/dev/null 2>full-error || status=$?
      [[ $status == "$code" ]] && grep -Fxq "$message" full-error || {
        echo "Expected status $code and \"$message\", got $status:" >&2
        cat full-error >&2
        exit 1
      }
    }
    refuse 1 "Cannot stage repair: full/broken.dx" fix --compiler "$compiler" --write full/broken.dx
    refuse 2 "Cannot stage source: full/complete.dx" \
      select --compiler "$compiler" --write "(replace (atom x) longer-name)" full/complete.dx
    cmp broken.dx full/broken.dx
    cmp complete.dx full/complete.dx
    [[ -z $(find full -name ".dx-*" -print -quit) ]]
    umount full
  ' bash "$repo/dx" "$compiler"
fi
