# Exchange

Buy and sell tokens, at the market's price or your own.

The project includes the matching service, order index and query service. Use a fresh development chain and test assets for order placement and cancellation. The market clock, collateral and forced-cover logic require the updated client runtime. Read [the upgrade notes](docs/API.md#development-network) before considering an existing deployment.

## Work in PsiDE

1. In **Open from GitHub**, choose **gofractally/exchange** on `main` or open this directory. Use the SDK version in [pside.lock](pside.lock).
2. In **Tests**, run all cases, filter by suite, or rerun a single case. Tests are discovered from [tests/pside.json](tests/pside.json) in this checkout. They run in a browser with local fixtures.
3. Review the pinned service interfaces in **Dependencies**. Build the web view and the Rust targets in [pside.json](pside.json) together. A successful build includes the service schemas, documentation, source snapshot and module digests.
4. Use a disposable development chain for integration tests. Review @ex and all its companion accounts in [network.json](network.json) before approving installation.

## Reproduce the build

Set `PSIDE_SDK` to the directory containing the matching kit’s `pside.mjs`. Choose a fresh output directory outside the checkout.

```sh
node "$PSIDE_SDK/pside.mjs" deps check .
node "$PSIDE_SDK/pside.mjs" build . --out ../exchange-build
node "$PSIDE_SDK/pside.mjs" verify ../exchange-build
```

## Source and maintenance

* [API and service documentation](docs/API.md)
* [Browser development](tools/README.md)
* [Rust service and client sources](rust)
* [App Store listing](appstore/listing.md)

Make changes and run the tests in this repository. A platform release selects a reviewed commit and package digest independently of the latest development branch.

## Psibase workspace

This repository also supplies `packages/user/Ex` in Psibase. That package pins this checkout at `app/` and links the original workspace paths to their sources here. Commit app changes here first, then advance the Psibase pin.

[Workspace documentation](platform/README.md) uses paths relative to the Psibase package. Run workspace builds there with its Cargo, Yarn and PSIO dependencies. For the UI, prepare the page queries as part of the workspace build and run `yarn build` and `yarn test` in `packages/user/Ex/ui`. Files under `platform/` cover workspace adapters, tests and assets. TypeScript files specific to that environment use `.ts.in` or `.tsx.in` so PsiDE checks the standalone project separately. The workspace links expose their original TypeScript extensions.

The service, market model, plugin and browser page are shared. PsiDE ships prepared query modules and the workspace prepares queries through PSIO macros and the Vite plugin. Keep `platform/client-plugin/src/seam_*.rs`, `platform/cli-view/src/queries.rs` and `platform/ui/src/hooks-live.ts.in` consistent with their prepared equivalents. Both UI hosts must disable actions when the live market feed is unavailable.

The workspace includes the native stress harness, contract notes and browser walks. Run the additional offline build with `yarn mock` in the workspace UI directory.
