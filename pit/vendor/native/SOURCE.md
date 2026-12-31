# Source of the native regtest adapters

The [wallet, screen and bridge](https://github.com/gofractally/bitcoin/tree/07bf612b4c5c193a65b23157617478a3f4526276/native) and [relay with its isolated daemon runner](https://github.com/gofractally/btc-relay/tree/4c75bd247cc2d7d0b0f8cc39d93f27d42ee77926/native) are from separate review branches. Their licenses and the Bitcoin wallet's dependency notices are included here. The wallet and screen are bundled from the reviewed sources with that app’s committed web dependencies.

To reproduce, use clean checkouts at those revisions. Set `BITCOIN` and `RELAY` to absolute paths to the roots of the two repositories. Run in this directory.

```sh
cp "$RELAY"/native/{nodes.mjs,relay.mjs,driver.py,prepare.py,Coins.Dockerfile} .
cp "$RELAY"/LICENSE RELAY-LICENSE
cp "$BITCOIN"/native/bridge.mjs "$BITCOIN"/LICENSE "$BITCOIN"/site/DEPENDENCIES.txt .
npx --yes esbuild@0.28.2 "$BITCOIN"/native/wallet.mjs --bundle --platform=browser --format=esm --minify --outfile=wallet.mjs
npx --yes esbuild@0.28.2 "$BITCOIN"/native/screen.mjs --external:./wallet.mjs --bundle --platform=browser --format=esm --minify --outfile=screen.mjs
```
