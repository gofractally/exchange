#!/bin/sh
set -eu
src=$(CDPATH='' cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -C "${TOKENS:?Pass the Tokens checkout}" archive 1e9867c1daddbf1550935366ef0d0c46b23324a1 tools/confidential/verify-range/proof | tar -C "$work" -x
cp "$src/ct.rs" "$work"
cat > "$work/Cargo.toml" <<'MANIFEST'
[package]
name="pit-ct"
version="0.1.0"
edition="2021"
[lib]
path="ct.rs"
crate-type=["cdylib"]
[dependencies]
commitment-proof={path="tools/confidential/verify-range/proof",features=["prover"]}
[profile.release]
opt-level="s"
lto=true
strip=true
panic="abort"
MANIFEST
cd "$work"
if [ -f "$src/ct.lock" ]; then cp "$src/ct.lock" Cargo.lock; else cargo generate-lockfile --offline; cp Cargo.lock "$src/ct.lock"; fi
cargo build --offline --locked --target wasm32-unknown-unknown --release
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/pit_ct.wasm" "$src/ct.wasm"
