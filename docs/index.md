# dX documentation

Start with the [quick start](../README.md#quick-start) to run a program or the [glossary](glossary.md) to look up a term and its implementation.
The [specification index](spec/index.md) links to implementation details, verification checks and open design work.
Every walkthrough, public skill page, specification topic, verification guide and benchmark guide is within two links of this index.
After moving a page or changing a heading, run the [local link checker](../support/README.md#checking-markdown-links) from the repository root.

## Read one section

Use the [section reader](../support/README.md#reading-one-markdown-section) from the repository root to list the headings on a page.
If you know a function name or acronym, `--contains` finds the heading above its definition or code example.
Search part of a title with `--search`, then pass its fragment to read the matching section.

```sh
./dx run support/section.dx --contains NFKC < docs/glossary.md
./dx run support/section.dx --search callback < docs/glossary.md
./dx run support/section.dx callback-row < docs/glossary.md
./dx run support/section.dx next-small-milestone < spec.md
```

## Walkthroughs

Run the commands from the repository root unless a guide specifies a different directory.

| Task | Starting point | More examples |
| --- | --- | --- |
| Set up dX | [Install the tools](guide/installation.md) | [Install the agent skill](guide/installation.md#install-the-dx-skill) · [Native build tools](guide/scripts.md#native-build-tools) |
| Set up an editor | [Install dX for VS Code](../plugins/vscode/README.md#install) | [Find a workspace package](../plugins/vscode/README.md#find-a-workspace-package) · [Navigate code](../plugins/vscode/README.md#navigate-code) · [Configure another LSP client](../plugins/vscode/README.md#use-another-lsp-client) |
| Write a command | [Create a named project](guide/cli.md#create-a-named-project) · [Start a command project](guide/cli.md#start-a-command-project) · [Run scripts](guide/scripts.md) · [Run project tasks](guide/scripts.md#run-project-tasks) | [Declare a CLI](guide/cli.md) · [Update files](guide/cli.md#read-and-update-files) |
| Check host calls | [Preview and confirm an order](guide/method-effects.md) | [Generic methods](spec/methods.md) · [Inspect the effects](guide/method-effects.md#inspect-a-call-and-its-permissions) |
| Work with data | [Filter streams](guide/filters.md) | [JSON Lines and CSV](guide/filters.md#stream-json-lines-and-csv) · [Build a session report offline](guide/session-report.md) · [Typed tables](guide/inspection.md#typed-tables-and-reports) |
| Play Dusk Ferry | [Copy and test the application](guide/installation.md#play-dusk-ferry) | [Build the page and replay a voyage](../examples/dusk/play.md) · [Browse the applications](https://github.com/dialect-x/app) |
| Build a service | [Typed service files](guide/service.md) · [JSON-RPC and HTTP](guide/rpc.md) | [Edit unsaved buffers](guide/rpc.md#query-and-edit-an-unsaved-buffer) · [Connect over TCP](guide/rpc.md#connect-over-tcp) · [Run a check for each change](guide/rpc.md#run-a-check-before-acknowledging) |
| Inspect a project | [Inspect source and data](guide/inspection.md) | [Find and edit code](guide/inspection.md#finding-and-editing-code) · [Add an import](guide/inspection.md#find-a-missing-import) · [Preview an unread name fix](guide/cli.md#preview-a-fix-for-an-unread-name) · [Test a module before saving it](guide/inspection.md#test-a-module-before-saving-it) · [Reuse a matched expression](../.claude/skills/dx/references/commands/rewrite.md) |
| Use libraries | [Try your first packages](guide/first-package.md) · [Review a Git package update](guide/package-updates.md) | [Browse a registry](spec/dependencies.md#discovering-packages) · [Pin a Git dependency](../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) · [Review and build a native host offline](guide/native-host.md) · [Package management study](spec/package-policy.md) |
| Publish a library | [One library with two public interfaces](guide/library.md) | [Pass one price between two interfaces](guide/shared-types.md) · [Pass a rectangle between dX and Rust](guide/record-exchange.md) · [Exchange typed errors with C](guide/typed-errors.md) · [Generate WIT from dX](spec/components.md#generating-wit-from-dx) · [Generate dX bindings from WIT](spec/components.md#generating-all-adapter-modules) |
| Build a component | [Build a WASI component](guide/component.md) | [Review a deployment offline](guide/deployment.md) · [Choose provider builds](guide/provider-builds.md) · [WASI examples](https://github.com/dialect-x/app/blob/main/app/README.md#count-lines-through-wasi) · [Component reference](spec/components.md) |
| Embed dX | [Build a Wasm module](guide/wasm.md) | [Text extension](guide/wasm.md#embed-a-text-extension) · [In-memory compiler](guide/embedding.md) |
| Verify the compiler | [Build and test the compiler](guide/compiler.md) | [Bootstrap from a seed](guide/compiler.md#bootstrap-the-standalone-compiler) · [Run focused tests](guide/compiler.md#run-focused-tests) |

## Write a program

| Task | Subject index | Useful topics |
| --- | --- | --- |
| Define functions and modules | [Language](../.claude/skills/dx/references/language.md) | [Arguments](../.claude/skills/dx/references/language/arguments.md), [namespaces](../.claude/skills/dx/references/language/namespaces.md) and [documentation comments](../.claude/skills/dx/references/language/syntax.md#documentation-comments) |
| Model data and behavior | [Types and patterns](../.claude/skills/dx/references/types.md) | [Records](../.claude/skills/dx/references/types/records.md), [matching](../.claude/skills/dx/references/types/match.md), [generics](../.claude/skills/dx/references/types/generic.md) and [traits](../.claude/skills/dx/references/types/traits.md) |
| Limit host access | [Effect contracts](../.claude/skills/dx/references/language.md#host-access-and-callback-contracts) | [Host bounds](../.claude/skills/dx/references/language/host-access.md), [callback rows](../.claude/skills/dx/references/language/helper-bounds.md) and [runtime grants](../.claude/skills/dx/references/commands/grants.md) |
| Choose an idiom | [Writing programs](../.claude/skills/dx/references/patterns.md) | [Errors](../.claude/skills/dx/references/types/propagation.md), [iterators](../.claude/skills/dx/references/standard-library/iterators.md) and [command programs](../.claude/skills/dx/references/patterns.md#command-programs) |
| Find a library operation | [Standard library](../.claude/skills/dx/references/standard-library.md) | [Arrays](../.claude/skills/dx/references/standard-library/arrays.md), [Unicode](../.claude/skills/dx/references/standard-library/unicode.md#unicode-normalization), [UTF-8](../.claude/skills/dx/references/standard-library/encoding.md#streaming-utf-8), [JSON](../.claude/skills/dx/references/standard-library/json.md) and [HTTP](../.claude/skills/dx/references/standard-library/http.md) |
| Work with numbers | [Numeric operations](../.claude/skills/dx/references/numerics.md) | [Scalars](../.claude/skills/dx/references/numerics/scalars.md) and [SIMD](../.claude/skills/dx/references/numerics/simd.md) |

## Build, test and inspect

- Follow the [editing workflow](../.claude/skills/dx/references/workflow.md) to check a change, [find a definition](../.claude/skills/dx/references/commands/types.md) and test an example.
- Use the [command index](../.claude/skills/dx/references/commands.md) for [CLI arguments](../.claude/skills/dx/references/commands/cli.md), [tests](../.claude/skills/dx/references/commands/tests.md), [structural queries](../.claude/skills/dx/references/commands/select.md), [patches](../.claude/skills/dx/references/commands/patch.md) and [packaging](../.claude/skills/dx/references/commands/packaging.md).
- Browse [offline examples](../examples/README.md), [standalone applications](https://github.com/dialect-x/app/blob/main/app/README.md) or [packages](https://github.com/dialect-x/pkg).
  Use the [checkout tools](../support/README.md) to [generate an API page](../support/README.md#generating-an-api-page) or [write a flow rule](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#writing-a-flow-rule).
- Use [Wasm interfaces](../.claude/skills/dx/references/wasm-interop.md) to [import host functions](../.claude/skills/dx/references/wasm-interop/imports.md), [call a typed callback](../.claude/skills/dx/references/wasm-interop/callbacks.md) or [build a component](../.claude/skills/dx/references/wasm-interop/components.md).
- Use the [Wasm reader](../.claude/skills/dx/references/wasm-reader.md) to [inspect code](../.claude/skills/dx/references/wasm-reader/bodies.md), [recover a function](../.claude/skills/dx/references/wasm-reader/functions.md) or [map a backtrace](../.claude/skills/dx/references/commands/wasm.md#looking-up-a-backtrace).

## Work on the compiler

Read the [current bootstrap](../spec.md#current-bootstrap) and [next milestone](../spec.md#next-small-milestone).
The [release roadmap](spec/milestones.md#release-roadmap) maps each version to its GitHub milestone, available downloads and planned features.
Use the [compiler stages table](../.claude/skills/dx-compiler/references/migration/stages.md) to find the first test for a change.
See [compiler verification](../verify/README.md) for effect models, library laws, WasmGC boundaries and conformance data.
Use the [benchmark index](../bench/README.md) to measure [edits](../bench/edits.md), [resident queries](../bench/queries.md), [builds](../bench/builds.md) and [binary size](../bench/size.md).

| Stage | Reference | Implementation |
| --- | --- | --- |
| Read forms and load dependencies | [Front end](../.claude/skills/dx-compiler/references/frontend.md) | [Reader](../std/reader.dx) and [source loader](../compiler/source.dx) |
| Resolve names and check signatures | [Compiler inspection](../.claude/skills/dx-compiler/references/lookup.md) | [Symbols](../compiler/symbol.dx) and [signatures](../compiler/signature.dx) |
| Infer types and check calls | [Type checking](../.claude/skills/dx-compiler/references/typing.md) | [Function bodies](../compiler/body.dx) and [inference](../compiler/inference.dx) |
| Track host effects | [Effect inference](../.claude/skills/dx-compiler/references/migration.md#check-effect-inference) | [Demand](../compiler/demand.dx), [effects](../compiler/effect.dx) and [verification models](../verify/models.md) |
| Emit WasmGC | [Backend](../.claude/skills/dx-compiler/references/backend.md) | [Layout](../compiler/layout.dx), [emitter](../compiler/emit.dx) and [binary writer](../compiler/binary.dx) |
| Debug an editor session | [Tooling](../.claude/skills/dx-compiler/references/tooling.md) | [Revisions](../compiler/revision.dx) and [positions](../compiler/position.dx) |
| Check a self-build | [Compiler testing](../.claude/skills/dx-compiler/references/migration.md) | [Command](../compiler/lookup.dx), [adapter](../compiler/adapter.dx) and [bootstrap checks](../tests/bootstrap.mjs) |

For agent workflows see [orchestration](../.claude/skills/orchestration/SKILL.md), [writing dX](../.claude/skills/dx/SKILL.md) and [developing the compiler](../.claude/skills/dx-compiler/SKILL.md).
