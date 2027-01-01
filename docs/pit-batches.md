# Pit offer batches and adaptive Chat work

This is the earlier proof-of-work release. See [application admission](pit-admission.md) for the current signed-order path and measurements.

**One work proof now carries up to four independently fillable levels.** The development setup did not sustain 100 finalized trades per second. We scheduled 25 four-level publications per second for 20 seconds. The fastest short-quote run with work enabled published all 2,000 levels. Only 648 fills reached finality in that run.

[Run data and failures](pit-batches.json) · [Chat policy](https://github.com/gofractally/chat/blob/621ef380d52e528375e6d828bcc930a9aa54da4f/side-channels/PUBLIC.md#local-proof-of-work) · [Using Pit](pit-psibase.md) · [Previous single-offer tests](pit-priority.md)

## What one message buys

1. A maker picks a side and one to four prices. Pit shows the combined token exposure because all four levels can fill. It signs a different family for each level. A refresh keeps the same family and order end.
2. The plugin constructs a canonical PSSZ list. A four-level test packet is 840 bytes. One Chat signature and block-anchored proof bind that whole list. A change to any level requires fresh work. Price, volume and market rules stay in Pit.
3. Chat announces 64-bit IDs and requests missing signed messages in bulk. Pit gives each local queue a priority based on the best level in a batch, then on average closeness to the spread. Chat checks its own envelope and admission policy. Displayed prices are provisional.
4. The taker selects a level within its limits. The exact original maker packet is verified for settlement. A single fill consumes only its own deduplication key and exchanges two token transfers. Neither the batch nor the other offers become chain orders. Stopping prevents new publications. Already published signatures can still fill before expiry.

## Local admission

All worked peers using the same topic, version and revision share the same scope. Ordinary public channels retain v4. Anchored streams use v5. Numeric difficulty stays local. A browser resolves a recent committed header through Pit on its own node. It checks the signed reference against that header, including on receipt from a different node.

Pit starts at one bit. Three consecutive one-second windows above 20 authenticated live envelopes per second add a bit up to four. Ten consecutive windows below 10 remove a bit down to one. The counters ignore invalid, duplicate and repaired messages. Existing packets carry advisory thresholds in three spare bits. A strict majority of fresh higher hints can raise outgoing effort by one bit within the cap. It cannot lower local admission. The one-second author interval, hard channel limit of 100 messages per second, queue bounds and three-second settlement reserve remain.

Each relay can accept a different subset. A signed batch cannot be re-mined by the relay. One bit is an experimental floor. Its effectiveness against a well-funded sender remains untested. Accepted message rate can stay low on an overloaded device, so the feedback loop may never increase difficulty there.

## 500 real WebRTC peers on three local Psibase nodes

| Run | Levels published | Coverage | Delivery p95 | Takers reached | Final by 20 s | Final total | Fills/s through last final |
|---|---:|---:|---:|---:|---:|---:|---:|
| Initial, 20 pages | 744 | 37.00% | 3.68 s | 740 | 91 | 216 | 8.90 |
| Adaptive, 13 pages | 2,000 | 77.54% | 7.86 s | 1,583 | 303 | 648 | 21.71 |
| Adaptive repeat, 13 pages | 1,940 | 51.96% | 7.94 s | 1,097 | 294 | 545 | 17.88 |
| Work off, 13 pages | 2,000 | 100.00% | 1.74 s | 2,000 | 1,705 | 1,987 | 84.63 |
| 30 s offers, 13 pages | 2,000 | 99.49% | 17.28 s | 1,981 | 157 | 549 | 14.15 |

Coverage uses all 998,000 possible first receipts, including levels the driver failed to publish. Delivery starts at the browser's publication attempt before mining. The p95 considers received levels only. Four levels in one batch share that delivery time. The final column divides confirmed fills by elapsed time from scheduled start through the last confirmation, including drain time. A burst in one block does not establish a sustained rate.

* The initial run shared 500 peers across 20 renderer pages. The driver missed 1,140 levels at the signer and another 116 were too late. We reduced the number of pages to 13 while retaining 500 independent peer identities, work checks and account sessions. The initial run and first 13-page run used the first deployment. After a small host change for reopening a stream and cancellation, the repeat and 30-second tests ran against the final deployment. The benchmark creates fresh sessions and never changes their configured floor. The control turns off only Chat work and its anchor lookup. It still signs, verifies, relays and settles.
* In the first 13-page run, 417 levels missed the chosen taker. The remaining failures were 779 transaction expirations, 153 rejections reported as “expired or wrong network”, one timeout and two resource failures. The repeat missed 60 levels at signing. Its lower delivery and finality show how much the one-machine results varied. The no-work run reached all 2,000 takers. Thirteen lacked test resources. Replenishment was partial because the disposable funding account hit its own resource limit.
* The separate 30-second test increases the signer lead from one to two seconds and allows 30 seconds of drain instead of 15. It retains the same three-second cutoff, adaptive settings and real node confirmation checks. The longer test reached 1,981 takers, but the node returned 1,399 transaction expirations. Extending a quote leaves the settlement transaction’s independent deadline in force. Longer offers alone did little for finality. The normal UI still uses up to 14 seconds per refresh. Short-quote load tests used 15-second signatures.
* In a 60-peer test at the same offered rate for nine seconds, 58 peers raised difficulty, 35 reached three bits and 58 decreases were recorded during the observation period. All 808 levels that reached the chosen taker finalized out of 900 scheduled. In the first 13-page 500-peer run only 13 peers reached two bits. None did on the repeat. At full replication, each of 25 envelopes per second must be checked by 500 peers. That adds up to 12,500 work checks per second on the test machine, even at the floor.

## Block sync

| Run | Idle p95 | Fill blocks p95 | Fill blocks max | Block IDs matched | Sampling gaps |
|---|---:|---:|---:|---:|---:|
| Initial, 20 pages | 2 ms | 3232 ms | 3763 ms | 37 | 4 |
| Adaptive, 13 pages | 2 ms | 476 ms | 1101 ms | 37 | 1 |
| Adaptive repeat, 13 pages | 3 ms | 799 ms | 907 ms | 37 | 1 |
| Work off, 13 pages | 2 ms | 480 ms | 507 ms | 37 | 0 |
| 30 s offers, 13 pages | 3 ms | 624 ms | 738 ms | 52 | 0 |

Each gap time is the difference between the intermediate node and the far follower accepting the same block. It excludes producer scheduling and client finality latency. Block IDs come from both logs for every height in the observed window. The driver sometimes skipped a head observation under load. Log comparisons cover those gaps. All recorded final receipts carried checked inclusion proofs, matched both nodes and had distinct transaction IDs. The runs had no divergent block IDs or mismatched offers.

## What the test covers

The same development machine hosted a producer, an intermediate psinode and a node running the embedded follower fixture. The 50 / 50 / 400 sessions used native discovery and WebRTC data channels. The test used real browser WebCrypto and the Chat WASM judge. Each maker offered four distinct prices in one direction. Each level had a separate predetermined taker. The test used assets 18 and 19, alternating direction, giving 10 atoms for 10, 11, 12 or 13. The driver checked the exact delivered packet before submitting a signed Pit fill. Transaction submissions went to the producer.

The driver connects the browser harness to each assigned local node's Unix socket for discovery and block queries. It uses the production Chat client, Pit ranking and batch views, a fixture encoder and Rust fixture signers. It omits the cost of rendering 500 order books, running 500 Home interfaces and manually approving transactions. These results characterize a shared machine under variable load. Process CPU samples are approximate and noisy during scheduler stalls. A useful next test would spread the same peers over several machines and record per-peer verification queue time.

Chat passed 34 JavaScript tests and its three-context Chrome relay test. Pit passed eight priority, batch, reference and validation checks. A separate Chrome check used Home and desk fixtures for add, remove, duplicate price, combined exposure, narrow layout and market change. The interactive two-user Home trade test was updated but was not run on this build.

The final SDK archive has SHA-256 `91310cc20144484286b0b738f3c9fcf9e262562c546795ba1cd33b989dc2b9a8`. The deployed UI matched the release bytes on all three nodes. The service, plugin and UI must ship together. The ordinary signed settlement action and node discovery service are unchanged.
