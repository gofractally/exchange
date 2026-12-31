#!/bin/sh
# Point TOKENS and PSIO at the pinned source checkouts. No repo is written to.
set -eu
: "${TOKENS:?Set TOKENS to the confidential Tokens review checkout}"
: "${PSIO:?Set PSIO to the PSIO checkout}"
check_source() {
  test "$(git -C "$1" rev-parse HEAD)" = "$2" || { echo "Expected $2 at $1" >&2; exit 1; }
  git -C "$1" diff --quiet HEAD -- "$3" || { echo "Modified input $3" >&2; exit 1; }
}
check_source "$TOKENS" 1e9867c1daddbf1550935366ef0d0c46b23324a1 rust/confidential/ledger
check_source "$TOKENS" 1e9867c1daddbf1550935366ef0d0c46b23324a1 tools/confidential/verify-range/proof
check_source "$PSIO" c9504032f069cdb49c6d6b7f6cf6a7add4a0413d rust
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cp "$here/swap.rs" "$work/src/lib.rs"
cp "$here/amount.rs" "$work/src/amount.rs"
cp "$here/funds.rs" "$work/src/funds.rs"
git -C "$TOKENS" archive HEAD rust/confidential/ledger tools/confidential/verify-range/proof | tar -x -C "$work"
git -C "$PSIO" archive HEAD rust | tar -x -C "$work"
cat >"$work/Cargo.toml" <<'MANIFEST'
[workspace]
members = ["rust/confidential/ledger", "tools/confidential/verify-range/proof"]
exclude = ["rust/psio","rust/psio-macros","rust/psio-pql-macros","rust/psio-serde-json-stock"]
resolver = "2"

[workspace.package]
version = "0.29.0"
edition = "2021"

[workspace.dependencies]
psio = {path = "rust/psio"}
sha2 = "0.10"
serde = { version="1", features=["derive"] }
commitment-proof = {path="tools/confidential/verify-range/proof",features=["prover"]}

[package]
name="pit-ct-check"
version="0.1.0"
edition="2021"

[dev-dependencies]
commitment-proof.workspace=true
tokens-ct-ledger={path="rust/confidential/ledger"}
bulletproofs = {version="=5.0.0", default-features=false}
curve25519-dalek = {version="=4.1.3", default-features=false, features=["alloc","zeroize"]}
lox-zkp="=0.8.4"
zeroize="1"
sha2.workspace=true
MANIFEST
cp "$here/Cargo.lock" "$work/"
cd "$work"
cargo test --release -p pit-ct-check --locked "$@"
