# Exchange

Buy and sell tokens, at the market's price or your own.

The project includes the matching service, order index and query service. Use a development chain and test assets for order placement and cancellation.

## Pit review build

[Run Pit in Home](docs/pit-psibase.md) with automatic discovery in public Chat rooms, signed WebRTC offers and two atomic Tokens transfers. Use [Home and local subscriptions](https://github.com/gofractally/psibase/blob/0304b6f03e2605ce9e15dbfc3c24bf6f6a4f553b/packages/local/XIntro/STREAMS.md) with the [ChatRoomLink local package](https://github.com/gofractally/chat/blob/b9ebd82bd73a3293c6e07158a93328d2bd69f59d/side-channels/PUBLIC.md) on each serving node. [Connect the public rooms](https://github.com/gofractally/chat/blob/b9ebd82bd73a3293c6e07158a93328d2bd69f59d/side-channels/FEDERATION.md) through XPeers to reach people using other domains. [Network diagrams and load measurements](docs/pit-network.html) cover the review setup. [Public gossip](docs/pit-large-rooms.md) uses at most eight direct neighbors per browser. The [500-peer WebRTC results](docs/pit-webrtc.json) include propagation and block timing. The [Pit SDK project](psibase-pit/) has its own service, plugin and UI. It uses development accounts and test tokens. The older `pit/` preview has a separate simulator.

[Maker signatures, reputation and the latest 500-peer measurements](docs/pit-admission.md) cover propagation and settlement. [Previous work benchmarks](docs/pit-batches.md) document the earlier Chat envelope. [Earlier single-offer tests](docs/pit-priority.md) cover relay decisions, buffer ownership and finality. The [earlier public inventory tests](docs/pit-pull.md) compare v4 pull with flooding.

[Native verification and 500-peer measurements](docs/pit-webcrypto.md) covers the three-second submission reserve, provisional depth and the limits of the single-host tests.

## Work in PsiDE

1. In **Open from GitHub**, choose **gofractally/exchange** on `main` or open this directory. Use the SDK version in [pside.lock](pside.lock).
2. Choose **Tests** → **Run all** or run `psidk test .` from this checkout. Both runners use [tests/suite.json](tests/suite.json) and local fixtures. Use `psidk test . --list` for exact names to pass to `--suite` or `--case`.
3. Review the pinned service interfaces in **Dependencies**. Build the web view and the Rust targets in [app.toml](app.toml) together. A successful build includes the service schemas, documentation, source snapshot and module digests.
4. Use a disposable development chain for integration tests. Review @ex and all its companion accounts in [network.json](network.json) before approving installation.

## Reproduce the build

Install the [PsiSDK](https://github.com/gofractally/psisdk) matching [pside.lock](pside.lock) and put `psidk` on your PATH. Choose a fresh output directory outside the checkout.

```sh
psidk deps check .
psidk build . --profile release --out ../exchange-build
psidk verify ../exchange-build
```

## Source and maintenance

* [API and service documentation](docs/API.md)
* [Browser development](tools/README.md)
* [Rust service and client sources](rust)
* [App Store listing](appstore/listing.md)

Make changes and run the tests in this repository. A platform release selects a reviewed commit and package digest independently of the latest development branch.

## Check the target network

Use the service schemas from the target [psinet](https://github.com/gofractally/psinet) build. Run both checks from the Exchange checkout before deployment.

```sh
psidk deps check . --source "$NETWORK_SCHEMAS"
psidk deps check providers --source "$NETWORK_SCHEMAS"
```

The main dependency lock covers Accounts, HTTP and Tokens. The [provider lock](providers/dependencies.lock) pins the network's Transact.currentBlock result because consensus claims changed since the SDK preview. Exchange reads only the block number and time for order sequencing and market data. The query service reads the same clock directly from the native status row. Install only the main Exchange build.
