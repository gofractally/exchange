#!/bin/sh
set -eu
: "${PSIBASE_SOURCE:?set PSIBASE_SOURCE to the pinned checkout including submodules}"
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
mkdir "$out/src"
cat >"$out/Cargo.toml" <<EOF
[package]
name = "pit-message-schema"
version = "0.1.0"
edition = "2021"
[dependencies]
psio = { path = "$PSIBASE_SOURCE/external/psio/rust/psio" }
psibase_client_plugin = { path = "$PSIBASE_SOURCE/rust/psibase_client_plugin" }
EOF
cp rust/pit-client/src/wire.rs "$out/src/wire.rs"
cat >"$out/src/main.rs" <<'EOF'
mod wire;
use psibase_client_plugin::message::Messages;
fn main(){ std::fs::write("site/message-schema",wire::Wire::published()).unwrap(); }
EOF
cargo run --offline --quiet --manifest-path "$out/Cargo.toml"
