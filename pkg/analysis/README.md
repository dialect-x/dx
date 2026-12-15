# Checked local names

The analysis library reads [binding snapshots](../../.claude/skills/dx/references/commands.md#binding-snapshots) from the self-hosted dX compiler.
It has no compiler imports or host dependencies.
The [command](check.dx) reads a snapshot from standard input and reads the source from a directory you grant.

From the repository root, try a file with an unused name.

```sh
dir=$(mktemp -d)
printf '%s\n' '(fn first [(x i32/T) (y i32/T)] i32/T x)' > "$dir/example.dx"
./dx bindings "$dir/example.dx" | ./dx run --read-dir "$dir" pkg/analysis/check.dx example.dx
rm "$dir/example.dx"
rmdir "$dir"
```

The warning points to the second parameter.
The program being checked never runs.

```text
example.dx:22..23 warning [unused-local] No read of 'y' in this snapshot.
```

For a repository file, use a directory relative to the checkout.

```sh
./dx bindings tools/find-files.dx | ./dx run --read-dir tools pkg/analysis/check.dx find-files.dx
```

Warnings go to standard output and leave the exit status at zero.
Invalid input produces a diagnostic on standard error and a nonzero exit status.
An empty report of warnings means the rule found no unread names in the supplied facts.

## Reusing a snapshot

Import `binding` and `lint` through a [local library](../../.claude/skills/dx/references/language.md#local-libraries).
Pass the source text and compiler output to `binding/try-parse`.
It verifies the entry digest, exact identifier ranges, unique declarations and read targets.
Rows may arrive in any order.
IDs are meaningful only within a snapshot.

Pass the resulting value to `lint/unused` to get findings sorted by source offset.
Each finding carries a rule ID, severity, message and half-open UTF-16 span.
The rule includes function and lambda parameters, pattern variables and local names.
Captures count as reads and explicit discards named `_` are ignored.
An unread binding can still perform I/O or trap while evaluating its initializer.
The rule offers no deletion fix.

Use snapshots from a trusted compiler and regenerate them when dependencies change.
The digest covers the entry text only.
The reader cannot establish completeness or independently prove which of two shadowed names a use refers to.
The command opens only the caller-supplied file, never the path embedded in a report.
