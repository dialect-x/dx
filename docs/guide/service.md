# Typed service files

[Documentation](../index.md#walkthroughs) · [JSON-RPC and HTTP](rpc.md) · [Glossary](../glossary.md)

A service file exports `catalog` and `handle`.
The catalog describes each method and its named parameters.
The handler receives the method name and a checked JSON object of arguments.
You can use the same code from a shell, a JSON-RPC client, an MCP client or a local HTTP client.

## Start offline

Use dX v0.43.0 or later.
Copy the [greeting example](../../examples/catalog/greet.dx) into an empty directory.
The example includes the service libraries under `.deps/vendor`, so no fetch is needed.
Plain `dx test` runs the project's own tests.
In the dX checkout, use `./dx test --workspace examples/catalog/.deps examples/catalog/.deps/vendor` to test the complete libraries pinned in `examples/catalog/.deps/pins/dx.lock` separately.

```sh
dx example catalog demo
cd demo
dx test .
dx cli greet.dx --help
dx cli greet.dx greet --name Ada
# Hello, Ada!
dx cli greet.dx greet --name=Sam --loud
# HELLO, Sam!
```

Run the remaining examples from `demo`.
The CLI passes every argument after the file name to the service.
Use `dx cli greet.dx greet --help` for the fields of one method.

With the default compiler, repeated CLI and standard input calls can [reuse the compiled service](../spec/launcher.md#library-commands).
Each call runs a new instance with the current arguments and input.
Edit the greeting or one of its imports and run the same command to try the change.
A listener started with `--port` always builds for that invocation.

Run `dx deps --registry --affected . .` inside `demo` to see the [package that contains the service](../spec/dependencies.md#selecting-affected-packages).
Use `dx test --list --affected .deps/vendor/service/catalog.dx` to find the greeting test through its dependency on the catalog.

## Send messages over standard input

`dx jsonrpc` reads one [JSON-RPC](rpc.md) document per line.
A batch occupies one line and a notification has no reply.

```sh
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"greet","params":{"name":"Ada"}}' | dx jsonrpc greet.dx
# {"jsonrpc":"2.0","id":1,"result":"Hello, Ada!"}
```

For an MCP client, set the command to `dx` and the arguments to `mcp` followed by the absolute path of `greet.dx`.
The client and server exchange one message per line.
Keep the process running between [initialization](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) and tool calls.

```sh
dx mcp greet.dx <<'JSON'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"demo","version":"1"},"capabilities":{}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"greet","arguments":{"name":"Ada"}}}
JSON
```

The first reply advertises tools.
The next two describe `greet` and return the greeting as text.
A tool request before the handshake completes returns error `-32002` without calling the handler.

## Listen on loopback

Set up the [native build tools](scripts.md#native-build-tools) for the listener commands.
In one terminal, accept three connections.

```sh
dx rest --port 9000 --count 3 --timeout 30000 greet.dx
```

After the listener prints its address, send these requests in another terminal.

```sh
curl -sS http://127.0.0.1:9000/
curl -sS 'http://127.0.0.1:9000/greet?name=Ada&loud'
curl -sS -H 'Content-Type: application/json' -d '{"name":"Sam"}' http://127.0.0.1:9000/greet
```

`GET /` lists methods and their summaries.
`GET /METHOD` reads query parameters and `POST /METHOD` reads a JSON object.
Address the listener as `127.0.0.1` or `localhost`.
If a browser supplies an `Origin`, it must use HTTP on the same host and port.
These checks also apply to WebSocket upgrades.

A WebSocket client can connect to `ws://127.0.0.1:9000/` on a new listener, wait for the upgrade and send one JSON-RPC text message.
The server handles fragmented text and pings, sends any reply and closes the connection.

For raw TCP, run `dx jsonrpc --port 9000 greet.dx`.
Send one UTF-8 JSON-RPC object or batch on each connection.
The server replies as soon as the object or batch is complete.
Read through EOF for the full reply.

Both listeners grant only the selected port on `127.0.0.1`.
The defaults are one connection and 10,000 ms per accept and per exchange.
Set `--count` from 1 to 1,024 and `--timeout` from 1 to 30,000 ms before the file name.
A timed-out or disconnected peer consumes its connection slot.
See the [transport limits](../spec/network.md) for message sizes and timeouts.

## Write a service

Start with the copied [manifest](../../examples/catalog/lib.dx).
Use the [service package](https://github.com/dialect-x/pkg/tree/9582e7ce3faf824108a18794641198088bf8a405f615dc0a589a358f3d352943/incubator/protocol/service) under the local dependency name `protocol`.
The service module and its tests share that dependency.
Use `--workspace DIR` immediately after the command name when a service sits below its manifest or depends on a sibling library.
The launcher searches for the nearest library declaration up to and including `DIR`.
For example, if `lib.dx` declares `(source "src")`, run `dx cli --workspace . src/inbox/query.dx --help` from the project root.
This selects `inbox/query` even when `src/query.dx` also exists.
Imports inside the service still start at the declared source directory.
For a Git dependency, [fetch the pinned sources](library.md) before running the service.

- Export `catalog` with no arguments and a result of type `catalog/Catalog` from `protocol/catalog`.
- Export `handle` with a `text/T` method name, `json/T` parameters and a result of type `(result/T json/T call/Error)` from `protocol/call`.

The launcher compiles a temporary entry point without writing a module into the project.
Without `--workspace` or an adjacent `lib.dx`, the launcher copies the service file and bundled protocol libraries into a temporary directory.
Keep sibling imports in a project with a manifest.

## Use a Git dependency

The copied example works offline.
For a project that tracks the [published library](https://github.com/dialect-x/pkg/tree/9582e7ce3faf824108a18794641198088bf8a405f615dc0a589a358f3d352943/incubator/protocol/service) directly, create a second project from `demo`.
The first fetch needs Git and access to the repository.

```sh
mkdir ../pinned
cp greet.dx greet.test.dx ../pinned/
cd ../pinned
cat >lib.dx <<'DX'
(library "pinned-greeting"
  (depend protocol
    (git "https://github.com/dialect-x/pkg.git" "9582e7ce3faf824108a18794641198088bf8a405f615dc0a589a358f3d352943" "incubator/protocol/service")))
DX
dx fetch
dx fetch --locked
dx test .
dx cli greet.dx greet --name Ada
# Hello, Ada!
```

Commit `lib.dx` and `dx.lock` with the source.
On another machine run `dx fetch --locked` once before disconnecting.
Both the service library and its MCP dependency come from the recorded commit.
The four launchers use these local inputs without fetching packages.

## Inspect source from a client

For an example with several modules, open [Outline](https://github.com/dialect-x/app/blob/7e9c989cc44df70a9dcd16eeba7eb9bcb762f9cf07580e1e247b731ff86d4cfb/app/README.md#outline-as-a-service) in the applications repository.
Run these commands from that repository’s root.

```sh
dx cli --workspace . app/outline/api.dx symbols --source '(export/fn size [] i32/T 7)'
# {"symbols":[{"name":"size","line":1}]}
dx cli --workspace . app/outline/api.dx describe --help
```

In an MCP client, use `dx` as the command and `mcp --workspace . app/outline/api.dx` as its arguments from the same directory.
Call `describe` with `{"source":"(export/fn size [] i32/T 7)","name":"size"}`.
The `signature` field in `structuredContent` is `(fn size [] i32/T)`.
A client that reads only text receives the same object encoded as JSON.
The service reads the text you send and leaves the source on disk alone.
