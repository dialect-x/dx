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

## Trust a difference only after checking the model

Count each outcome because a generator that never produces an accepted program cannot find a wrong rejection.
Break the model on purpose and check that the comparison fails.
Look for these causes before reporting a defect:

- The sampled values miss a case.
  Include arrays longer than the longest pattern and values on both sides of each range.
- The reference has limits of its own.
  The C library applies a recurring time zone rule within one calendar year, so a change that crosses New Year differs from `std/tz-rule`.
  Expat hides namespace declarations and rejects encoding names it does not know.
- The program is outside the language.
  A bare `_` cannot appear inside `:or`.
