#!/bin/sh
# Sync the reviewed Chat sources into a self-contained SDK project.
set -eu
: "${CHAT_SOURCE:?point CHAT_SOURCE at the Chat checkout}"
sc="$(cd "$CHAT_SOURCE/side-channels" && pwd)"
cd "$(dirname "$0")/.."
mkdir -p ui/chat
for module in codec host public webrtc pull work; do
  sed "s/\\.mjs'/'/g" "$sc/$module.mjs" >"ui/chat/$module.ts"
done
cp "$sc/discovery/rust/roomlink/src/wire.rs" rust/pit-client/src/discovery.rs
# The SDK site only accepts a fixed list of assets. Package the original
# WebAssembly module with the view. This is a build artifact, never a quote.
node - "$sc/judge.wasm" <<'NODE'
const fs = require('node:fs')
const data = fs.readFileSync(process.argv[2]).toString('base64')
fs.writeFileSync('ui/chat/module.ts', "// Generated from Chat side-channels/judge.wasm by tools/sync-chat.sh\nexport default function load(){ return WebAssembly.compile(Uint8Array.from(atob('"+data+"'), c=>c.charCodeAt(0))) }\n")
NODE
