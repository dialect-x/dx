# Packaging

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `./dx build FILE -o app.wasm` for portable WasmGC, or `--format wat` for WAT.
On Apple Silicon macOS, Linux x86-64 and Linux ARM64, `--format native` embeds the module and a static Wasmtime runtime in an executable.
The installed Linux amd64 hosts can package a file, a library command or piped source without Node.
Pass `-o FILE` for stdin and supply the grants to each build.
See the [native build tools](../../../../../docs/guide/scripts.md#native-build-tools).

When the SDK supports caching, the native host uses Wasmtime’s default compilation cache between launches.
Only compiled guest code is reused.
Each process creates a fresh guest and looks up the values of granted environment variables.
On macOS, Wasmtime uses the Library directory under an absolute `HOME`.
On Linux, both `XDG_CACHE_HOME` and `XDG_CONFIG_HOME` must point to absolute paths or be unset with an absolute `HOME`.
An unavailable cache or invalid configuration leaves the executable usable.
Set `DX_NATIVE_CACHE=0` at launch to skip the cache.
The guest sees this setting only with `--env DX_NATIVE_CACHE`.
