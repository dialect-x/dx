# Build a session report offline

[Documentation](../index.md#walkthroughs) · [Transfer packages](package-updates.md#start-a-new-project-from-both-transfers) · [Edit a stream](filters.md#edit-a-document-or-a-stream-of-records)

Turn a JSON array of usage events into CSV without keeping the array in memory.
Build the reader twice and compare the Wasm files.
The first build uses packages from GitHub and the second uses two offline transfers.

Run the blocks in order in one Bash shell from a [current dX checkout](compiler.md#select-a-checkout-compiler).
Only the two initial fetches need access to GitHub.
The pinned [package collection](https://github.com/dialect-x/pkg/tree/dcff048b714a32d7dcc04fe511e4e7ee6988e04c8cea9831da8f9df3f2220159) uses the same manifest and path rules as any other Git registry.

## Count the shared files

One project already uses the Agent Client Protocol (ACP) library.
A second project uses the [usage report](https://github.com/dialect-x/pkg/blob/dcff048b714a32d7dcc04fe511e4e7ee6988e04c8cea9831da8f9df3f2220159/incubator/tooling/usage-report/README.md), which depends on that library and a bounded UTF-8 line reader.
Preview how much data they need.

```sh
unset DX_COMPILER
set -euCo pipefail
root=$PWD
lab=$(mktemp -d "${TMPDIR:-/tmp}/session-report.XXXXXXXX")
cd "$lab"
mkdir original publisher receiver
registry=https://github.com/dialect-x/pkg.git
commit=dcff048b714a32d7dcc04fe511e4e7ee6988e04c8cea9831da8f9df3f2220159
cat > original/lib.dx <<DX
(library "client"
  (depend protocol (git "$registry" "$commit" "incubator/protocol/acp")))
DX
cat > publisher/lib.dx <<DX
(library "client"
  (depend meter (git "$registry" "$commit" "incubator/tooling/usage-report")))
DX
"$root/dx" fetch original
"$root/dx" fetch publisher
"$root/dx" fetch --locked --plan original publisher
```

The [plan](../spec/dependencies.md#planning-a-snapshot-transfer) counts ACP once in the transfer even though it appears in both locks.
At this revision the source files have the following sizes before compression.

| Selection | Snapshots | Files | Bytes |
| --- | ---: | ---: | ---: |
| Original client | 1 | 15 | 48,376 |
| Report client | 3 | 22 | 78,154 |
| Both requests | 4 | 37 | 126,530 |
| First transfer and update together | 3 | 22 | 78,154 |

## Send only the additions

Export the first client's packages and use its lock to select the new files for the second transfer.
The update contains just the line reader and the report.
The printed list still includes all three pins.

```sh
"$root/dx" fetch --locked --export first original
"$root/dx" fetch --locked --export update --since-lock original/dx.lock publisher
```

## Rebuild after disconnecting

The program passes raw bytes from stdin to the reader.
It writes the CSV header once and sends each usage update to stdout as soon as the message is complete.
The reader accepts a final record without a newline and reports malformed input with a line number.

```sh
cat > publisher/main.dx <<'DX'
(import meter/report)
(import std/cli)
(import std/result)
(import std/text)

(fn/private (require T) [(outcome (result/T T text/T))] T
  (match outcome
    ((Ok value) value)
    ((Err message) (do (cli/eprintln message) (cli/exit 1) (trap)))))

; Prints one CSV record per session usage update.
(fn main [] unit/T
  (let stream (require (report/create cli/println))
    (do
      (require (result/map-error
        (cli/fold-stdin () (lambda [_ bytes]
          (do (require (report/feed stream bytes)) (variant _ Ok ()))))
        (lambda [code] (text/format "cannot read stdin (errno " code ")"))))
      (require (report/finish stream)))))
DX
"$root/dx" build publisher/main.dx -o expected.wasm
cp publisher/{lib.dx,main.dx,dx.lock} receiver/
"$root/dx" fetch --locked --from first --from update receiver
mv first archived-first
mv update archived-update
"$root/dx" build receiver/main.dx -o report.wasm
cmp expected.wasm report.wasm
cmp publisher/dx.lock receiver/dx.lock
```

Both comparisons should be silent.
The receiver only needed the project files and the two exports.
It now uses its own verified files.
For each digest the [first directory found](../spec/dependencies.md#restoring-snapshots-without-git) must be complete.
A missing file in an existing directory stops the restore even if another transfer contains that file.

## Convert an event stream

Suppose a log stores each measurement as a two-element array with the tag `"Usage"` and a context snapshot.
The [patch](../../app/json-patch.dx) checks that tag and wraps the snapshot in an ACP notification for session `desk,1`.
It emits one complete notification per line.
The report preserves full-width integers and the original spelling of the amount.

```sh
edits='[
  {"op":"test","path":"/0","value":"Usage"},
  {"op":"replace","path":"/0","value":{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"desk,1"}}},
  {"op":"add","path":"/1/sessionUpdate","value":"usage_update"},
  {"op":"move","from":"/1","path":"/0/params/update"},
  {"op":"move","from":"/0","path":""}
]'
cat > events.json <<'JSON'
[
  ["Usage",{"used":601,"size":8192,"cost":{"amount":1.7500,"currency":"credits"}}],
  ["Usage",{"used":512,"size":9007199254740993}]
]
JSON
"$root/dx" run "$root/app/json-patch.dx" --array "$edits" < events.json |
  "$root/dx" run receiver/main.dx
```

```csv
session,used,size,amount,currency
"desk,1",601,8192,1.7500,credits
"desk,1",512,9007199254740993,,
```

Context use fell from 601 to 512 tokens.
The second update has no cost measurement, so the last two cells are empty.
The first cost is cumulative and belongs to its own snapshot.

Try changing the second tag to `"Message"`.
Operation zero fails at array index one and the shell pipeline reports failure because `pipefail` is set.
The first row has already reached stdout.
For a saved report, write the pipeline output to a temporary file beside its destination and rename it only after both commands succeed.
