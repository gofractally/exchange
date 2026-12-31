# Pit review · test funds only

## What to try first

1. [Open two traders](http://127.0.0.1:4180/) in separate tabs. A public order either crosses an existing full-size offer at the limit or better or starts advertising. Confirm the live depth and the public fill on both sides.
2. [Enter Private](http://127.0.0.1:4180/#private/18-42). Give the seller a range and price once. Give the buyer a limit or a protected market order. Neither person has to read or approve a quote during its ten-second lifetime. Cancel during collection, then try a smaller eligible fill.
3. [Open Bitcoin Cash](http://127.0.0.1:4180/#wallet/bch). Send between two test wallets. Try the bridge, withdraw everything and trade directly against PSI. The wallet and the bridge have different balances. Verify a completed trade from the transaction history and relay screens.

The [walkthrough](README.md) has exact amounts and setup. All changes are on separate review branches. No installed services were upgraded.

## Code for review

| Review branch | What changed |
| --- | --- |
| [Chat](https://github.com/gofractally/chat/tree/codex/room-side-channels/side-channels) | Generic signed streams, host grants, quotas, parents, expiry, late join, relay and browser harness. Based on Claude’s public-room core. |
| [Exchange](https://github.com/gofractally/exchange/tree/codex/pit-markets/pit) | Pit, wallet orchestration, private proof binding, native markets and a serial test ledger. Existing Exchange app unchanged. |
| [Bitcoin](https://github.com/gofractally/bitcoin/tree/codex/native-wallets/native) | Companion DOGE, LTC and BCH wallet views, browser signing, backup, bridge and direct settlement using the BTC app's pinned libraries. |
| [Bitcoin relay](https://github.com/gofractally/btc-relay/tree/codex/native-relays/native) | Network-specific isolated Core nodes, selected headers, inclusion and depth checks, invalidation tests. |

## What “signed room format and validation” means

[Chat's line format](https://github.com/gofractally/chat/commit/d4b373b) describes what a sender signs and how its ID is derived. [Chat's judge](https://github.com/gofractally/chat/commit/aea7887) decides whether an incoming line qualifies for the room. The side-channel adapter calls the same Rust signing, ID, judge and expiry functions from Wasm. A room signature identifies a message author. Trading authority comes from separate wallet signatures over the intended terms. A room message alone cannot spend funds.

Each channel has its own domain, parents, member pacing, aggregate budget, expiry and history. All three shared streams carry raw [PSSZ](src/wire.js) data with a Chat-signed digest and core work. The fourth direct stream uses PSSZ with a wallet signature. WebRTC sends typed byte arrays and receives array buffers. The 960-byte limit applies to shared bodies. HTTP signaling and the test ledger API remain JSON. Private prices, sizes and proofs use direct connections. Chat scopes include room, owner, protocol, version and policy. No Pit concepts enter Chat. See the [requests for Claude](https://github.com/gofractally/chat/blob/codex/room-side-channels/side-channels/CORE-REQUESTS.md).

## Automatic behavior and cancellation

| Mode | User instruction | What can still be stopped |
| --- | --- | --- |
| Public | A full quantity and unit limit, or an exact live row | Withdraw stops refreshes. Already signed revisions can fill until their own 15-second expiry. The first execution consumes the order family. |
| Private maker | A side, amount, minimum fill and price | Cancel standing availability and unsigned negotiation. The wallet answers one request at a time for at most five minutes or one completed fill. |
| Private requester | A side, size, minimum fill and unit limit or protected total | Cancel during collection or verification. One eligible winner. The wallet signs only the selected exchange. A submitted trade cannot be recalled. |
| Native | A sell offer or a full-size buy instruction | Stop before the PSI lock is submitted. After that point the winning confirmed native spend decides payment or return. |

The private requester discloses size and side to at most eight available peers. It uses a separate ID per peer. A matching quote wins by best effective integer exchange rate after rounding, then larger size. Both wallets check openings and debit proofs. They sign the same plan, commitments, encrypted receive notes and proofs, including both balance revisions. The executor applies both changes together. It never needs a plaintext execution price or amounts for this path. A signed private quote can still fail on expiry or a balance change. No automatic fallback after signing.

The BTC demo uses test wallets managed by an isolated Bitcoin Core node. The three additional wallets sign locally. In the latter case a seller's signed, delayed return and the planned payment ID travel directly to the buyer before the PSI lock. The buyer and adapter check the return. The seller retains the actual signed payment in its browser until it observes the matching lock. A confirmed transaction and Merkle path are checked by the Bitcoin app’s Rust proof code. The proof has to refer to the promised output. A clock tick by itself never releases PSI.

## Tests run

- 255 Chat core tests, one Rust adapter test, eight channel tests and a three-context Chrome WebRTC relay test with two unrelated streams.
- 31 Pit Node tests, including Bitcoin Core regtest, offer replay, a changed recovery receipt, stale funding and failure to prove a spend. Ten separate Rust confidential compatibility tests.
- Live public order and better-price cross, private partial fill, reload, BTC payment and seller-offline recovery through the UI. Layout checks from 320 to 1,400 pixels. The separate sample fixture covers iframe embedding and paper-history recovery.
- Four simultaneous browser contexts exercised multiparty WebRTC. A later joiner recovered an advertisement. The requester rejected an out-of-limit quote, canceled a negotiation, selected the better of two eligible makers and settled a smaller fill. An observer received no private terms or private history through the room interfaces.
- Three native daemon regtests checked depth, invalidated blocks, wrong networks, sends, deposits, withdrawals, delayed returns and payments. The browser suite moved all bridge credit back out and traded on each network. The BCH seller also disappeared between preparing recovery and submitting the PSI lock. The buyer recovered PSI only after confirmed return. LTC encrypted backup was exported and opened.

## Review before any real value

1. **Psibase integration.** The in-memory test executor models a serial transaction. The test permissions and accounts do not call installed Supervisor, Vault, Tokens, account auth or live PSI. A production build needs the real user-controlled subaccount, session constraints, static claim checks and node-side dynamic validation, deduplication, a durable settlement log and restart recovery. This work did not alter Psibase or Claude's invite work.
2. **Relay trust.** The host checks SHA256d or scrypt work against the pinned regtest target on each payment block and its successor. It rejects AuxPoW. Full nodes select valid chains in the harness. There is no production DOGE, LTC or BCH consensus verifier on Psibase. Verify independent network selection and finality, including Dogecoin auxiliary work, Litecoin-specific consensus and applicable transaction formats, and BCH fork and difficulty rules. A wrong-network or stale proof is rejected locally. The prototype pauses on detected chain replacement instead of reconciling an accounting rollback.
3. **Recovery liveness.** Six blocks of delay and two confirmations are short test parameters. Independent watch services, fee changes, replacement and conflicting spends, delayed evidence, chain reorganizations, restart persistence and operational policy need review. The clock and evidence submitter run on the same disposable host. A blocked or unrecognized spend must leave PSI locked. An expired refund window is no guarantee of which spend will win.
4. **Funds and keys.** The native companion wallets are a P2PKH subset with six receive addresses, one-input direct trades, fixed test fees and tab-local seeds. An exported backup is encrypted. Live keys and private openings are test data in browser storage. The bridge uses node custody, separate from direct trades. It has no production threshold signing, durable reserve reconciliation or support for arbitrary external deposits. The existing Bitcoin wallet and bridge still need the new adapters connected through their installed UI, key broker, PQL and service schemas.
5. **Room scale and access.** The test host supplies membership and disposable keys over loopback. Live Pit uses up to 12 direct connections per browser and 32-event repair per peer. Quotas are local. The Wasm core mines and validates work at fixed test efforts of 1–3 bits, using local rotating challenges. Final-block integration and adaptive sender effort are pending. There is no production paid-room admission, anti-Sybil guarantee, globally agreed ordering, 500-person load test, long-term private reputation or seven-day verified archive. Private quotes keep amounts out of room history. Parties, timing and network metadata may still be observable.
6. **Limit choices.** A private request considers one winner in a 1.5-second collection period. It can fill less than requested if permitted. It does not split across makers. A market order always has a total protection proportional to the executed quantity. The public book supports a single refresh family per market and tab. The market catalog and 24-hour charts use sample data.

These are test results in a controlled environment. No mainnet transactions, real account permissions or production deployments were performed.
