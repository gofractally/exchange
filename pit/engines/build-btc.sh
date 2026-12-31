#!/bin/sh
set -eu
src=$(CDPATH='' cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -C "${BITCOIN:?Pass the gofractally/bitcoin checkout}" archive d0e06b51e58b655cdf8302b5571b17a63e826e88 rust/Cargo.toml rust/Cargo.lock rust/btcbridge-core rust/signing-core | tar -C "$work" -x
cd "$work/rust"
mkdir -p btcbridge-core/src/bin
cp "$src/regtest.rs" btcbridge-core/src/bin/pit-proof.rs
cargo build --locked -p btcbridge-core --bin pit-proof
cp "${CARGO_TARGET_DIR:-target}/debug/pit-proof" "$src/pit-proof"
