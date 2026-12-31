#!/bin/sh
set -eu
# Use the same PSIO checkout as the JS wire fixtures.
: "${PSIO:?Set PSIO to the gofractally/psio checkout}"
rev=c9504032f069cdb49c6d6b7f6cf6a7add4a0413d
test "$(git -C "$PSIO" rev-parse HEAD)" = "$rev"
git -C "$PSIO" diff --quiet HEAD -- js/src
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$PSIO/js"
echo 'export {record, variant, fixedBytes, boundedBytes, boundedUtf8, bool, optional, u32, u64} from "./src/index.ts"' |
 npx --yes esbuild@0.28.2 --bundle --format=esm --minify --target=es2022 --banner:js="// PSIO JavaScript MIT https://github.com/gofractally/psio/tree/$rev/js" --outfile="$here/vendor/psio.mjs"
