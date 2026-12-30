# Build a guest and native host offline

[Documentation](../index.md#walkthroughs) · [Package transfers](package-updates.md#restore-from-another-project) · [Native providers](typed-errors.md#serve-the-same-client-from-c)

One Git pin supplies a dX command, two native providers and the generator that connects them.
The command creates a SQLite database and reads its header through a file mapping.
You can build both sides on a second machine without a registry checkout.

Use dX v0.31.0 or later for [`--unpack-tree`](../spec/dependencies.md#unpacking-a-package-with-its-siblings).
For the offline build, install Bash, wasm-tools 1.264.0, a C11 compiler, SQLite development files for version 3.37 or later and the [Wasmtime 48 C API](scripts.md#native-build-tools) with component and WASI support.
Set `WASMTIME_C_API` to the SDK directory containing `include` and `lib`.

## Fetch one revision

Start in an empty directory with Git available.
Select the [WASI host](https://github.com/dialect-x/pkg/tree/68fbfa94663e224eb826674e87e4748ace2de484b4a05596c40ad2e053a5e7a0/incubator/tooling/wasi-host) and record its sources.

```sh
mkdir client
cat > client/lib.dx <<'DX'
(library "client"
  (depend kit
    (git "https://github.com/dialect-x/pkg.git"
      "68fbfa94663e224eb826674e87e4748ace2de484b4a05596c40ad2e053a5e7a0"
      "incubator/tooling/wasi-host")))
DX
dx fetch --print-lock client > proposed.lock
dx fetch --locked --unpack-tree kit preview --candidate proposed.lock client
```

Inspect `proposed.lock` and the [preview](../spec/dependencies.md#unpacking-a-proposed-lock) under `preview/incubator/`.
Its SHA-256 should be `3c3cf0d7826364e78a8d649c7df7e4260c108be0d2b39500e1eaf7b7dcec4ad6`.
The root names one dependency, `kit`.
The lock lists `wasi-host`, `mapped-file`, `sqlite` and `wit-c` at the same commit.
It covers the [shared C sources](../spec/dependencies.md#sharing-source-files-with-other-tools), headers and shell script alongside the dX modules and WIT files.

Review the native sources and build script before accepting the lock.
You can try the [build commands](#run-the-command) in `preview/incubator/tooling/wasi-host` first.
Return to the project directory to accept the original bytes and prepare a transfer.

```sh
dx fetch --accept-lock proposed.lock client
cmp proposed.lock client/dx.lock
dx fetch --locked --export snapshots client
```

## Restore a workspace

Disconnect from the network or transfer `client/lib.dx`, `client/dx.lock` and `snapshots/` to the same relative locations on the build machine.
Leave the original project's `_build` directory behind.

```sh
mkdir build
cp client/lib.dx client/dx.lock build/
dx fetch --locked --from snapshots build
dx fetch --locked --unpack-tree kit source build
cd source/incubator/tooling/wasi-host
```

The first command after the copy verifies the snapshots against the lock.
The second copies the four packages into `source/` with their paths intact.
The dependency on `../wit-c` in [the manifest](https://github.com/dialect-x/pkg/blob/68fbfa94663e224eb826674e87e4748ace2de484b4a05596c40ad2e053a5e7a0/incubator/tooling/wasi-host/lib.dx) still points to the generator.
Use [`--unpack`](../spec/dependencies.md#unpacking-one-dependency) instead when you need just one package at the destination root.

## Run the command

Review `share/build-host.sh`, `share/host.c` and the providers in `../../io/mapped-file/share` and `../../vendor/sqlite/share` before building.
Unpacking never runs the script.
When you run it explicitly, the compiler, native code and guest inputs must be trusted.

```sh
dx deps --workspace ../../.. --wit --target app --write-adapters app
dx deps --workspace ../../.. --wit --target app --check-adapters app
dx build --workspace ../../.. --target app -o app.wasm
wasm-tools validate app.wasm
bash share/build-host.sh -o host sqlite mmap
./host app.wasm fresh.db
```

The guest adapters and C bindings use the same [WIT world](https://github.com/dialect-x/pkg/blob/68fbfa94663e224eb826674e87e4748ace2de484b4a05596c40ad2e053a5e7a0/incubator/tooling/wasi-host/wit/app.wit) and provider contracts.
The guest uses SQLite to insert 42 and closes the writer before checking the first 16 bytes through the mapping.
A successful invocation exits silently.
With the SQLite command line installed, `sqlite3 fresh.db 'SELECT x FROM t;'` prints `42`.

Repeating `./host app.wasm fresh.db` exits with status one because the table already exists.
Use a fresh filename for each successful run.
Rebuild the host with the target machine's toolchain when changing architectures.
