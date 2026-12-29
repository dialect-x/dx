# Choose provider builds before transferring files

[Documentation](../index.md#walkthroughs) · [Provider selection](../spec/providers.md#choosing-a-provider-build) · [Package policy](../spec/package-policy.md)

A warehouse builds a label printer for three Linux targets.
The packing station needs only the ARM64 build for glibc and the x86-64 build for musl.
Send three small inventories first, check both requests together and transfer the two chosen builds against the same source lock.

Use [dX v0.21.0](../../releases/v0.21.0.md) or later and Clang with the x86-64 and AArch64 targets.
Start in an empty directory and follow [Prepare the provider](../../releases/v0.19.0.md#prepare-the-provider) and [Record the warehouse build](../../releases/v0.19.0.md#record-the-warehouse-build) from the printer example.
Stop in `warehouse/office` after building `expected.wasm`.
Continue here in the same Bash shell.

## Offer three builds

Each build carries the portable Wasm files and a native object for a host application.
Clang only compiles the object, so the example needs no target libraries.
The object can have identical bytes for two targets when the function uses no C library calls.
Always choose the exact target and profile even when two digests match.

```bash
cat > ../stage/roll.c <<'C'
/* Reports the number of labels on a full roll. */
int dx_roll_capacity(void) { return 120; }
C
targets=(x86_64-unknown-linux-gnu x86_64-unknown-linux-musl aarch64-unknown-linux-gnu)
mkdir ../offers
for triple in "${targets[@]}"; do
  stage=../stage/$triple
  mkdir "$stage"
  cp ../stage/{core,roll}.wasm "$stage/"
  clang -target "$triple" -O2 -c ../stage/roll.c -o "$stage/roll.o"
  cat > "$stage/artifacts.json" <<JSON
{
  "format":"dx-artifacts-v1",
  "provider":{"target":"supply","triple":"$triple","profile":"release","id":"roll"},
  "files":[
    {"role":"core","path":"core.wasm"},
    {"role":"component","path":"roll.wasm"},
    {"role":"object","path":"roll.o"}
  ]
}
JSON
  build=(stock supply "$triple" release roll)
  dx build --workspace .. --publish-pinned-provider "${build[@]}" "$stage/artifacts.json"
  dx build --workspace .. --export-pinned-provider "${build[@]}" "../offers/$triple" --inventory-only
done
find ../offers -type f
```

You should see one `artifacts.json` per target.
The sender checked the actual published files in place.
The station can check each inventory against the locked provider declaration before it has those files.

## Select both builds

Transfer the guest source, the locked dependency and the offers.
The station starts with its own empty cache.

```bash
mkdir ../request
cp lib.dx dx.lock order.dx ../request/
dx fetch --workspace .. --locked --export ../request/sources
cp -R ../offers "$lab/station/"
mv ../request "$lab/station/"
cd "$lab/station/printer"
export DX_CACHE_DIR="$lab/station/cache"
cp ../request/{lib.dx,dx.lock,order.dx} .
dx fetch --workspace .. --locked --from ../request/sources
arm=aarch64-unknown-linux-gnu
musl=x86_64-unknown-linux-musl
dx deps --workspace .. --json --provider-variants stock supply roll \
  --select "$arm" release --select "$musl" release ../offers/*/artifacts.json > selected.json
cat selected.json
```

Read the two entries under `variants` in request order.
Check the Git pin, file roles, paths and digests and confirm that you trust the sender.
Keep the selected inventory files unchanged.
The [selection command](../spec/providers.md#choosing-a-provider-build) fails if either build is missing or ambiguous.
For example, a request for ARM64 with musl would find no match.

## Transfer the chosen builds

Once you accept the two entries, have the warehouse export those builds into fresh directories.
Pass the warehouse copy of each selected inventory to `--verify-inventory`.
If the publication changed since the offer, the export stops before copying the build files.
Move the warehouse aside so the station has access only to the transfer and its own files.

```bash
(
  cd "$lab/warehouse/office"
  export DX_CACHE_DIR="$lab/warehouse/cache"
  for triple in "$arm" "$musl"; do
    dx build --workspace .. --export-pinned-provider stock supply "$triple" release roll \
      "$lab/station/$triple" --verify-inventory "../offers/$triple/artifacts.json"
  done
)
mv "$lab/warehouse" "$lab/retired"
for triple in "$arm" "$musl"; do
  dx build --workspace .. --import-pinned-provider stock supply "$triple" release roll \
    "../$triple/artifacts.json" --verify-inventory "../offers/$triple/artifacts.json"
  dx deps --workspace .. --json --target counter --resolve linux-x86-64 component "${use[@]}" \
    --artifacts "$triple" release > "$triple.json"
done
cmp dx.lock ../request/dx.lock
```

Each import compares the delivery with the station's own copy of the selected inventory and checks the actual files.
A republished build with a different inventory needs a new review.
The last command confirms that both builds share the original source lock.

The two reports use the same `linux-x86-64` deployment from the printer example.
The [artifact triple](../spec/providers.md#locating-published-artifacts) selects a build independently of that deployment.
These checks neither link nor run the native objects.
Test each on its intended host before deployment.
