#!/bin/sh
# Disposable loopback test only. Run from any directory. This builds a follower
# against the same Psibase checkout as the test producer, without editing it.
# Use PSINODE_RS_PREFIX from that build. The ordinary psinoder option parser,
# including the separate data directory, still applies. Never use a live chain.
set -eu
umask 077
: "${PSIBASE_SOURCE:?set this to the pinned Psibase source root}"
: "${PIT_FOLLOWER_OUT:?choose a new directory for the test executable}"
ps=$(cd "$PSIBASE_SOURCE" && pwd)
mkdir "$PIT_FOLLOWER_OUT"
cd "$PIT_FOLLOWER_OUT"
mkdir src
cat >Cargo.toml <<EOF
[package]
name="chat-test-follower"
version="0.1.0"
edition="2021"
[workspace]
[patch.crates-io.psibase-rust-workspace-hack]
path="$ps/rust/rust-workspace-hack"
[dependencies]
psinode={path="$ps/rust/node/psinode",features=["embedding"]}
log="0.4"
psibase={path="$ps/rust/psibase"}
psio={path="$ps/external/psio/rust/psio"}
[profile.dev]
debug=false
opt-level=1
EOF
cp "$ps/rust/node/Cargo.lock" Cargo.lock
sed -e 's/psinode::run::run(/psinode::run::run_embedded(/' -e 's/^                    subsystems,$/                    subsystems, psinode::run::Embedding{trust_producers_for_transaction_proofs:false,forward_to_producers:Some(forward())},/' "$ps/rust/node/psinode/src/main.rs" >src/main.rs
sed -n '/^pub fn transaction_of/,/^}/p' "$ps/rust/node/psibrowser/src/forward.rs" >>src/main.rs
cat >>src/main.rs <<'EOF'
use psibase::{Action, MethodNumber, SignedTransaction};
fn forward() -> psinode::run::Forwarder {
    let sock = std::env::var("TEST_UPSTREAM_SOCKET")
        .expect("supply the disposable pitnet.localhost producer's local socket");
    let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(64);
    std::thread::spawn(move || {
        use std::io::{Read, Write};
        for msg in rx {
            let Some(payload) = transaction_of(&msg) else {
                continue;
            };
            let Ok(mut s) = std::os::unix::net::UnixStream::connect(&sock) else {
                continue;
            };
            let _ = s.set_write_timeout(Some(std::time::Duration::from_secs(5)));
            let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(10)));
            let _ = write!(s, "POST /push_transaction HTTP/1.1\r\n\
                                Host: transact.pitnet.localhost\r\n\
                                Content-Type: application/octet-stream\r\n\
                                Accept: application/json\r\n\
                                Content-Length: {}\r\nConnection: close\r\n\r\n",
                               payload.len());
            let _ = s.write_all(&payload);
            let mut reply = Vec::new();
            let _ = s.take(1024 * 1024).read_to_end(&mut reply);
            if !reply.starts_with(b"HTTP/1.1 200 ") {
                eprintln!("upstream did not acknowledge submission");
            }
        }
    });
    psinode::run::Forwarder(std::sync::Arc::new(move |msg| {
        if tx.try_send(msg).is_err() {
            eprintln!("forwarding queue full");
        }
    }))
}
EOF

grep -q 'forward_to_producers:Some(forward())' src/main.rs || { echo "Unexpected psinode source" >&2; exit 1; }
rustfmt --edition 2021 src/main.rs
cargo build
echo "${CARGO_TARGET_DIR:-$PWD/target}/debug/chat-test-follower"
