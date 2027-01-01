# Pit relay priority and the cost of proof of work

This report covers the earlier single-offer build. See [the earlier batched release](pit-batches.md) or [the current admission policy and measurements](pit-admission.md).

**The relays put better prices first. The test machine did not sustain 100 finalized trades per second.** The review build uses signed, rate-limited messages. A separate three-bit mining experiment exposed a substantial cost at every receiver.

[Measurements and failure counts](pit-priority.json) · [Chat v4 protocol](https://github.com/gofractally/chat/blob/b9ebd82bd73a3293c6e07158a93328d2bd69f59d/side-channels/PUBLIC.md#local-queue-priority) · [Earlier tests](pit-pull.md)

## What changed

Chat parses batches as borrowed views and handles eight-byte inventory hints as unsigned 64-bit integers. A requested reply gets one owned snapshot after the peer, request, duplicate and queue checks. The host reuses those bytes for verification, retention and forwarding. The verifier writes input parts directly into WASM scratch. It still snapshots output across asynchronous verification and isolates app reads. Full IDs and signatures remain authoritative. The public v4 format is unchanged.

Chat offers an optional local scoring hook. [Pit](../psibase-pit/ui/priority.ts) reads provisional terms from the typed PSSZ body without a wallet round trip. Each relay compares a quote to the best active price on its own side. For a bid the score is bid divided by best bid. For an ask it is best ask divided by ask. Both tips tie, even when crossed or viewed in the opposite direction. Integer arithmetic preserves differences between large token amounts. Ties favor newer messages. The scorer updates as the book moves, entries leave retention and quotes reach their three-second cutoff.

The score affects announcement order, queue eviction, repair and requested replies. No score is transmitted. Peers without bodies can only use inventory order and local arrival time. The provisional view cannot authorize funds. A bad quote could win priority, so maker verification and on-chain checks remain necessary. Chat retains up to 512 lines for this policy. The displayed Pit book has a separate 200-order limit.

## Measured results

Each run scheduled 2,000 typed offers over 20 seconds. A designated taker had to receive the original bytes over WebRTC before automatically submitting a real test-chain fill. Finals include confirmations during drain. The last column divides finals by elapsed time from scheduled start through the last confirmation.

| Run | Published | Delivery | Delivery p95 | Submitted | Final by 20 s | Final total | Final/s through last |
|---|---:|---:|---:|---:|---:|---:|---:|
| Previous v4, one price | 1,842 | 77.94% | 3.90 s | 1,579 | 137 | 435 | 16.64 |
| Updated, one price | 1,824 | 74.06% | 4.14 s | 1,485 | 125 | 426 | 17.68 |
| Four levels, ranked | 2,000 | 90.17% | 7.31 s | 1,767 | 381 | 1,015 | 33.33 |
| Four levels, tied control | 2,000 | 72.34% | 8.40 s | 1,433 | 1,048 | 1,424 | 46.57 |
| Four levels, ranked repeat | 2,000 | 65.65% | 8.33 s | 1,302 | 614 | 977 | 32.59 |
| Four levels, ranked with three-bit work | 815 | 14.86% | 8.30 s | 341 | 96 | 217 | 7.16 |

The first and second rows use the original 1-for-1 fixture. The updated run lost 176 publication windows, 339 designated takers did not submit, 1,047 submissions expired and 12 timed out. A 7.36-second gap between follower block arrivals illustrates why delivery alone is an incomplete measure.

In the multi-price fixture, each maker gave ten units of one token for 10, 11, 12 or 13 of the other. Each level appeared 500 times. The tied control ran the same price calculation, then gave all scored messages equal priority. It exposed the effect of recency on local order. The first ranked run reached more recipients and produced more submissions, yet finalized fewer trades than the control. The ranked repeat saw lower coverage again. These runs on one machine do not establish a throughput gain. Several fixture accounts ran short of fuel. We replenished affected accounts between runs. Two, nine, eight and four resource failures respectively remain in the four multi-price results.

### Did the relays actually change order?

The instrumented driver inspected successfully sent batches. It compared successive distinct price levels within each side of the same inventory. Each comparison uses the actual fixture quantities, independently of the computed score. In the first ranked run, 245,350 batches with differing priorities contained relayed offers only. In 165,859 batches a higher-ranked first offer preceded a newer, lower-ranked offer.

| Run | Different-price comparisons | Worse price first |
|---|---:|---:|
| Ranked | 717,427 | 0 |
| Tied control | 1,258,053 | 644,615 |
| Ranked repeat | 569,749 | 0 |
| Ranked with work | 154,674 | 0 |

This measures local ordering within batches. It does not imply global ordering, earlier arrival on every route, or preferential settlement. In the first ranked test, 92.39% of possible receipts at the best level arrived versus 88.18% at the deepest level.

### Block sync

Both followers recorded matching block IDs for every height in each measured interval. The gap below is the difference between the two followers accepting a block during the span of confirmed fills. It includes one hop and follower processing. The idle window is eight seconds and supplies only a small sample.

| Run | Matching heights in full interval | Idle p95 | Fill interval p95 | Mean Chrome cores during issue |
|---|---:|---:|---:|---:|
| Previous v4 | 36 | 4 ms | 512 ms | 10.74 |
| Updated, one price | 31 | 3 ms | 447 ms | 10.86 |
| Ranked | 36 | 3 ms | 795 ms | 11.94 |
| Tied control | 37 | 2 ms | 442 ms | 10.97 |
| Ranked repeat | 36 | 2 ms | 424 ms | 10.38 |
| Ranked with work | 34 | 2 ms | 975 ms | 15.67 |

### Proof of work

The review policy allows one new line per session per second and a local channel budget of 100 lines per second with bounded bursts. Chat makes work optional. In the separate test the harness enabled the existing WASM work policy at three leading zero bits, matching the side-channel unit test. All three nodes supplied the same recent final block 32,813. The harness pinned it for this short experiment. There was no difficulty adjustment or production anchor rotation. Each publisher mined once per signed line. Receivers checked that proof. Inventory hints and requests carried no proof of their own.

Of 2,000 scheduled offers, 1,128 had no signed offer available at the scheduled time and 57 were too late to publish. All 815 that began mining published, 772 during the issue window. They resulted in 148,340 first receipts. The run shared compute between Chrome, nodes and the signing driver. Its losses include driver starvation and 14,065 stale drops. They cannot all be attributed to time spent mining.

A separate single-page Chrome measurement used 48 distinct 206-byte bodies, a warmed key and nine measured rounds of sequential verification. Median round time per verification rose from 0.067 ms to 1.883 ms with three-bit work. Mean signing time including mining rose from 0.34 ms to 19.38 ms. At 100 incoming lines per second that is about 188 ms of verification time per second per receiving browser. At 499 receivers, one broadcast could consume about 940 ms of aggregate receiver time. These are extrapolations of elapsed time, not CPU accounting. The current proof is expensive to check even once. Raising difficulty increases the sender's expected search cost while every recipient still pays for one check.

### Proposed next experiment with batched quotes

Keep Chat generic. Let Pit combine up to four price levels from one maker and market in a new version of its PSSZ offer payload. The current Pit policy allows 320 bytes and one public offer. The Chat side-channel ceiling is 960 bytes. Four of the 206-byte test offers plus 16 bytes of offsets fit in 840 bytes. Validate both the actual encoded byte length and count. A compatible rollout needs a new Pit protocol version. No batch decoder or adaptive mining policy has shipped.

A separate synthetic 840-byte body took 1.892 ms to verify with three-bit work, close to the 1.883 ms for a single 206-byte body. Four individual envelopes would take about 7.53 ms. That suggests roughly 75% less Chat verification time per level when four updates share a line. This measures the envelope only. It does not test parsing four orders, verify their maker signatures, or predict settlement throughput.

1. **Coalesce each trader's changes.** Keep only the latest update per level until the next send. Allow a small burst for fast repricing, then refill at one envelope per second. Never wait to fill a batch if a single update is ready and a send credit is available.
2. **Share the envelope and its work.** Keep a separate signed Pit authorization per executable level so the current fill action can use just that offer. Use distinct families for independent orders. Reserve for every level that can fill together. Use the same deduplication family and end for mutually exclusive alternatives. A refresh cannot retract an older, still valid signature.
3. **Keep the relay fair.** Group similar levels and expirations. Use one batch deadline no later than the earliest contained expiry. A single attractive price should not promote unbounded distant depth. Bound bytes, quotes and outstanding requests as well as envelopes. Keep peer limits on inventories and requests because those precede proof verification.
4. **Add hysteresis to admission.** As an initial experiment, raise the minimum effort one step after three consecutive one-second windows above 80% of a local verification budget. Lower it only after ten windows below 40%. Give excess traffic from an individual session a surcharge before raising the room floor. Keep hard local ceilings when peers can afford to mine. Sessions are replaceable and cannot establish unique people.
5. **Separate difficulty from channel identity first.** The current Chat scope includes the work setting. Changing that number independently splits the room. A future version could bind an allowed range and rules to one stable scope and judge actual work against a local threshold. Test relay reachability under differing thresholds before deployment. Prefer a proof with cheap verification or amortize work over a short, scoped allowance. Public work pricing and member-only quotas solve different admission problems.

### Codec measurement

On the same Chrome installation, a 10,326-byte v4 fixture held 32 announcements, 32 requests and 16 records with 560-byte line bodies. Across nine alternating rounds of 2,000 iterations, median parse time per frame fell from 9.15 to 1.40 microseconds. Packing a batch from retained records fell from 32.45 to 1.70 microseconds. This isolates the codec and excludes selection, ownership copies after parsing, verification, scheduling, SCTP and settlement. The [benchmark](https://github.com/gofractally/chat/blob/b9ebd82bd73a3293c6e07158a93328d2bd69f59d/side-channels/tests/inventory-bench.mjs) accepts the previous and updated side-channels directories.

## Test scope

All three local psinodes and ten Chrome processes ran on one Mac. Twenty pages hosted 25 independent WebRTC sessions each. A producer, relay and test follower served 50, 50 and 400 authenticated accounts. Each run began with a connected graph of 500 identities, 1,015 edges and 24 cross-node edges. The test follower embeds the Psibase node. XIntro used local sockets. Signed offers traveled over browser data channels. A test signer and shared disposable login credential replaced 500 interactive wallets. Each maker and Chat session had a distinct signing key. No external coin network participated.

The harness loaded the new Pit scoring and vendored Chat modules. It supplied the test market, clock and connection bindings in place of 500 rendered Home screens. The Pit service was unchanged. After the trials PSIDK performed a clean rebuild and deployed the updated app on the disposable chain. All three local domains served the exact same JavaScript as the SDK release. A final required a successful node reply, inclusion proof, unique transaction ID and both follower block IDs. Coverage uses all 998,000 possible first receipts per run, including missed publications. Percentiles include only deliveries. The single-price baseline is the previous review result. All subsequent rows use the new client.

Run `node --test tests/pit-priority.mjs tests/pit-validation.mjs` at the Exchange root. In Chat run `node --test side-channels/*.test.mjs` and the Chrome smoke check in `side-channels/rtc.cjs`. The local review kit contains per-order timing and both followers' block comparisons.
