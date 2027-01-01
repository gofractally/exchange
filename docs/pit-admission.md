# Signed orders and reputation in public Pit

**All three 500-peer runs delivered every level to every other peer.** Each run scheduled 100 trades per second for 20 seconds. Every designated taker submitted its fill. The test host could not sustain 100 finalized transactions per second. Transaction expiry accounted for most of the remaining losses.

[Measurements](pit-admission.json) · [Chat admission API](https://github.com/gofractally/chat/blob/a9fa231979be1cb99691dc48da4fd777e81ded63/side-channels/PUBLIC.md#application-admission) · [Pit setup and rules](pit-psibase.md) · [Earlier proof-of-work measurements](pit-batches.md)

## The path of one batch

1. **Maker.** Sign each of one to four levels with the trading seat's authorized key. Each level has its own fill and deduplication key. Pit packs the original signed orders in one PSSZ list. The four-level test payload is 840 bytes.
2. **Transport.** Chat announces an eight-byte hint. A peer requests missing messages in bulk. The reply has the full 16-byte content ID and original payload. No Chat envelope signature, work proof, mining module or extra session authorization is needed. The discovery token only routes messages.
3. **Relay.** Chat checks the requested ID against the scope and payload. Pit reads bounded views, rejects stale or ineligible orders, resolves the named trading seat on its own node and verifies every level. Untrusted bytes cannot reserve a parent account's quota. Chat commits the authenticated identity, signed issue time and quota atomically after verification. Pit ranks admitted batches locally by proximity to the spread.
4. **Settlement.** The taker selects an individual offer. Pit checks current maker authority again and the node independently validates the signed order, deduplication and both exact token credits. Only a successful transaction records activity.

### Reputation policy

The new Pit table stores a parent ID, the latest active UTC day and a 32-bit day mask. These fields total 16 bytes before database overhead. Each parent is updated at most once per day, even across seats and markets. The mask ages on read and advances on the next qualifying fill. The new route returns the active-day count with the child's key and authorization sequence. This reveals activity. It stores no amounts, prices or counterparties in the reputation record. Older fills are not backfilled.

| Active days in the last 32 UTC days | Minimum interval per parent per local market stream |
|---|---:|
| 0 | 10 seconds |
| 1–2 | 3 seconds |
| 3–32 | 1 second |

Reputation limits publication frequency. It does not determine price priority, provide spending authority or prove that funds remain available. Multiple accounts can be controlled by one person. Each relay retains local limits, including a 100-batch-per-second ceiling and a three-second minimum remaining lifetime. Full stream teardown clears local admission state. Each browser caches seat profiles for up to ten seconds. A revocation can take that long to affect new relay decisions. On-chain fills use current authority.

## Measurements

| Run | Chrome pages | Delivery | Delivery p95 | Final by 20 s | Eventual final | Fills/s through last confirmation |
|---|---:|---:|---:|---:|---:|---:|
| First | 13 | 100% | 1.81 s | 744 | 1,326 | 55.66 |
| Repeat after refueling | 13 | 100% | 2.98 s | 191 | 800 | 33.03 |
| Fewer renderer pages | 10 | 100% | 2.70 s | 200 | 545 | 21.22 |

Each run used 500 distinct accounts and WebRTC peers in one connected graph, 25 four-level batches per second, 500 distinct makers and 2,000 designated fills. Every run recorded 998,000 remote level receipts, 250,000 accepted batches including the publisher copies, and 1,000,000 browser WebCrypto signature checks. There were zero duplicate deliveries, wrong offers or divergent observed block IDs. The 10-page run included 59 additional unsuccessful admission callbacks. Its full receipt count and verification count are unchanged. The 60-peer smoke test finalized 200 of 200 trades.

Delivery timing starts when the publisher browser attempts to publish. The final column uses the elapsed time from scheduled start through the last verified final confirmation. The first run lost 570 transactions to expiry, 103 to insufficient test resources and one to timeout. We replenished the test producer and the second half of the fixture accounts before repeating. The repeat recorded 1,200 expirations, with no resource failures. The ten-page run recorded 1,454 expirations and one timeout. We kept the same 15-second offers, three-second submission reserve and SDK default eight-second transaction lifetime relative to the signing head. Extending an order alone cannot extend a signed settlement transaction.

The [earlier work-enabled runs](pit-batches.md) delivered 77.54% and 51.96% of scheduled receipts in the two comparable 13-page tests. An earlier control using Chat signatures without work delivered 100% and finalized 1,987 trades. That control did not check all four maker signatures at every relay. These are historical comparisons on a shared host under varying load, including concurrent builds. They cannot isolate the cost of any single check.

## Block sync

| Run | Idle p95 | Fill blocks p95 | Fill blocks max | Matching heights | Live sampling gaps |
|---|---:|---:|---:|---:|---:|
| First | 3 ms | 487 ms | 554 ms | 37 | 0 |
| Repeat after refueling | 2 ms | 442 ms | 446 ms | 37 | 1 |
| Fewer renderer pages | 4 ms | 267 ms | 330 ms | 37 | 5 |

Gaps in milliseconds measure intermediate-to-far-follower acceptance of the same block. They do not measure end-to-end transaction latency. Polling sometimes missed a head while the machine was busy. Logs on both followers cover every height in the measured windows. Every counted final receipt included a verified inclusion proof, a unique transaction ID and a block ID matching both logs.

## Scope and checks

* A single development machine hosted a producing psinode, an intermediate psinode and the embedded Psibase follower fixture. The 50 / 50 / 400 peer split used native RoomLink, XIntro and XPeers plus real browser WebRTC. Peers shared 13 or 10 Chrome pages. The harness coalesced repeated profile requests for up to three seconds per site and used the real local service. The first run made 1,500 HTTP profile reads for 250,000 admissions. That count depends on the harness cache. Separate devices would each have their own cache.
* The harness used the production Chat transport and Pit verification and ranking logic, a fixture PSSZ encoder, disposable P-256 signers and real signed transactions submitted to the producer. Test assets were 18 and 19. Four levels gave ten atoms for 10, 11, 12 and 13, alternating direction between batches. The designated taker compared the received bytes to the intended signed level. One publication per maker tests delivery and verification at scale. It does not stress repeated rate violations by a single author.
* A separate on-chain probe showed both parent counts at zero after a rejected invalid signature, then at one after a successful fill and still one after a second fill the same day. All three nodes agreed. The two fills were confirmed in blocks 36,084 and 36,086. All 250,000 accepted batches in the repeat used the one-to-two active-day interval. The three-day threshold was tested locally without faking the chain clock.
* 37 Chat tests, a three-context Chrome relay test and 11 Pit tests passed. The app tests exercise real P-256 signatures and a controlled Vault callback. A Chrome UI check with Home and desk fixtures passed for the four-level ladder, exposure totals, duplicate prices, level removal, narrow layout and market switching. The full two-user Home and live Vault workflows were not run. The load test omits rendering 500 Home sessions. It covers public Tokens trades only. Confidential transfers and native BTC settlement remain outside the deployed build. See [the separate sandbox](../pit/README.md).
* The verified Pit archive SHA-256 is `33ad25f2220931719cb026ae96ab08feafb70ac40ad2ce6854a51889dc7500f1`. The deployed UI matched the built bytes on all three nodes. Deploy the new Pit service, plugin and UI together. Other Chat applications can continue using Chat-signed or worked messages.
