# Pit · Public inventory and settlement

**Recommendation** — Keep compact announcements for review. The same 500-session layout delivered 2.23 times as many copies with 65.7% fewer WebRTC sends. Finalized trades fell from 698 to 435. This implementation did not sustain 100 trades per second on the shared test machine.

[Interactive comparison](pit-pull.html) · [Per-second measurements](pit-pull.json) · [Chat wire format](https://github.com/gofractally/chat/blob/442b13839162219bfdadf30dba84cf04343ad218/side-channels/PUBLIC.md#public-data-channel-v4)

## What changed

A public browser now advertises 64-bit prefixes of verified Chat line IDs. A receiver asks one neighbor for missing lines and retains alternate sources. The sender releases a body only after a matching request. Full IDs are used for bounded repair, and the decoded line must match the full ID in the reply. Prefixes are untrusted hints. A collision can delay propagation until repair. The room host still verifies the original key, signature, scope, expiry and rate limits.

Each neighbor has bounded queues for announcements and replies. The newest eligible lines go first. The sender stops feeding a slow link before its WebRTC queue would exceed 24 KiB and resumes at the 8 KiB low-water event. Bytes already accepted by WebRTC cannot be recalled. Quiet traffic coalesces for 5 ms. Sustained traffic can combine several offers, requests and responses in one frame every 145 ms per neighbor. A fresh advertisement need not wait for a periodic repair.

**Deploy compatible public browser clients together.** The public scope changed from v3 to v4. The ChatRoomLink service, XIntro, XPeers, the Pit settlement contract and the supervisor were unchanged. The three-second reserve still uses remaining lifetime. Maker verification still occurs when a provisional quote matches.

## Comparable runs

| Trial | Published | Delivery | Delivery p95 ms | Submitted | Final | Sync p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| Flood · 20 pages | 1,990 | 34.90% | 8,723.1 | 698 | 698 | 166 |
| Pull · 20 pages | 1,842 | 77.94% | 3,903.6 | 1,579 | 435 | 512 |
| Pull · 6 pages | 2,000 | 73.87% | 5,506.0 | 1,508 | 399 | 247 |
| Flood · 25/s | 499 | 96.72% | 6,657.2 | 482 | 482 | 167 |
| Pull · 25/s | 500 | 100.00% | 1,723.3 | 500 | 500 | 112 |
| Pull · sequenced | 1,932 | 71.44% | 4,937.9 | 1,435 | 571 | 930 |

The first two rows use ten Chrome processes and 20 pages, each running 25 independent WebRTC sessions. Both scheduled 2,000 real offers over 20 seconds. The six-page run uses the same number of peers and order rate with three Chrome processes. The 25/s rows schedule 500 offers in 20 seconds. The sequenced control uses the same 20-page layout and 100/s as the primary comparison. A final trade requires the deployed Pit action, two test-token transfers, a unique transaction ID, a final node reply, a verified inclusion proof and a matching block ID at both followers. Final counts include drain time. The 20-page pull run took 26.14 seconds from scheduled start to its last confirmation.

Delivery counts the first verified copy at each of the other 499 peers per scheduled offer. It includes offers that missed publication in the denominator. Delivery p95 covers only successful copies. The old and new trials ran at different times on one shared Mac. These are measurements of these runs, not a capacity guarantee for separate machines.

## Network and CPU

| Trial | WebRTC sends | MB | Bodies sent | Copies received | Bytes per receipt | Chrome cores | Node cores |
|---|---:|---:|---:|---:|---:|---:|---:|
| Flood · 20 pages | 872,129 | 519.9 | 831,747 | 348,342 | 1,492.6 | 9.39 | 0.64 |
| Pull · 20 pages | 299,276 | 496.6 | 785,487 | 777,859 | 638.4 | 10.74 | 0.33 |
| Pull · 6 pages | 313,907 | 482.9 | 758,720 | 737,198 | 655.0 | 10.03 | 0.34 |
| Flood · 25/s | 722,845 | 431.8 | 682,447 | 241,313 | 1,789.4 | 9.48 | 0.52 |
| Pull · 25/s | 292,223 | 167.1 | 249,500 | 249,500 | 669.7 | 5.96 | 0.46 |
| Pull · sequenced | 295,399 | 461.5 | 726,774 | 713,000 | 647.3 | 12.09 | 0.35 |

The 20-page pull run announced 1,677,846 short and 310,462 full IDs and requested 825,645 lines. Useful first receipts per transmitted body rose from 41.88% to 99.03%. The residual includes late, dropped and duplicate copies. The application delivered no duplicate events in these trials. Packet counts measure calls to RTCDataChannel.send. Byte counts exclude SCTP, DTLS and IP overhead. Multiple messages can share a send. CPU figures use sampled process time deltas during publication. The separate sequence trial used a differently named signer excluded from driver CPU counting.

## Where transactions failed

The 20-page pull test lost 158 offers before publication. The driver rounds the signed remaining window down to whole seconds and will not publish at three seconds or less. Another 263 published offers generated no timely submission by the selected taker. Of 1,579 submitted transactions, 1,136 expired and 8 timed out. Submission-to-final p95 for successful trades rose from 2.05 to 7.02 seconds. A timely quote alone cannot ensure settlement.

The primary run used signed 15-second offers and the existing hash-mode transaction deadline of eight seconds from the signing head. During the run the median age of the cached reference at scheduled publication reached 12.01 seconds in the worst one-second cohort. The per-second data records the age of the quote reference at scheduled publication. It does not directly measure the age of the transaction reference at submission. CPU contention and delayed head updates deserve a separate test with the producer on another host.

Both follower logs agree on 36 consecutive blocks from 30,885 through 30,920. The live head sampler skipped 12 heights under load. Those blocks are present in the logs. For the same height, p95 time from the first follower accepting the block to the second follower accepting it was 512 ms, against 4 ms in the brief connected idle window. There were no divergent IDs. This metric includes follower processing and one network hop.

## Separating the two clocks

With the same 15-second signed offers, the test signer also tried Psibase's existing sequenced transaction header for the taker. The contract still enforced the offer deadline. This separate run finalized 571 of 1,435 submissions, with 71.44% delivery and p95 of 4,937.9 ms. Nine additional taker callbacks reached the signer with three seconds or less remaining and were dropped before submission. Among the 864 failed submissions, 861 returned the service's combined expiry or network error and three timed out. All three nodes used the same test chain. This suggests that lifting the transaction deadline alone would leave the order deadline exposed. A sequenced header has its own replay and ordering requirements. The test signer used the existing `SigningHead::sequenced_tapos` helper on the taker account. This experiment does not change how the app or wallet selects transaction headers.

At a lower 25/s load, the deployed version finalized 500 of 500, with 100.00% delivery and p95 of 1,723.3 ms. All 249,500 expected copies arrived with 249,500 body transmissions. Final confirmation came 22.93 seconds after the first scheduled offer. The earlier flooding run finalized 482 of 500.

## Diagnostic runs

| Trial | Published | Delivery | Delivery p95 ms | Submitted | Final | Sync p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| Tuning · 90 ms | 1,985 | 43.83% | 8,513.0 | 910 | 664 | 407 |
| Tuning · 145 ms | 1,893 | 83.79% | 4,560.3 | 1,684 | 730 | 367 |
| Control · nice 10 | 2,000 | 83.30% | 6,555.7 | 1,659 | 798 | 356 |
| Control · 10 pages | 2,000 | 95.87% | 4,205.6 | 1,906 | 550 | 379 |
| Control · background | 1,292 | 3.66% | 8,323.8 | 95 | 94 | 17 |

These runs informed tuning. The first used 90 ms batches and a one-second retry. The second reduced repeated repair announcements, limited outstanding requests and waited 2.6 seconds for a supplier. The nice control ran the generator with a lower process priority. The ten-page control used 50 peers on each page. A separate background scheduling run missed 708 signing deadlines. All used 500 peers. The controls include intermediate code and are excluded from the primary comparison.

## Scope and evidence

The disposable topology had 50, 50 and 400 authenticated sessions and 1,015 real Chrome WebRTC links, including 24 between sites. The producer and two followers shared one Mac with the browsers. The driver used XIntro over local sockets for signaling. The binary offers traveled between browsers. Each peer used its own Chat identity, and the fixture used distinct maker keys. A test signer and a shared disposable login credential replaced 500 interactive wallet installations. The designated buyer had to receive the original typed offer before submitting. There was no external network settlement. The service did not receive a market broadcast.

All 24 Chat tests and a three-browser-context WebRTC smoke test passed. PSIDK performed a clean rebuild and deployed the release to the local development chain. The matching SDK ZIP SHA-256 is `51577ed581ae03fbf1a7e22762cf4b11394f7031658b7137f698c3270af1cfd9`. The review kit includes an evidence archive with per-offer timing, confirmation references and follower comparisons. No test keys are included.
