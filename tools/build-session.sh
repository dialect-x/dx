# Run from the repository root.
# Keep the same build for CLI and direct JS callers.
moon build src/cmd/check_session --target wasm-gc --release --quiet --output-json
