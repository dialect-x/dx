# Try your first packages

[Documentation](../index.md#walkthroughs) · [Create a command](cli.md#create-a-named-project) · [Review an update](package-updates.md)

Build a greeting that escapes text for HTML.
Use one editable library beside the command and one Git package from a registry.
Try the new code and both dependencies together while the saved command still prints plain text.
Transfer the review to a clean directory and build the same Wasm without Git.

Use a development checkout with `dx`, Wasmtime and Git on your path.
From the checkout root, run `export PATH="$PWD:$PATH"` first.
Run the blocks in order in an empty directory in the same shell.

## Start with a plain greeting

```sh
dx new hello
dx new --lib labels
dx run hello/main.dx 'Ada & Lin'
```

The command prints `Hello, Ada & Lin!`.
Its local module and the new `labels` library each provide a greeting.
You will switch the command to the library and use a second package to escape the ampersand.

## Choose the Git package

Select a repository, a full commit ID and the package directory within that commit.
This example uses [the HTML package](https://github.com/dialect-x/pkg/tree/efbb02df1b15577dd8a312f33b90e9db2a08174d9e61a26fb3a5c8a35fac14b5/stable/web/html).
The same commands work with another repository that provides the two functions used below.

```sh
repository=https://github.com/dialect-x/pkg.git
revision=efbb02df1b15577dd8a312f33b90e9db2a08174d9e61a26fb3a5c8a35fac14b5
package_dir=stable/web/html
```

## Review the proposed changes

```sh
dx fetch --workspace . --prepare-update review \
  --add-path labels ../labels \
  --add-git page "$repository" "$revision" --directory "$package_dir" hello
dx fetch --workspace . --plan --summary --candidate review hello
```

The [plan](../spec/dependencies.md#comparing-root-fetch-plans) marks additions with `+` and removals with `-`.
Check that `labels` points to `../labels` relative to `hello` and that `page` selects the expected repository, revision and directory.
Under **Git access**, look for `direct pins only` and the same commit ID.
The plan is offline.
Omit `--summary` for JSON.
The new `review/lib.dx` contains both declarations and `review/base` records what you started from.
Neither command edits `hello/lib.dx`.

## Resolve the proposal

Run this step only after reviewing the plan.
This is the only step that needs Git.

```sh
dx fetch --workspace . --resolve-update review hello
```

The resolver puts the lock in `review/dx.lock` and the package files in the project's cache.
The saved command still has no lock.

## Try a call

```sh
dx deps --workspace . --candidate review hello
dx eval --workspace . --project hello --candidate review \
  --import labels/greeting --import page/view \
  '(view/render (view/text (greeting/message "Ada & Lin")))'
```

The graph connects the nickname `page` to the library `html`.
The expression returns `"Hello, Ada &amp; Lin!" : text/T`.
To explore the same proposal interactively, start [`dx eval --workspace . --project hello --candidate review`](../../.claude/skills/dx/references/commands/evaluate.md#try-a-proposed-dependency) and type `:modules`.

## Write the revision separately

Keep the proposed command in `next.dx`.
The alias `label` distinguishes the editable library from the starter's own `greeting.dx`.

```sh
cat > next.dx <<'DX'
(import labels/greeting :as label)
(import page/view)
(import std/cli)
(import std/command)
(import std/text)

(fn html [(name text/T)] text/T
  (view/render (view/text (label/message name))))

(test "escapes the separator"
  (text/= (html "Ada & Lin") "Hello, Ada &amp; Lin!"))

(fn main [] unit/T
  (let name (cli/parse-as "hello" "Greet someone in HTML."
    (command/optional-or "name" "world" "Who to greet."))
    (cli/println (html name))))
DX
```

## Check the revision before saving it

```sh
dx check --workspace . --candidate review --stdin-file hello/main.dx < next.dx
dx test --workspace . --candidate review --stdin-file hello/main.dx < next.dx
dx build --workspace . --candidate review --stdin-file hello/main.dx -o preview.wasm < next.dx
wasmtime run preview.wasm 'Ada & Lin'
dx run hello/main.dx 'Ada & Lin'
```

Each dX review command reads `next.dx` as if it were `hello/main.dx` and resolves the [proposed dependencies](../spec/commands.md#trying-an-unsaved-caller-with-a-proposal).
The test must pass.
The preview prints `Hello, Ada &amp; Lin!` and the saved command still prints `Hello, Ada & Lin!`.
You can stop here and keep using the original project.

## Send the review

Copy the project, editable library, revision and [exported snapshots](../spec/dependencies.md#sending-a-manifest-with-its-lock) into a fresh directory.
Leave both build caches behind.

```sh
dx fetch --workspace . --locked --export review/packages --candidate review hello
mkdir -p recipient/hello recipient/labels
cp hello/*.dx recipient/hello/
cp labels/*.dx recipient/labels/
cp -R review next.dx recipient/
cd recipient
```

## Restore without Git

```sh
dx fetch --workspace . --locked --from review/packages --candidate review hello
dx test --workspace . --candidate review --stdin-file hello/main.dx < next.dx
dx run hello/main.dx 'Ada & Lin'
```

Restoring verifies the snapshots against the proposed lock.
The new test passes here too.
The saved command still prints the unescaped ampersand.

## Accept the change

Accept the manifest and lock in the recipient project.
Acceptance checks the original inputs and [installs the reviewed pair](../spec/dependencies.md#accepting-a-manifest-and-lock-together).
Updating the source is a separate step.
Keep the generated starter in `review/original.dx` before moving the revised file into place.

```sh
dx fetch --workspace . --accept-update review hello
mv hello/main.dx review/original.dx
mv next.dx hello/main.dx
dx test --workspace . --inline hello
dx run --workspace . hello/main.dx 'Ada & Lin'
dx build --workspace . hello/main.dx -o hello.wasm
wasmtime run hello.wasm 'Ada & Lin'
cmp ../preview.wasm hello.wasm
```

Use `--inline` to run the new test in `main.dx` alongside the starter test in `greeting.test.dx`.
Both tests pass and both commands print `Hello, Ada &amp; Lin!`.
The final comparison is silent when the accepted build matches the preview byte for byte.
The sender's project remains unchanged.
