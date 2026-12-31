> Historical notes on the paper market at /sample. The default launch is now the live multi-wallet sandbox. See README.md.

# Pit · browser sandbox

This is an independent preview under `pit/`. The parent Exchange project and its on-chain order book are unchanged. From this directory, use Node 22 or newer.

```sh
npm test
npm start
```

Open [the sandbox](http://127.0.0.1:4180) in two tabs of one browser profile. Click **harbor.btc / acme.usd**, enable trading, grant both simulated permissions and approve a sample deposit. Leave the initial price and bid for 0.01 harbor.btc. Look for the **Peer** label in the second tab. Cancel from **My orders**. A bid crossing the best sample ask fills locally. Each tab can chat. Both tabs share a paper wallet. No install, wallet connection, real tokens or network fees are needed. Stop with Ctrl-C.

[The browser test](tests/browser.cjs) expects a running preview, Playwright on the Node module path and Chrome installed. Run `node tests/browser.cjs` from this folder. It uses a disposable browser context and puts screenshots in `screens/`.

## Markets inside Home

Home owns the navigation and account switcher. The preview fills the iframe and keeps orders and balances inside the workspace. By default the server permits same-origin embedding. To test a separate Home host, set `PIT_HOME_ORIGIN` to one exact origin, for example `PIT_HOME_ORIGIN=http://127.0.0.1:9401 npm start`. The browser test uses a 44 px parent dock fixture. No installed Home, wallet or chain is required.

Market samples follow the [Tokens client contract](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/rust/tokens-client-api/src/lib.rs#L216-L234). The plugin supplies the full label and precision. Two issuers can name their assets alike. Try `btc`, `mybank.usd-savings`, `alice.#7` or `#42`. The first label in a row is the base and the second is the quote. Prices use quote units per base unit. Counts are illustrative trades over 24 hours.

In this single-chain sandbox, balances and deposit approvals use numeric token IDs. Sorted IDs identify each market, watchlist entry, URL and room. Flipping keeps the room and changes the display direction. The 177-byte ad retains a short fixture code backed by the fixed sample catalog. A live network would need chain-scoped IDs on the wire. The preview uses new v2 storage and peer namespaces. Old symbol-based paper balances and approvals are left untouched and are not imported.

## Chat side channels and private trading floors

[An app-neutral room channel proposal](room-channels/README.md) defines shared Chat membership and transport with independent binary tangles, retention and work budgets. The [proposed interface](room-channels/channel.d.ts) contains no market concepts. The sandbox only demonstrates a separate local WebRTC path.

[Admission, private quote discovery and moderation](PRIVATE-FLOORS.md) describes a proposed alternative to the public sample book.

## Confidential settlement review

[Ten Rust compatibility tests, including private RFQ funds checks, and a proposed settlement flow](confidential/README.md) use the actual confidential Tokens ledger and VerifyRange proof crates. This is independent of the browser demo. The public volume history below belongs to the transparent profile only.

## Seven days of history

[Protocol, tradeoffs and recovery procedure](HISTORY.md). The browser test also creates a three-tab WebRTC lab. Two memory archives serve disjoint pages to a newcomer against a simulated final checkpoint. The lab uses a separate signaling namespace. The sample market does not claim a verified chain history.

## Scope for review

- [Wallet and ledger](src/ledger.js) uses integer units, staged permissions, simulated pin/follow, one local write for setup and funding, reservations and expiration. Storage is plain browser state. Everything here is a demonstration. The single best sample level does not deplete, one resting ad per market is supported, the chart depicts sample liquidity and peer ads are indicative. Pending authorization, transfers and settlement require the [separate production work](https://github.com/gofractally/psibase/tree/76645f0e7a45971113648dae4a9239cab78c6820/doc/proposals/programmable-subaccounts).
- [Rooms](src/rooms.js) uses WebRTC between up to eight local tabs. BroadcastChannel signals connections. Reliable text and unordered, zero-retransmit binary ads use separate data channels. No remote discovery, forwarding or persistent room history runs in the sandbox. `start(controller)` accepts a Chat-owned RoomController instead of local tabs. The adapter has a contract test. The shipped entry calls `start()` and cannot post to Chat. Production requires Chat to grant a scoped room interface and the user to join. Never expose its private plugin or service keys to an app.
- [Ads](src/channel.js) use a 177-byte demonstration format. Each contains a sandbox domain, market ID, revision, deadline, side, direction, integer amount and price, P-256 session public key, work nonce and signature. Work binds the price and the session. Unverified input cannot raise another session's penalty. A tab key proves continuity within its session only. These ads cannot authorize a payment. Actual quotes use the [separate signed statement and detached evidence](https://github.com/gofractally/psibase/blob/76645f0e7a45971113648dae4a9239cab78c6820/doc/proposals/programmable-subaccounts/PIT.md).
- [Experience](src/reputation.js) is an isolated, testable local projection. Its input must come from a verified settlement adapter. It ignores unused ads, timeouts and unresolved races. The sandbox supplies no real outcomes. There is no public trust score.

## Recovered dependencies

The three branches below preserve original development commits. They start from earlier published baselines and need a port review against current releases. The original development reports for a prior revision recorded 558 checks per browser. This preview does not rerun the entire historical stack.

| Project | Published base | Recovered tip | Changes to inspect |
|---|---|---|---|
| [Chat](https://github.com/gofractally/chat/tree/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4) | 71f6598 | 9669fc2 | Named rooms, membership, peer discovery, signed DAG, repair, work, reactions, typed transport |
| [Psibase](https://github.com/gofractally/psibase/tree/5b927fed883f885420b60fcc23f0860f35922849) | ce731a4 | 5b927fe | Supervisor, broker, Home authorizations, table and message formats, Vault and notifications |
| [PsiDE](https://github.com/gofractally/pside/tree/a672c1deae6e9feeff10c46e007c00cb87af579e) | 819c1a7 | a672c1d | Multi-device and multi-user test support, network splits, workers and permissions |

The [Chat Tangle design](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/TANGLE.md) describes the original PoWeR Play reservations and 30-second reports. This preview reuses its unmodified `room-miner.js` and `room-miner.wasm` from the development build at [a201f93](https://github.com/gofractally/chat/tree/a201f93b374ed36f5bd30fc5bb53cb496f62cf04). The worker sources are under `ui/src/rooms/work` and the Rust sources under `rust/powerplay-generator` and `rust/powerplay-miner`. See [license](Chat-LICENSE). The unit suite checks both files against the original handoff digests. The preview uses a sandbox seed and payload-specific challenge. It cannot spend a Chat reservation or produce a production receipt.

## Receiver budget

The scheduler has one queue per verified identity with the latest revision per market. It caps identities at 1,024, purges idle entries after 30 seconds, allows at most one release per identity per second and one release across the receiver each 10 ms. A burst increases only that verified identity's expected work from 64 up to 4,096, doubling per excess accepted revision and decaying over quiet seconds. One in-flight check per connection, a ten-per-second ingress ceiling per link, bounded sends and expiry limit application work. Dropped cancels can leave short-lived stale ads. The demo sender spaces ads and uses the baseline effort. Production peers need bounded threshold feedback and a way to retrieve fresh snapshots.

Simulated time gives each of 500 continuously active senders one turn in five seconds. Another 100 identities take 100 of the next 600 equal turns. These are scheduler tests, not network throughput measurements. At that load, refreshing every order every ten seconds costs 50 of the 100 slots per second before user edits. Conflate replacements by family. Consider publishing one bounded batch per maker. Reserve a separate execution lane for private quote replies. Do not compete with chat, backfill or user actions for the same queue.

For a public mesh, cap bytes and validation work before application parsing. Bind quotas to a certified parent and scope them across markets. Budget separately by relay, keep some ingress for newcomers and rotate routes. Raise the common threshold slowly only under sustained multi-source pressure. A boolean funds check helps screen an individual quote. The same funds can support many identities over time. Give scarce-resource weight only to independently verifiable, non-reusable allocations for the whole epoch. Never grant uncapped forwarding for historical fills, paid fees or a high balance. See [libp2p pubsub](https://libp2p.io/docs/pubsub/) and [fair queueing in RFC 8290](https://www.rfc-editor.org/rfc/rfc8290.html) for background.
