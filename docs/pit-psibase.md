# Pit on Psibase

This is the review build in [psibase-pit](../psibase-pit/). Its SDK project is separate from the existing Exchange project and from the Node preview in `pit/`. The preview on port 4180 has its own traders and balances. Pit in Home uses the signed-in account and requires two actual peers to see a market. Only use disposable accounts on a development chain.

## Starting a session

1. Open Home on your development node. Sign in and enter `pit` under **Add an app** if it is missing. Open **pit**. The line above the book identifies the signed-in account.
2. Select the same two token IDs in each browser and choose **View**. The local review fixture uses #11 and #2. If a new account has pending test PSI, first open Tokens, accept the token and claim it. Deposit fields use the decimal amount displayed in Tokens. Trade amounts and withdrawals use integer atoms. Check both issuers and precisions in Tokens.
3. Choose **Enable trading** and an unused child number. Choose **This browser · P-256** on a fresh account. Enter a deposit and approve the request from Tokens. Leaving the amount empty allows setup without funding. On a node with the [Accounts update](https://github.com/gofractally/psibase/tree/codex/pit-trading-child/packages/system/Accounts/client-plugin), Accounts asks once before adding `newAccount`. Earlier clients can sign the one-time Accounts action shown under manual setup. The parent alone can create its child. The service and optional Tokens deposit are configured by the parent. Use **Check account** after a network change.
4. Check Home → your account → Privacy → Individual accounts on both devices. If the other trader is outside your allowed contacts, select their primary name and allow **Messages and calls** just for them. Open Pit in both accounts. One person types the other’s primary name under **WebRTC** and selects **Connect**. The recipient selects **Connect with …** within 40 seconds. Look for **Connected by WebRTC** and **1 peer**. Home supplies introducer routing. An empty book and **0 peers** are expected at login. The discovery list consists of people in the conversation and known accounts. It does not cover offline liquidity.
5. To sell, select **Sell**, quantity and minimum total, then **Publish a firm offer**. On the other side choose **Buy**, the same quantity and an acceptable maximum total, then **Find match**. Pit searches for one exact size within the price limit. A user can stop the search up to submission. Stopping an advertisement leaves a short interval in which outstanding signatures can still be accepted. **Revoke all offers** invalidates that seat by advancing the child's `authSequence`.
6. A running producer and both browser sessions are required. Always check the confirmed result in Tokens. A disconnect or a failed request does not establish whether a previously submitted transaction executed.

## Authority and protocol

The parent account's normal policy signs the transaction. The soft-linked `pit` service is the child account's decider. It never becomes the parent's decider. A maker authorizes a bounded offer using a P-256 key registered by the parent for the child, or Vault on networks with compatible Contacts signing roots. The browser generates its non-exportable device key in WebCrypto. The key lives in IndexedDB, scoped to the chain, child and authorization sequence. An origin with access to the device key can request signatures. If you lose browser data, use the parent to withdraw or revoke and enroll a new key. A maker may bind an offer to one counterparty and allow the counterparty to choose an amount at or above a minimum. Public offers are full-fill only. Both trading parties use children in this release.

**Trust boundary.** Anyone able to replace the Pit service can change what that service does as a child. The code is upgradeable. Do not rely on a hard code pin, guaranteed liquidity, or confidentiality. The browser uses a soft link. No arbitrary child call is exposed to the UI. A withdrawal is directed only to its parent. Revoke stops offers but does not remove the soft link. Withdraw funds before abandoning a seat.

- Public discussion uses Chat's app rooms, including `lobby` and a canonical market room. A public post can appear on chain. Never put orders or secrets in messages.
- The binary `/message-schema` is generated from `rust/pit-client/src/wire.rs`. Introductions carry signed WebRTC session descriptions, the peer, a nonce and the direction. A direct relationship may reveal network metadata. Market packets use a PSSZ record of a typed offer and signature. No JSON order or text is embedded. The Home UI client has its own ABI for calling the typed plugin. The JSON in the test tool and setup panel is CLI input.
- Peers accept at most 16 links and a bounded set of fresh offers. A quote is checked before presentation and again before submission. Direct connections require working ICE routes. This release has no shared anti-spam work target, order persistence or global order book.
- `pit.fill` binds the chain, both token IDs, price, quantities, validity window, maker and optional taker, and current authorization sequence. The buyer pays the ceiling of `amount × want / give` using a 128-bit intermediate. A short-lived quote uses one fixed `(end, maker, family)` across refreshes. An old signed price remains usable until its own deadline. Expired records are removed incrementally. A different end defines a different order.
- A single transaction checks the signature and records consumption, executes two `tokens.transfer` calls via `transact.runAs`, and requires all four resulting balance changes. A failure rolls back consumption and both transfers. No proof of reserved funds is implied by a signature.

## Build and deployment

The tested pin is Psibase `63bfd99c43c6d39d95de3b43d87fa74569378be5` with a matching Psinet package set and PSIDK `0.4.0-local.9`. This is a pinned development build. Check the platform and tester handles against the included lock files before use. Extract the dependency folders into a separate directory if using the companion offline bundle. No keys or local node files are part of the bundle.

```sh
cd psibase-pit
psidk deps fetch . --source "$PIT_PROVIDERS"
psidk deps check .
psidk build . --out "$RELEASE/pit" --zip "$RELEASE/Pit.zip" -j 2
psidk verify "$RELEASE/Pit.zip"
psidk deploy "$RELEASE/pit" --account pit -a "$PIT_NODE" --apply --psibase "$PSIBASE" --sign "$PIT_TEST_KEY"
```

Use a fresh output directory. Deployment requires the `pit` account on the selected development chain. The account must have enough test fuel to publish its folder. If the local CLI still resolves a prior action schema, register the identical server and schema using `psibase deploy pit "$RELEASE/pit/server/pit.wasm" "$RELEASE/pit/server/pit.schema.json" --register-proxy -a "$PIT_NODE" --sign "$PIT_TEST_KEY"` and verify the exposed actions. The Accounts client plugin has its own build and deployment under the Accounts app maintainer. It is outside the Pit package. No Transact, Accounts service or Tokens consensus change is required.

Home needs a working XIntro installation for WebRTC introductions. The local fixture listed XIntro as installed but the ticket route returned 404 until the matching package was reinstalled. Check that the signed-in Home session receives a ticket and opens the introducer socket. Pit uses Home for introductions and sends orders on direct WebRTC data channels. This path does not join the earlier Chat Tangle prototype.

The local deployment uses the Accounts plugin from [214b740915](https://github.com/gofractally/psibase/commit/214b7409150e514dff5135980068f4be3cb378e5) and layers its child consent page over the existing compiled Accounts site. Rebuild Accounts from that source for a new deployment. You can also create the child manually, then let Pit configure and fund it.

Regenerate the introduction schema with `PSIBASE_SOURCE=/path/to/checkout sh tools/schema.sh`. This uses the pinned Psibase checkout including PSIO and a populated offline Cargo cache.

## Integration test

On an isolated, disposable `pitnet.localhost` fixture, set `PIT_TEST_SOCKET` to its Unix socket and run `node tools/chain.mjs`. For Psinet test fixtures with billing enabled, also set `PIT_TEST_FUEL` to the development PSI token ID. This test assumes the throwaway producer can sponsor new accounts. It creates accounts and issues two new test assets, leaving chain history and removing temporary signing keys. It checks actual Tokens balances and signature calls in transaction traces. The test uses external P-256 offer keys. It does not exercise browser Vault, media routing, or an external coin network.

## Browser test

[The Playwright check](../tests/pit-browser.mjs) exports `checkTrade(sellerPage, buyerPage)`. It is a fixture helper. Supply two Pages from different contexts on the disposable HTTPS node at `home.pitnet.localhost:9173`. Use throwaway accounts named `desk` followed by six lowercase hexadecimal digits. Enable trading using the browser key, fund the seller with at least 100 atoms of #11 and the buyer with 175 atoms of #2, configure both markets and grant the per-account Home permissions above. The helper opens Pit, connects by WebRTC and spends those test amounts. It first checks that a 173 bid is displayed while the 174 minimum waits. It replaces the bid with 175 and checks for the transaction receipt and the maker’s on-chain fill. Stopping an offer only ends refreshes, so the first quote can still be used until expiry. Keep this test isolated.

The review run returned `041c4a699a2d5a3d6bcec0ae528e07e895822307780bbc66e99ffc2bae9da30e` on the local fixture. The reverse direction, where a seller posts and a buyer takes, also settled. The command-line test separately checks all four balance changes and rollback.

## Limits of this build

The browser test uses the device signing path. Chat room reads returned an empty room on one device and the initial subscription on another sometimes stayed blank. Chat posting and the Vault signing path require compatible Contacts signing keys. No signing key came back from that directory on these fresh accounts, even with the platform key-roots service. There is no automatic directory of all active markets or managed group flood protection. The browser trades full sizes with one maker at a time.

Native BTC, LTC, BCH, DOGE, bridge claims and confidential trading have no live settlement route in this build. A successful local Tokens swap says nothing about those protocols.
