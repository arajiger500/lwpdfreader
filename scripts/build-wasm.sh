#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# rustc embeds registry source paths in panic messages. Keep the checked-in
# binary independent of the build user's home, even when it contains spaces.
sep=$(printf '\037')
flags=${CARGO_ENCODED_RUSTFLAGS-$(printf '%s' "${RUSTFLAGS-}" | tr ' ' '\037')}
export CARGO_ENCODED_RUSTFLAGS="${flags:+$flags$sep}--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}/registry=/cargo/registry"
wasm-pack build core --target web --out-dir ../src/wasm --release -- --locked
rm -f src/wasm/.gitignore src/wasm/package.json src/wasm/README.md
