# Pit • Trading on a deadline

**500 real WebRTC sessions across three local psinodes.** The 100/s live run finalized 698 of 2,000 scheduled trades. This setup could not sustain 100 trades per second through public gossip. The bottleneck came before submission. The 500 clients shared one Mac.

[Open the interactive report](pit-webcrypto.html) · [Measurements and per-second counts](pit-webcrypto.json) · [Chat code](https://github.com/gofractally/chat/tree/ec3da54a81dc2dd3e9ccf6d098f51db9f755717c/side-channels)

## Which work can be skipped?

1. Chat checks shape, permissions, room policy, duplicates and the available time before its native signature check. A known ID, unwanted repair, over-budget frame or expired line can be dropped early. Concurrent checks recheck eligibility after the asynchronous operation. A message admitted for relay still needs a valid Chat signature. The Chat author identifies a session.
2. Pit treats book depth as provisional. It parses canonical PSSZ, rejects the wrong chain, market and terms, and uses the Chat session in the provisional key. This keeps a different session from replacing an existing quote by reusing its claimed maker and order ID. A dishonest participant can still advertise misleading depth.
3. For a matching quantity and price, Pit checks the maker's signature and current authority. Cancellation, replacement or expiration while verification is pending stops local submission. A failed check removes that candidate and leaves the search active. The chain checks the actual signed offer and executes both transfers atomically.
4. Pit reserves three seconds before the earlier of the Chat and offer deadlines. Delayed delivery alone is never a reason to discard a still-useful order. Chat stops serving expired payloads and IDs on reads and repair and reclaims them on a timer. A transient stream allows up to eight incoming checks in flight and at most 32 pending notification IDs. These are local bounds. Previously transmitted packets cannot be recalled.

The maximum lifetime supported by the contract and client was extended from 15 to 60 seconds. The normal maker UI still signs for up to 14 seconds and refreshes. The reserve is a browser rule. The chain honors the signed expiry. Canceling an advertisement does not revoke an already distributed signature. A 45-second fixture offer was held for five seconds and finalized in block 29,600. A clock-controlled test admitted a 60-second message at age 30 seconds and removed it at age 57. Three seconds leaves room for submission but cannot guarantee inclusion.

## Trade results

| Offered load | Scheduled | Published | Submitted | Final | Copies delivered | Delivery p95 ms | Sync p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 10/s | 200 | 200 | 200 | 200 | 100.00% | 43.4 | 71 |
| 25/s | 500 | 499 | 482 | 482 | 96.72% | 6,657.2 | 167 |
| 100/s | 2,000 | 1,990 | 698 | 698 | 34.90% | 8,723.1 | 166 |
| 100/s · worker trial | 2,000 | 1,992 | 668 | 221 | 32.98% | 8,474.0 | 405 |
| 100/s · pre-signed | 800 | 776 | 215 | 212 | 26.77% | 5,962.5 | 178 |

At 10/s all 200 trades finalized in 21.51 seconds from the first scheduled offer. At 25/s the 482 confirmations took 27.11 seconds. The jump in p95 delivery time between those trials suggests a queue is already building at 25/s on this host.

Each live trial schedules 20 seconds of traffic, then allows time for pending submissions and finality. Copies delivered counts the first delivery at each other peer divided by scheduled orders × 499. The latency distribution includes only delivered copies. Missing deliveries are reflected in coverage. A final trade requires a unique transaction ID, final reply, verified inclusion proof and matching block IDs on both followers. The 100/s trial took 30.23 seconds from the start of publishing to its last confirmation. Of 1,990 published offers, 1,292 led to no timely submission by the designated taker. Node submission to final reply took 2,050 ms at p95 on successes.

The separate eight-second pre-signed trial uses 10 renderers and signs the entire batch before publishing begins. Later offers have less life left. Twenty reached the sender with less than four whole seconds, four publications were refused, and the node reported three transaction timeouts. The earlier WASM run of this test finalized 150 of 800 with a delivery p95 of 14,089 ms. Older and newer trials differ in deadline policy, delivery code and machine load. These cannot isolate the effect of the verifier. A historical control with pre-matched counterparties and no order broadcasts finalized 6,000 in a 60-second schedule.

## Threads and CPU

Sequential Chrome verification took 63.4 µs per native P-256 line versus 591.3 µs in WASM, a 9.33× speedup. This browser accepted the existing compressed P-256 keys. The local capability test did not support K-256 or secp256k1. Every session kept the existing signature format. The native route passed parity tests on 1,000 valid and 1,000 altered lines. Startup probes select the backend. A bad signature never triggers a retry in another backend.

With 16 checks in flight, 3,000 lines took 192.3 ms on the page, 217.5 ms in one worker and 63.4 ms in four workers. These are medians over six warmed rounds, including message copies. Workers received only public inputs. This measures parsing plus signature verification without networking. Browser environments may assign different CPU budgets to background pages.

The **live worker experiment** instead moved WASM preparation into two workers per renderer, 40 in total. The host kept its admission decisions, keys and native WebCrypto calls. This preserved the early rejection checks. It confirmed 221 trades versus 698 with the ordinary asynchronous host, with delivery p95 of 8,474.0 ms versus 8,723.1 ms. The workers recorded 55,124 busy frame drops. Of 668 submissions, 221 finalized, 327 returned transaction expiry errors, 111 returned the service's combined expiry or network error, and nine timed out. This trial was on the same private chain. The experimental pool is confined to the benchmark. The shipped code uses native asynchronous verification. A single pair of whole-network runs is insufficient to predict a speedup on separate devices. The local review kit includes the experimental worker code in the evidence ZIP.

| Offered load | Chrome cores | Driver and signer | Three psinodes | Stale frame drops | Matching blocks |
|---|---:|---:|---:|---:|---:|
| 10/s | 5.34 | 0.11 | 0.32 | 0 | 31 |
| 25/s | 9.48 | 0.20 | 0.52 | 15,245 | 34 |
| 100/s | 9.39 | 0.44 | 0.64 | 155,023 | 37 |
| 100/s · worker trial | 10.06 | 0.36 | 0.30 | 148,253 | 37 |
| 100/s · pre-signed | 5.70 | 0.09 | 0.43 | 62,166 | 28 |

CPU estimates use process CPU deltas divided by elapsed wall time. All live CPU windows here use the publishing interval. The pre-signed window includes eight seconds of drain time. See the sample bounds in the JSON. Stale counts include redundant copies. Sync is the difference between the two followers’ logged acceptance times for identical block IDs during the measured phase. It includes the final hop and block processing. There were no divergent IDs or missing blocks in these phases.

## Test scope

The disposable chain placed 50, 50 and 400 authenticated accounts at the producer and two successive followers. Chrome 159.0.8154.113 ran independent WebRTC sessions, with a separate Chat signing key per session, in 20 pages for live trials. The peers formed a connected component with 1,015 links, including 24 between sites. Signaling used XIntro over the local test sockets. Offers traveled on real binary DataChannels. This measures local loopback with shared CPU. Internet routing, NAT and distributed phones were not exercised.

The driver used real typed 206-byte offers for test assets 18 and 19. It generated 15-second offers using the chain head. It rounded the remaining time down to whole seconds for Chat and checked the payload deadline at the receiver and before requesting a signature. The designated recipient had to receive the exact original bytes. The driver replaced the interactive UI and 500 separate wallet installations with test signing infrastructure and a shared test login credential. Maker keys were distinct. Every successful trade ran the deployed service and two token transfers. This is a transport and settlement test. The browser selection test was separate.

Tests included 255 Chat core cases, 18 channel cases, a three-context WebRTC relay test, a selected-maker UI test and a clean SDK rebuild and deployment to the local chain. The SDK ZIP SHA-256 is `ae9e18fd1814b423536fdfdc4627be7f2056f94fd80eff24216c3fbe7d9f7dc6`.
