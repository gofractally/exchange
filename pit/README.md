# Pit · local trading floor

A working multi-user browser sandbox. **Only disposable test accounts, test coins and simulated PSI.** The public book travels over WebRTC. Private terms go directly to the chosen peers. Each wallet signs its own instructions. A loopback process models Psibase settlement. The existing Exchange order book is unchanged.

## Start with public and private markets

Run in `pit/` with Node 22 or newer.

```sh
npm test
npm start
```

Open [Pit](http://127.0.0.1:4180/) and choose **Open another trader**. Each new tab gets a separate test profile. The first tab and the second must be on the same local host. The node keeps sessions in memory. Keep it running. Reloading the same tab restores its wallet. Closing the tab can lose its keys. Shut down with Ctrl-C.

- **Public** — Open [harbor.btc / acme.usd](http://127.0.0.1:4180/#public/18-42) in both tabs. Enable trading. Deposit 0.1 harbor.btc for the seller and 4,000 acme.usd for the buyer. Sell 0.01 at 97,000. Click Buy on the live row or enter a matching full-size bid. A crossing order takes the best eligible full-size price when submitted. A resting signature stays executable for 15 seconds. The tab refreshes it for up to five minutes. Withdrawal stops refreshes and asks peers to remove the listing. Old signatures remain valid until expiry, with one fill across revisions.
- **Private** — Open [the private market](http://127.0.0.1:4180/#private/18-42) and open separate private test balances in both tabs. In one tab select Sell and **Stand ready to quote**. Set amount 0.004, minimum 0.001 and price 97,000. Start automatic quotes. In the other tab choose Buy and Market, enter 0.01, minimum 0.003 and maximum spend 980. A fill of 0.004 costs 388. The requester can alternatively enter a unit limit. A blank minimum requires the whole amount. No human response is expected during negotiation.
- **Search and flip** — Labels are issuer-qualified and may be missing. Search by name or numeric token ID. Flipping the display retains the market and chat. Reference charts are explicitly illustrative. The book and recent fills in the default session are live. The [old paper preview](SAMPLE.md) is separate at `/sample`.

The browser host permits same-origin embedding. For a separate Home host set `PIT_HOME_ORIGIN` to one exact HTTP(S) origin. No production Supervisor integration is required to exercise the test fixture.

## Binary WebRTC and work

The live build uses the [Pit PSSZ schemas](src/wire.js) for its three shared channels and its direct connection. The wallet signs typed offers and direct messages. The browser and test node use the same [PSIO JavaScript](https://github.com/gofractally/psio/tree/c9504032f069cdb49c6d6b7f6cf6a7add4a0413d/js) implementation. To reproduce the checked-in bundle set `PSIO` to that checkout and run `sh engines/build-psio.sh`. The loopback HTTP API, SDP/ICE signaling, other sandbox signing contexts, daemon RPC and browser storage still use JSON. The old paper fixture has its own separate protocol.

| WebRTC data | Binary body | Work asked in this sandbox |
| --- | --- | --- |
| Conversation | Market ID and text | 2 leading zero bits |
| Listings | Offer with wallet signature or advisory withdrawal | 3 bits |
| Presence | Optional market ID | 1 bit |
| Private | RFQs, proofs, approvals and native recovery | Direct peer limits only |

The Chat host signs each shared body digest with a disposable session identity. Its Wasm runs the core work finder on publication and the core judge on receipt and repair. The loopback ledger supplies shared random test anchors every two minutes. An installed host needs authenticated final blocks. Work is deliberately inexpensive and fixed per stream. Independent local pacing includes one listing per author per second and a channel target of 100 per second. There is no adaptive per-sender escalator or global rate agreement.

## Enable native markets

The extra tools are only needed for the regtests. The proof executable uses the Bitcoin app's Rust core at a pinned revision. Set `BITCOIN` to a checkout containing `d0e06b51e58b655cdf8302b5571b17a63e826e88`. A current Rust toolchain is required. Choose a locally built Bitcoin Core bitcoind for BTC. The alpha driver starts its own datadir and checks regtest. Never supply a live node URL or a wallet.

```sh
BITCOIN=/absolute/path/to/bitcoin sh engines/build-btc.sh
export PIT_BITCOIND=/absolute/path/to/bitcoin-core/build/bin/bitcoind
# Optional DOGE, LTC and BCH bundle. Docker with Linux arm64 support, Python 3 and curl.
export PIT_COINS="$(mktemp -d)"
python3 vendor/native/prepare.py "$PIT_COINS"
docker build --platform linux/arm64 -t pit-coins:1 - < vendor/native/Coins.Dockerfile
npm start
```

The optional flags work independently. The three extra daemons run with networking disabled inside one temporary Docker container. Archive digests and the executable digests are pinned in the [relay sources](vendor/native/SOURCE.md). Native markets are priced in test PSI. The names in the public token catalog, including harbor.btc and bridge.btc, denote separate sample tokens.

- **Bitcoin** — Choose [BTC](http://127.0.0.1:4180/#btc). Enable trading, funding the buyer with 1,500 test PSI. The test host supplies fresh disposable Bitcoin Core funds to the seller. Offer 0.01 at 50,000 or take the best matching full-size offer with Buy. Inspect Details under settlement.
- **Dogecoin, Litecoin and Bitcoin Cash** — Open a [DOGE wallet](http://127.0.0.1:4180/#wallet/doge), [LTC wallet](http://127.0.0.1:4180/#wallet/ltc) or [BCH wallet](http://127.0.0.1:4180/#wallet/bch) in both tabs. Get test coins in the seller's wallet. Use the wallet to send or receive, inspect headers and UTXOs, back up the test key or move funds in and out of the bridge. To trade, return to the same market in both tabs. Deposit test PSI for the buyer. Offer 0.1 from the seller's wallet. The trade spends a single confirmed output directly. Leave enough for a fee and any change. No bridge deposit is required.

## What runs automatically

The ticket is the instruction. First access and funding have their own permissions. The private requester contacts up to eight eligible peers, compares offers for 1.5 seconds and selects a single best effective rate within a ten-second window. It prefers a larger fill when rates tie. The price limit stays local. For market orders the maximum spend or minimum proceeds scales with the fill. Each wallet verifies the incoming payment and the other side’s proof before signing the exact exchange. The UI exposes cancellation while its signature is still withheld.

Native trades check the return before the PSI lock. The seller acts after observing a matching lock. The host advances the disposable chain, submits a delayed return if the payment is absent, then verifies the winning spend and two confirmations. A deadline alone never transfers PSI. The adapter checks the selected header and successor against fixed regtest work using SHA256d for BTC and BCH and scrypt for LTC and standalone DOGE. It rejects auxiliary headers. Core still selects the chain and enforces network consensus. [Review notes and limitations](REVIEW.md) cover the separate custody and verification assumptions.

## Reproduce the checks

```sh
# Run in pit/. The optional Bitcoin test runs when PIT_BITCOIND is set.
npm test
# In another shell with Playwright on the Node module path and Chrome installed
PIT_BTC_TEST=1 node tests/market-ui.cjs
node tests/network.cjs
node tests/native-ui.cjs
node tests/browser.cjs
```

The live browser suites expect a fresh sandbox with no other active traders. Set `PIT_URL` for a different loopback port. Omit `PIT_BTC_TEST` for the public and private UI cases alone. The third suite requires all three extra daemons. The fourth suite covers the historical paper fixture. The [confidential compatibility tests](confidential/README.md) and [seven-day history design](HISTORY.md) are separate. Rebuild the checked-in confidential Wasm with `TOKENS=/path/to/tokens sh engines/build-ct.sh` using a checkout containing `1e9867c1daddbf1550935366ef0d0c46b23324a1` and the Rust dependencies cached for offline use.
