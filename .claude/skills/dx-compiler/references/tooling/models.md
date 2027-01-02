# Comparison with a model

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

Use generated programs when an independent implementation can compute the right answer, such as enumeration for match coverage or Python integers for arithmetic.
Reading the code again rarely finds an error that survived its tests.

## Check many programs in one session

Starting the launcher for each program dominates the time.
Keep one checker open and send each program as a [`check-source` request](../../../dx/references/commands/check.md).
This script compares match coverage over pairs of booleans with enumeration.

```python
import itertools, json, pathlib, random, subprocess, sys, tempfile

random.seed(1)
values = list(itertools.product([False, True], repeat=2))
word = {False: "false", True: "true", None: "_"}
counts = {}

with tempfile.TemporaryDirectory() as root:
    pathlib.Path(root, "main.dx").write_text("")
    with subprocess.Popen([sys.argv[1], "check", "--stdio", "main.dx"], cwd=root, text=True,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as checker:
        for _ in range(2000):
            arms = [random.choices([False, True, None], k=2) for _ in range(random.randint(1, 4))]
            left, expected = values, "ok"
            for arm in arms:
                rest = [v for v in left if any(a is not None and a != b for a, b in zip(arm, v))]
                if len(rest) == len(left):
                    expected = "unreachable"
                    break
                left = rest
            if expected == "ok" and left:
                expected = "missing"
            rows = " ".join(f"([{word[a]} {word[b]}] {i})" for i, (a, b) in enumerate(arms))
            source = ("(import std/pair)\n(fn f [(x (pair/T bool/T bool/T))] i32/T (match x " + rows + "))")
            checker.stdin.write("check-source " + json.dumps(source) + "\n")
            checker.stdin.flush()
            reply = json.loads(checker.stdout.readline())
            text = reply.get("diagnostic", "")
            actual = "ok" if reply["ok"] else next((k for k in ("unreachable", "missing") if k in text), text)
            counts[expected] = counts.get(expected, 0) + 1
            assert actual == expected, (source, expected, text)
print(counts)
```

Save it outside the checkout and pass the absolute path of `dx` as its argument.

## Compare results at run time

Write many cases to one file of named tests and run it once with `./dx test`.
For arithmetic, evaluate each expression three ways.
Write the operands as literals, pass literals to a function and read the operands from parsed text, which the compiler cannot fold.
For a library, write one command that reads a JSON array per line and prints one answer per line.

## Recover random Wasm modules

`wasm-tools smith` turns random bytes into a valid module, so every rejection by the [Wasm reader](../../../dx/references/wasm-reader.md) is a defect or a documented limit.
Recover each module with `dx recover`, build the result and call every export of both versions with the same arguments in Node.
Pass `--ensure-termination` with a generous `--fuel` and stub every kind of import.
Count the modules that start and the calls that return, because two modules that fail to link also agree.
An early harness stubbed only functions and silently skipped 30% of the modules.

When a few modules fail in the same way, write one small module for each related instruction.
Three random failures on `array.len` led to ten instructions that recovery could not rebuild for a null-only reference.

## Generate input for a host feature

Use an independent implementation or a small model to predict what the user should see.
Translate each random [pipeline](../../../dx/references/commands/processes.md) into a Bash pipeline, run both in separate directories and compare the files, streams and statuses.
Give stages separate output files to keep concurrent writes from changing the comparison.
When a reader can exit early, match the `SIGPIPE` behavior on both sides and check signal termination separately.

For [editable input](../../../../../std/terminal.dx), keep the line, cursor and history in a short Python model.
Type random keys into a pseudo-terminal and compare each submitted line.
Divide the input at any byte, including inside a character, because a terminal read can end anywhere.
Wait for each prompt before typing, because the kernel edits a line that arrives before the program changes the terminal mode.
Keep reading the display as well, since a full terminal buffer blocks the program.
For example, split a paste just after an emoji joiner with the cursor before existing text and check which side of the text receives the rest of the paste.

## Apply every suggested edit in the checkout

An editor command that proposes source, such as argument labels or a rename, needs no model.
Apply each proposal to the sources here and check that the result still compiles.
This found labels that the reader rejects on generated functions, which occur in only three test files.

Build the two modules it loads once:

```sh
out=$(mktemp -d)
./dx build --module compiler/editor.dx -o "$out/editor.wasm"
./dx build --module support/editor-protocol.dx -o "$out/protocol.wasm"
```

Node can load `plugins/vscode/src/engine.ts` without installing the extension's packages.
This script replaces the two imports that need them, inserts every argument label and reports each source that no longer checks.

```js
import fs from 'node:fs'
import {registerHooks} from 'node:module'
import {resolve} from 'node:path'

const stub = name => ({url: `data:text/javascript,export const ${name} = () => {}`, shortCircuit: true})
registerHooks({
  resolve(name, context, next) {
    if (name === './kit') return stub('unpack')
    if (name === 'vscode-languageserver-textdocument') return stub('TextDocument')
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context)
  }
})

const [out, ...folders] = process.argv.slice(2)
const load = file => new Uint8Array(fs.readFileSync(file))
const sources = folder => fs.readdirSync(folder || '.').filter(name => name.endsWith('.dx'))
const {language} = await import(resolve('plugins/vscode/src/engine.ts'))
const standard = new Map(sources('std').filter(name => !name.endsWith('.test.dx'))
  .map(name => [`std/${name}`, load(`std/${name}`)]))
const editor = language({editor: load(`${out}/editor.wasm`), protocol: load(`${out}/protocol.wasm`), standard})
// Project discovery recognizes an absent manifest by this exact text.
const read = async file => fs.existsSync(file) ? {content: fs.readFileSync(file, 'utf8')} : {error: 'not found'}
const list = async folder => sources(folder)
const prepare = (entry, source) => editor.prepare(
  {entry, source, bundled: entry.startsWith('std/') && !entry.endsWith('.test.dx')}, read, list)

const counts = {checked: 0, skipped: 0, labels: 0, broken: 0}
for (const entry of folders.flatMap(folder => sources(folder).map(name => `${folder}/${name}`))) {
  const source = fs.readFileSync(entry, 'utf8')
  const before = await prepare(entry, source)
  if (before.problem()) { counts.skipped++; continue }
  const hints = before.argumentHints(0, source.length, false)
  let next = source
  for (const {start, insert} of hints.toReversed()) next = next.slice(0, start) + insert + next.slice(start)
  const problem = (await prepare(entry, next)).problem()
  counts.checked++
  counts.labels += hints.length
  if (problem) { counts.broken++; console.log(entry, JSON.stringify(problem)) }
}
console.log(counts)
```

Save it outside the checkout with an `.mjs` extension and run it from the checkout root with the output directory and folders such as `compiler std tests`.
Look at the skipped count first.
Fixtures that need another entry are skipped, but a whole folder should never be.

## List the queries that answer nothing

A query that finds no definition returns an empty answer, so a missing case looks like ordinary input.
Ask for the definition of every written name in the checkout and group the empty answers by the surrounding form.
Built-in forms and types account for most groups.
The rest showed that definitions and reference searches skipped trait names after `:derive`.

Compare features that should agree as well.
Wherever a parameter hint appears, label completion should offer the same name.
This showed that labels were ignored on calls to functions with an inferred result.
Count the answers first, because a sweep that never gets one also reports no disagreement.

Check that references agree with themselves.
Ask for references at a name, then ask again at each place in the answer and at the definition.
Every place should report the same definition, and the list should include the declaration when it uses the same spelling.
This found pair bindings split from their uses and property seeds that could not be renamed.
A label in record shorthand such as `{:x}` leads to the field, so its binding is an expected difference.
Write one small program for each language form as well, because rare forms seldom appear in a random sample of the checkout.

## Trust a difference only after checking the model

Count each outcome because a generator that never produces an accepted program cannot find a wrong rejection.
Group rejections by their full message and read an example of each before calling it expected.
A sweep of random generic types once filed a finite type under expanding recursion because the two messages looked alike.
Where an exact rule is short, such as a cycle that wraps a type parameter, have the generator predict each rejection.
Break the model on purpose and check that the comparison fails.
Break the code under test as well, with a separate build for each shortcut or check the sweep should cover.
If such a build still passes, put `(trap)` on the shortcut to see whether the generated programs reach it.
A sweep of edits in one editor session once matched on 200,000 answers without ever reusing a check.
Every generated file had an `impl`, and changing such a file requires a full check.
Look for these causes before reporting a defect:

- The sampled values miss a case.
  Include arrays longer than the longest pattern and values on both sides of each range.
- The reference has limits of its own.
  The C library applies a recurring time zone rule within one calendar year, so a change that crosses New Year differs from `std/tz-rule`.
  Expat hides namespace declarations and rejects encoding names it does not know.
- The program is outside the language.
  A bare `_` cannot appear inside `:or`.
