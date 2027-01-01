# Pit on Psibase

This is the review build in [psibase-pit](../psibase-pit/). Its SDK project is separate from the existing Exchange project and from the Node preview in `pit/`. The preview on port 4180 has its own traders and balances. Pit in Home uses the signed-in account and automatically discovers peers in the selected market. Only use disposable accounts on a development chain.

See [maker admission, reputation and 500-peer measurements](pit-admission.md) for this release, [earlier adaptive work results](pit-batches.md), [earlier single-offer results](pit-priority.md), [the public pull protocol](pit-pull.md) for v4 and [browser verification](pit-webcrypto.md) for the earlier flooding implementation. Earlier runs below document their own builds.

## Starting a session

1. Open Home on your development node. Sign in and enter `pit` under **Add an app** if it is missing. Open **pit**. The line above the book identifies the signed-in account.
2. Select the same two token IDs in each browser and choose **View**. The local review fixture uses #11 and #2. If a new account has pending test PSI, first open Tokens, accept the token and claim it. Deposit fields use the decimal amount displayed in Tokens. Trade amounts and withdrawals use integer atoms. Check both issuers and precisions in Tokens.
3. Choose **Enable trading** and an unused child number. Choose **This browser · P-256** on a fresh account. Enter a deposit and approve the request from Tokens. Leaving the amount empty allows setup without funding. On a node with the [Accounts update](https://github.com/gofractally/psibase/tree/codex/pit-trading-child/packages/system/Accounts/client-plugin), Accounts asks once before adding `newAccount`. Earlier clients can sign the one-time Accounts action shown under manual setup. The parent alone can create its child. The service and optional Tokens deposit are configured by the parent. Use **Check account** after a network change.
4. Pit joins the public Chat order channel automatically when you view a market. Home’s private message permissions stay unchanged. **This market** and **Lobby** switch the text feed. The order channel follows the pair of IDs regardless of which text feed you read. **Leave room** stops discovery, refreshes and WebRTC. Viewing the book does not require a deposit. To see another trader’s order, someone has to publish a live quote on a connected node.
5. To sell, select **Sell**, quantity and minimum total, then **Publish a firm offer**. On the other side choose **Buy**, the same quantity and an acceptable maximum total, then **Find match**. Pit searches for one exact size within the price limit. A user can stop the search up to submission. Stopping an advertisement leaves a short interval in which outstanding signatures can still be accepted. **Revoke all offers** invalidates that seat by advancing the child's `authSequence`.
6. Makers can choose **Add price level** up to three times. Enter a quantity and total for each distinct price. Check the combined amount offered. Each level can fill independently. Stop prevents further publication. Existing signatures remain valid until expiry.
7. A running producer is required. Keep the maker’s browser session open to refresh its offers. Always check the confirmed result in Tokens. A disconnect or a failed request does not establish whether a previously submitted transaction executed.

## Authority and protocol

The parent account's normal policy signs the transaction. The soft-linked `pit` service is the child account's decider. It never becomes the parent's decider. A maker authorizes a bounded offer using a P-256 key registered by the parent for the child, or Vault on networks with compatible Contacts signing roots. The browser generates its non-exportable device key in WebCrypto. The key lives in IndexedDB, scoped to the chain, child and authorization sequence. An origin with access to the device key can request signatures. If you lose browser data, use the parent to withdraw or revoke and enroll a new key. A maker may bind an offer to one counterparty and allow the counterparty to choose an amount at or above a minimum. Public offers are full-fill only. Both trading parties use children in this release.

**Trust boundary.** Anyone able to replace the Pit service can change what that service does as a child. The code is upgradeable. Do not rely on a hard code pin, guaranteed liquidity, or confidentiality. The browser uses a soft link. No arbitrary child call is exposed to the UI. A withdrawal is directed only to its parent. Revoke stops offers but does not remove the soft link. Withdraw funds before abandoning a seat.

- Public discussion uses Chat's app rooms, including `lobby` and a canonical market room. The discussion panel still refreshes text history every 6.5 seconds while visible. A public post can appear on chain. Never put orders or secrets in messages.
- The session uses a fresh routing identifier. Home multiplexes ChatRoomLink subscriptions over XIntro. Discovery carries bounded assignments and signaling. Chat advertises compact IDs over WebRTC and serves requested bodies. Pit uses [application admission](https://github.com/gofractally/chat/blob/a9fa231979be1cb99691dc48da4fd777e81ded63/side-channels/PUBLIC.md#application-admission). The original signed orders are the message. There is no signed Chat wrapper, work challenge or Chat judge module on this path. Public participants can learn network metadata.
- Each relay and publisher ranks provisional offers by distance to its own best bid or ask. The closest level determines the batch rank. Mean level score and then freshness break ties. The relay view reads PSSZ directly and covers retained offers, including ones outside the displayed depth. A session can advertise a price that cannot settle. Ranking has no authority to fill an order. The existing canonical parser, maker validation and on-chain checks still apply. No price or priority field is added to Chat.
- The public room key uses the smaller token ID followed by the larger. A trader connects to at most eight neighbors. Chat repairs recent gaps while a line is usable. Expired lines are excluded from all outgoing batches. Pit keeps at most 2,048 active levels for matching. It displays the best 200 on the selected side and coalesces redraws. Chat enforces a local ceiling of 100 live batches per second, in addition to the verified parent limits below.
- Orders major 3 uses a PSSZ `Vec<PublicOffer>` of one to four levels, up to 960 bytes. The orders must share author, child, authorization sequence, side, market, issuance time, expiration and order end. Families must be distinct. Relays validate eligibility, load the current trading seat and verify every signature before charging or forwarding. Device seats use WebCrypto P-256 and Vault seats use the plugin's current statement check. The fill path repeats maker and authorization checks on the selected level. The chain verifies it independently.
- `/trader/<parent>+<slot>` serves a 110-byte PSSZ tuple of child, authSequence, number of active days, mode, and 91 bytes of P-256 SPKI or zeroes for Vault. The browser accepts only a matching child and sequence from its own node. It coalesces concurrent reads, caches successful profiles for ten seconds, limits missing lookups and refuses unsupported signatures. Revocation can take up to the cache interval to affect new relay decisions. A displayed quote cannot establish current funds or execution rights.
- Reputation is a rolling 32-day count in `ActivityTable`, keyed by the parent. A successful atomic exchange sets today's UTC bit for both parents after checking the exact credits. Subsequent fills on the same day skip the write. A day with one fill and a day with many fills contribute equally. The record survives switching or removing trading seats. Only fills since deployment count. This record does not store quantities, counterparties or prices. It reveals activity and cannot establish a unique human or honest behavior.
- Each local market stream permits one new batch per parent every ten seconds with zero active days, every three seconds with one or two days and every second with three or more. Quotas and strictly increasing signed issue times span all relays and all of that parent's trading seats in that stream. A full stream restart loses this local state. Replays of filled orders are separately prevented on chain.
- `pit.fill` binds the chain, both token IDs, price, quantities, validity window, maker and optional taker, and current authorization sequence. The buyer pays the ceiling of `amount × want / give` using a 128-bit intermediate. The service and client accept signed lifetimes up to 60 seconds. This extends the previous 15-second maximum and requires deployment of the service as well as the UI. Pit still advertises for up to 15 seconds by default. The browser stops considering a quote when either the channel or the offer has three seconds left. This is a local reserve for submission. The chain uses the signed expiry. A short-lived quote uses one fixed `(end, maker, family)` across refreshes. An old signed price remains usable until its own deadline. Expired records are removed incrementally. A different end defines a different order.
- A single transaction checks the signature and records consumption, executes two `tokens.transfer` calls via `transact.runAs`, and requires all four resulting balance changes. A failure rolls back consumption and both transfers. No proof of reserved funds is implied by a signature.

## Build and deployment

This integration branch targets Psinet `claude/sdk-platform` at `f9d01576da13` with PSIDK `0.4.0-local.11` and plugin contract 6. The measurements in this document used the earlier development stack at Psibase `63bfd99c43c6` with PSIDK `0.4.0-local.9`. Use a matching node and broker for the chosen build.

Build from `psibase-pit/`. The repository root still builds `ex`. Each of the eight provider folders is pinned by content ID in `dependencies.lock`. Keep their mount points empty in the checkout. Psinet's `tools/app-deps.py` stages these packages from the listed commits with a populated Git mirror and the selected platform. For a standalone build, install the matching platform first and point `PIT_PROVIDERS` at a directory containing the provider folders named by those IDs.

```sh
cd psibase-pit
psidk deps fetch . --source "$PIT_PROVIDERS"
psidk deps check .
psidk build . --out "$RELEASE/pit" --zip "$RELEASE/Pit.zip" -j 2
psidk verify "$RELEASE/Pit.zip"
psidk deploy "$RELEASE/pit" --account pit -a "$PIT_NODE" --apply --psibase "$PSIBASE" --sign "$PIT_TEST_KEY"
```

Use a fresh output directory. Deployment requires the `pit` account on the selected development chain. The account must have enough test fuel to publish its folder. If the local CLI still resolves a prior action schema, register the identical server and schema using `psibase deploy pit "$RELEASE/pit/server/pit.wasm" "$RELEASE/pit/server/pit.schema.json" --register-proxy -a "$PIT_NODE" --sign "$PIT_TEST_KEY"` and verify the exposed actions. The Accounts client plugin has its own build and deployment under the Accounts app maintainer. It is outside the Pit package. No Transact, Accounts service or Tokens consensus change is required.

Install [ChatRoomLink](https://github.com/gofractally/chat/tree/a9fa231979be1cb99691dc48da4fd777e81ded63/side-channels) on the serving node. The review kit contains a folder named `roomlink` with an index and a local package. The operator installs it with `psibase install --local --package-source "$REVIEW/roomlink" ChatRoomLink -a "$PIT_NODE"`. It provides volatile room presence and WebRTC signaling only. Use ChatRoomLink 0.5.0 with [Home, XIntro, XPeers and XTimer](https://github.com/gofractally/psibase/tree/0304b6f03e2605ce9e15dbfc3c24bf6f6a4f553b/packages). Configure [both local policies](https://github.com/gofractally/chat/blob/a9fa231979be1cb99691dc48da4fd777e81ded63/side-channels/FEDERATION.md). The service needs the XPeers scheduler even on a single node. Ensure the service and test driver each have a sufficient file descriptor allowance. The local macOS fixture uses `ulimit -Sn 4096` in its service wrapper.

The local deployment uses the Accounts plugin from [214b740915](https://github.com/gofractally/psibase/commit/214b7409150e514dff5135980068f4be3cb378e5) and layers its child consent page over the existing compiled Accounts site. Rebuild Accounts from that source for a new deployment. You can also create the child manually, then let Pit configure and fund it.

To sync the vendored Chat modules, use `CHAT_SOURCE=/path/to/chat sh tools/sync-chat.sh` with the Chat review branch at `a9fa231979be1cb99691dc48da4fd777e81ded63`.

## Integration test

On an isolated, disposable `pitnet.localhost` fixture, set `PIT_TEST_SOCKET` to its Unix socket and run `node tools/chain.mjs`. For Psinet test fixtures with billing enabled, also set `PIT_TEST_FUEL` to the development PSI token ID. This test assumes the throwaway producer can sponsor new accounts. It creates accounts and issues two new test assets, leaving chain history and removing temporary signing keys. It checks actual Tokens balances and signature calls in transaction traces. The test uses external P-256 offer keys. It does not exercise browser Vault, media routing, or an external coin network.

## Browser test

[The Playwright check](../tests/pit-browser.mjs) exports `checkTrade(sellerPage, buyerPage)`. It is a fixture helper. Supply two Pages from different contexts on the disposable HTTPS node at `home.pitnet.localhost:9173`. Use throwaway accounts named `desk` followed by six lowercase hexadecimal digits. Enable trading using the browser key, fund the seller with at least 100 atoms of #11 and the buyer with 175 atoms of #2, configure the market and keep Home's default privacy settings. The helper opens Pit, waits for automatic WebRTC discovery and spends those test amounts. It first checks that a 173 bid is displayed while the 174 minimum waits. It replaces the bid with 175 and checks for the transaction receipt and the maker’s on-chain fill. Stopping an offer only ends refreshes, so the first quote can still be used until expiry. Keep this test isolated.

The local browser test with default privacy settings returned transaction `a282e0555d78867499c958739226280c42ba1f9a195222a964c51acb780d5fa1`. The other side reported the on-chain fill. A third account saw signed quotes before enabling trading. Flipping the pair inverted the displayed price and size. Switching to another pair excluded the original quotes. Leaving and rejoining restored the live book without a contact or individual invitation.

## Public rooms across psinodes

For the cross-node check use `checkFederatedTrade(sellerPage, buyerPage)`. One page must use `home.pitnet.localhost:9173` and the other `home.pitwest.localhost:9174`. The helper checks distinct contexts, the chain ID and block heights before the limit-order test. Use separate Psibase databases and connect their block peers. The nodes need their own ChatRoomLink installations, XIntro and working HTTPS for Home, Supervisor and browser workers. For fresh local signups provision XSignup and its own test inviter on each serving node. The two browser sessions use the same token IDs, with no manual contact or privacy changes.

For a disposable local test start the three nodes disconnected. Enable P2P and give the middle node the host pithub.localhost. With the local packages already installed, run the following once from the Exchange checkout. It enables roomlink on XIntro and XPeers on all three test nodes, replaces their test channel policies, connects the two P2P edges, checks negotiation and exits. The browsers can join afterward. There is no Chat sidecar or separate certificate provisioning step.

```sh
python3 tests/pit-links.py "$EAST_SOCKET" "$HUB_SOCKET" "$WEST_SOCKET"
```

The pinned standalone nonproducing psinoder synced blocks but a transaction sent to that follower expired. To exercise signups and settlement there we used the node library's `run_embedded` and `forward_to_producers` hooks with proof verification enabled. The test-only [build helper](../tests/pit-follower.sh) needs the full source checkout with submodules and the Rust toolchain. It builds outside the checkout. Set `PSIBASE_SOURCE` to that pinned source, `PIT_FOLLOWER_OUT` to a new directory, and run `sh tests/pit-follower.sh`. Start the resulting executable with `TEST_UPSTREAM_SOCKET="$EAST_SOCKET"` and the same package prefix and follower arguments as psinoder. It forwards only signed submissions to `transact.pitnet.localhost` over the producer’s Unix socket. This is a local test fixture. A real nonproducing node needs its own submission path. No forwarding hook is needed for Chat discovery.

### Bounded public gossip on the isolated test chain

See [WebRTC results](pit-webrtc.json), [the measured network diagram](pit-network.html) and [protocol limits](pit-large-rooms.md). Install ChatRoomLink 0.5.0 and update all public-room clients together. Public messages use a new scope and wire format. Existing generic XIntro and XPeers interfaces suffice.

Each of the two 500-peer trials formed 1,015 bidirectional WebRTC links. Forty-eight signed broadcasts per placement yielded 47,904 unique recipient deliveries in total. The 95th percentile was 45.4 ms with 400 peers on the follower and 43.9 ms with 400 on the producer. Block acceptance on the last hop measured 4 ms p95 for the clean control and 3 ms and 5 ms during broadcasts. These are single-host measurements. The first quiet interval overlapped deployment and was excluded.

Two full Pit browsers joined 498 Chrome observers in the same market. The seller required at least 174 units for 100. The 173 bid left the seller waiting. At 175 the trade settled automatically and the buyer confirmed the on-chain fill. All 498 observers received both signed quotes. From first WebRTC send to verified Chat delivery, p95 was 57.2 ms for the first quote and 46.3 ms for the second. The transaction was `3ef1dcdd0be841b4e0e02c7d1271fa6c81634363db235a134201ef35ee042a2e`. To repeat this check run the 498-peer observation mode documented by Chat, then call `checkGossipTrade` from `tests/pit-browser.mjs` with the two Pit pages.

### Earlier full-roster push tests

[Earlier discovery measurements](pit-push.json) cover two placements with 500 authenticated WebSockets. The load driver exercises introduction and signaling. Two Chrome sessions separately check WebRTC and the on-chain transaction. The old 512-member room view was removed in 0.5.0.

The end-to-end cross-node browser test settled `af378e4d3b45d263c87a69f983d53ba9cab00202b9814247ee1bec6989ca561f`. One party required a total of at least 174 units for 100. A bid at 173 left the seller waiting. A bid at 175 triggered the signed exchange. The selling browser reported submission and the buying browser observed the fill on chain.

During a third run, two Chrome sessions traded in m-2-11 while 498 independently authenticated sockets exchanged synthetic signaling in m-2-12. The first 399 load accounts used west, the other 99 used the producer. The trade settled as `49a96e5005cd8f6188ea90ee8d1ea284900a7abb9e11fe409be6a1c32a7ca5ed`. Both browsers reported two participants and one WebRTC link, and the other room delivered all 480 descriptions exactly once. The follower logs agreed across all 96 measured advances. Last-hop p95 in this run was 17 ms with just the browsers connected, 3 ms with the additional sockets idle and 5 ms during signaling.

Each timed discovery run used 500 individual login tickets, separate WebSockets and an isolated topic. An initial producer-heavy run exhausted the service's macOS soft file limit of 256 during admission. The rerun used 4,096. With 400 clients on the follower, the last-hop p95 was 8 ms quiet, 3 ms idle and 4 ms during signaling. With 400 on the producer the same measurements were 3, 2 and 14 ms. Both sets delivered 480 of 480 synthetic descriptions exactly once. Both idle periods had zero application data frames on the 500 sockets. The 20 ms block observer ran separately. No test measures 500 simultaneous ICE negotiations.

Use the Home site settings when deploying the UI, including the distinct policy for the opener. Uploading just the index as a normal application can block embedded app frames. In tests after upgrading a previously cached site, check that the service worker has activated the current Home build.

### Historical polling tests

[Routing diagrams and measurements](pit-network.html) and [raw observations](pit-network.json) include the preceding polling build. The transport runs in node-local services. Both Chrome sessions were signed in with independent development credentials. The seller required 174 for 100 units, rejected 173 and submitted at 175. The two-hop test ran again after restarting the intermediate node. The longer path ran after removing the short edge of the cycle.

| Path | Test transaction |
| --- | --- |
| East → hub → west | `3676febfb427ef71bc75127c03a4cb521f2f3719471ac4de73076fc9c33f5bd3` |
| Fresh negotiation after restart | `fbe84de64ed5c56a296633c0a0a39330ab3c1705fa0ae65399a6dc0acb8ec254` |
| East → hub → A → west, empty leaf B attached to A | `59684c69404e29eb39de661e7e57a6a07213d0dc238002c562b105624a9b278c` |

After the temporary load service was deactivated and the old RoomLink HTTP mapping removed, a further two-hop attempt discovered the peer and received the 175 offer, then reported `chain: transaction timed out`. The node logged one failure. A fresh run settled as `54f6d9ab461e690b086078a9cdf0af5e773053959f4764f464b96b19692db30b`. The cause of the timeout is unresolved. A quick reload can temporarily show both the old and the new session until leases expire.

## Limits of this build

The browser test uses the device signing path. Chat room reads returned an empty room on one device and the initial subscription on another sometimes stayed blank. Chat posting and the Vault signing path require compatible Contacts signing keys. No signing key came back from that directory on these fresh accounts, even with the platform key-roots service. Participants choose token IDs. Pit does not yet list every active market or provide managed group flood protection. The browser trades full sizes with one maker at a time.

Native BTC, LTC, BCH, DOGE, bridge claims and confidential trading have no live settlement route in this build. A successful local Tokens swap says nothing about those protocols.
