# Typed service files

[Documentation](../index.md#walkthroughs) · [JSON-RPC and HTTP](rpc.md) · [Glossary](../glossary.md)

A service file exports `catalog` and `handle`.
The catalog names each method, its summary and its named parameters.
The handler receives a method name and a JSON object of arguments.
The same file can then run as a CLI, JSON-RPC, MCP or HTTP service.

Copy the [greeting example](../../examples/catalog/greet.dx) with `./dx example catalog demo`, then fetch and run it.

```sh
./dx example catalog demo
cd demo
dx fetch --locked .
dx test .
dx cli greet.dx greet --name Ada
```

From the compiler checkout, run the same file in place.

```sh
./dx cli examples/catalog/greet.dx --help
./dx cli examples/catalog/greet.dx greet --name Ada
printf '%s\n' '{"jsonrpc":"2.0","method":"greet","params":{"name":"Ada"},"id":1}' | ./dx jsonrpc examples/catalog/greet.dx
printf '%s\n' \
  '{"jsonrpc":"2.0","method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"tester","version":"1"},"capabilities":{}},"id":1}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"greet","arguments":{"name":"Ada"}},"id":2}' \
  | ./dx mcp examples/catalog/greet.dx
```

`dx jsonrpc --port 9000 FILE.dx` replies when one JSON-RPC document is complete on a loopback connection.
`dx rest --port 9000 FILE.dx` maps `GET /` to the method list, `GET /METHOD` to query fields and `POST /METHOD` to a JSON body.
A valid WebSocket upgrade on that port accepts one JSON-RPC text message.
The launcher grants `--allow-listen` for the chosen port.

The [service package](https://github.com/dialect-x/pkg/tree/main/incubator/protocol/service) owns the catalog and the transport adapters.
The file owns the methods.
The launcher owns sockets, grants and timeouts.
