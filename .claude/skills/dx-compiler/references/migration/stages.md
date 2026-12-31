# Compiler stages and first checks

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

A source checkout with a trusted `lib/dx.wasm` builds the current dX command on demand.
Start with the relevant stage.

For a regression test that imports compiler modules, apply just the test to an archive of the earlier revision and check the failure there.
`./dx test --compiler FILE.wasm` selects the command that builds the test.
The test itself exercises the compiler modules in its source tree.

When replacing a comparison against another compiler, give each case an explicit expected outcome and build the accepted cases.
Compare the test runners’ group lists before and after the change to catch missing coverage.

| Stage | Files under `compiler/` | First check |
| --- | --- | --- |
| Wasm sections, nominal markers, locals and literal data | `binary.dx`, `identity.dx`, `layout.dx` | `./dx test compiler/binary.test.dx` |
| Lowering, reachable calls and text helpers | `emit.dx`, `lookup.dx`, `text-op.dx` | `node tests/signatures.mjs --emit` |
| Checked call snapshots | `call-site.dx`, `body.dx`, `pipeline.dx` | `./dx calls tools/find-files.dx` and `tests/commands.sh type-query` |
| Checked binding snapshots | `binding.dx`, `demand.dx`, `pipeline.dx` | `./dx bindings tools/find-files.dx` and `tests/commands.sh type-query` |
| Position queries | `position.dx`, `symbol.dx`, `lookup.dx` | `./dx test compiler/position.test.dx` |
| Forms and spans | `std/reader.dx`, `range.dx`, `tools/span.dx` | `tests/commands.sh forms-emission range-values span-pages span-corpus` |
| Pinned libraries and snapshot verification | `lock.dx`, `manifest.dx`, `library.dx` | `./dx test compiler/lock.test.dx tests/sha256.test.dx` |
| Local library manifests and dependency reports | `std/manifest.dx`, `manifest-plan.dx`, `library.dx`, `lookup.dx` | `./dx test compiler/manifest.test.dx compiler/library.test.dx` |
| Files, imports, inline namespaces | `module.dx`, `source.dx`, `dependency.dx` | `./dx test compiler/source.test.dx` |
| Names and visibility | `symbol.dx`, `lookup.dx` | `./dx test compiler/symbol.test.dx` |
| Written types, alias expansion and equality | `signature.dx` | `./dx test compiler/signature.test.dx` |
| Checked declaration types | `declaration.dx`, `symbol.dx`, `signature.dx` | `./dx test compiler/signature.test.dx compiler/symbol.test.dx` |
| Function headers, defaults and labeled calls | `function.dx`, `default.dx`, `call.dx`, `body.dx` | `./dx test compiler/signature.test.dx compiler/body.test.dx` |
| Linear memory and host calls | `memory.dx`, `emit.dx`, `binary.dx` | `node tests/signatures.mjs --exports` |
| Continuations and native result vectors | `body.dx`, `layout.dx`, `emit.dx`, `binary.dx` | `node tests/signatures.mjs --continuations --quick` |
| Scalar and SIMD instructions | `body.dx`, `simd.dx`, `emit.dx` | `node tests/signatures.mjs --numeric --quick` |
| Host-access bounds | `function.dx`, `program.dx`, `effect.dx`, `demand.dx` | `./dx test compiler/program.test.dx compiler/position.test.dx` and [callback model](../../../../../verify/models.md) |
| Local function graph and host imports | `program.dx`, `lookup.dx`, `function.dx` | `./dx test compiler/program.test.dx` |
| Packed objects, trait views and inherited dispatch | `view.dx`, `lookup.dx`, `trait.dx` | `tests/run-wasm.sh trait-objects` |
| Generic bounds, inherited and derived traits | `signature.dx`, `symbol.dx`, `trait.dx`, `derive.dx` | `./dx test compiler/signature.test.dx compiler/body.test.dx` |
| Associated type constraints and dispatch | `signature.dx`, `trait.dx`, `inference.dx`, `body.dx`, `emit.dx` | `node tests/signatures.mjs --associated --quick` |
| Records, enums and spelling suggestions | `record.dx`, `variant.dx`, `default.dx`, `suggestion.dx` | `./dx test compiler/body.test.dx compiler/suggestion.test.dx` |
| Match bindings and exhaustiveness | `pattern.dx`, `match.dx`, `coverage.dx` | `./dx test compiler/coverage.test.dx compiler/diagnostic.test.dx compiler/body.test.dx` |
| Early exits and propagation | `propagation.dx`, `body.dx`, `emit.dx` | `./dx test --filter propagation compiler/body.test.dx` |
| Lambda inputs and delayed bindings | `callback.dx`, `body.dx` | `node tests/signatures.mjs --items` |
| Expressions, scope and generic calls | `body.dx`, `inference.dx`, `array-type.dx` | `./dx test compiler/body.test.dx` |
