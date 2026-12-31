# How a new Pit peer recovers seven days

**Recommendation.** Use finalized settlement to define which trades belong on the public tape. Use the room mesh for discovery, delivery and repair. Peers may disagree about a trader's reliability even after they agree on every public fill. Keep both measurements separate.

[The executable model](src/history.js) accepts a simulated finalized anchor. [The binary archive link](src/history-link.js) runs over a reliable WebRTC channel. [The browser test](tests/browser.cjs) gives a joining tab just the head, no trades. Two other tabs hold disjoint halves of the history. The test also disconnects one source and checks for a gap. This is a prototype and integration test. The sandbox does not publish an anchor, obtain a real chain proof or claim its sample prices are real history.

## Why the Tangle alone cannot certify a week

Alice sees 1–50 while Bob sees 51–100. They exchange inventories and fetch missing events. Their histories converge if both remain reachable. Now suppose everyone who saw trade 101 disappears. A newcomer sees exactly the same traffic as in a world where 101 never happened. Extra references to 100, longer chains of tips, proof of work and counting peers cannot distinguish those worlds.

[Chat's development Tangle](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/TANGLE.md) already has repair, causal ordering and deterministic tie-breaking over the events a peer has. Its history bounds, muting and local ordering rules make it unsuitable as the authoritative record of a week. A [content-addressed DAG](https://docs.ipfs.tech/concepts/merkle-dag/) is useful for identifying the pieces to fetch.

## If all history must remain subjective

1. Define the room by chain, version and sorted token IDs. Flip the display in the client. Keep ads, public prints, personal experiences and private RFQs in separate namespaces.
2. Exchange signed reports. Two parties signing the same report show agreement about its contents. Treat this as reported activity until a trusted settlement source establishes success. Count an observed settlement once using its canonical ID including the leg position. Preserve conflicting statements as evidence, exclude unresolved claims from verified totals and never let a high-work report replace a proven fill.
3. Store immutable facts by ID. Merge by set union. On reconnect, periodically and when idle, exchange summaries for fixed time buckets and recursively request differing subranges. Build summaries in a prescribed order by event ID, independent of arrival or parent selection. A pair of peers with different tips requests both sides. Every node repairs proactively even if nobody posts again.
4. Derive the view locally. A signed observation ties to its observation time. A verified fill uses settlement time and order. Use the same chain-based cutoff, retention grace period and validation profile. Keep content validity independent of a relay's current load, local mutes, reputation or historical work targets. Put a byte budget on repair and retry other routes. Do not delete an older fact merely because a newer peer lacks it.
5. Two replicas with the same validation rules and eventually the same facts compute the same result. Show **reported by peers**, with coverage information. Completeness and wall-clock finality remain unknown. A new participant cannot treat a vote from an unbounded number of usernames as a quorum.

This path has no extra consensus state. It is enough for chat and indicative activity. A dishonest pair can manufacture a report. Silence proves nothing about who failed to honor a quote.

## Minimal objective anchor for a public market

Add a single rolling value to a recognized Pit settlement policy or a dedicated, versioned tape service. It has no spending authority. Key it by the policy domain and canonical market. Create it lazily at the first qualifying fill. Do not add an order registry, market administrator or new Transact, Supervisor or Tokens rule.

```text
Head = { seq:u64, time:u32, digest:bytes32 }                  44 bytes of fields
initial = { 0, 0, zero32 }

domain  = "pit/public-tape/v1\0" || chainId[32] || policyId[32] || lowId:u32 || highId:u32
nextSeq = previous.seq + 1
digest  = SHA256(domain || nextSeq || previous.time || previous.digest ||
                 block:u32 || blockTime:u32 || lowAtoms:u64 || highAtoms:u64 || makerSellsLow:u8)
next    = { nextSeq, blockTime, digest }
```

Use little-endian integers. Low and high refer to token IDs. Both amounts are positive integer atoms. The flag is 0 or 1. Sequence and both time fields are checked. The policy ID names a frozen tape format and trust domain with an explicitly recognized writer. Neither the name of a subaccount nor a self-selected auth service proves its events are valid. For policy migration authenticate the predecessor and transition or display separate histories. A client needs to know which public tape it trusts.

The 44 bytes exclude database keys and overhead. Each settled fill updates the row once. This adds state writes, a serialization point, a possible cost for many dust markets and public count and timing metadata. The caller pays for new rows. Measure the cost before choosing a retention and creation policy.

- In the proposed [Pit authorization path](https://github.com/gofractally/psibase/blob/76645f0e7a45971113648dae4a9239cab78c6820/doc/proposals/programmable-subaccounts/PIT.md), append once at the real one-use maker check in the same atomic transaction as both transfers. The policy already validates the complete two-root template. A later transfer failure, failed alternative or rollback must revert both marker and append. Never append from login, authorization probes, read-only validation, replay of a duplicate grant or cancellation. Publish only committed records. Enforce this boundary in actual service tests before trusting the feed.
- Each public pair in a batch gets one sequence in execution order. Contract checks enforce unique consumption. Price and size come from actual settlement, with the same immediate-credit and rounding constraints. Unaccepted quotes, replacements and expired ads do not touch the head.
- The head is scoped to trades that use this public profile. It cannot speak for private settlements, other policies or all token transfers. The committed print omits counterparties, memo, addresses, quotes and transaction ID. Size, time and direction can still identify a trade. Make public reporting explicit in the signed policy. If a market needs public maker counts, version the schema to bind an opted-in identity or commit a separate aggregate. The v1 digest cannot authenticate a maker name supplied by an archive.
- At each accepted final checkpoint the reader needs a trusted, fresh head at the **same** block ID, height and chain time. A local validating node, a trusted finalized query or a verified commitment from the settlement service can supply this. A plain head from a random peer is insufficient. No new verified-state API is assumed. A proof of some old head alone cannot establish freshness. Freeze this checkpoint while downloading, then catch up to a newer finalized one. Keep forkable live ticks separate.

## Join and repair

```text
                 independent final checkpoint
                   height, time, market head
                              │
                              ▼
   new peer requests digest 100 ──────► peer B sends 100 … 51
                              │           51 commits to 50
                              ▼
                    request digest 50 ─► peer A sends 50 … 1
                              │
                              ▼
            previous.time < cutoff or genesis
                   verified through checkpoint
```

1. Ask several independent routes for available market and time ranges. Such advertisements are hints. Choose the freshest independently authenticated checkpoint. Compute the inclusive interval [checkpoint time − 604800, checkpoint time]. A head already older than the cutoff proves an empty interval for this profile.
2. Request pages newest first. Each 38-byte request contains type 1, a u32 request ID, a u8 limit up to 64 and the expected 32-byte digest. Each reply contains type 2, request ID, count and up to 64 records of 69 bytes. A record is the previous 44-byte head and the 25-byte fill. Replies are at most 4,422 bytes. The market and policy are pinned by the checking client. This channel is reliable and independent of expiring ads.
3. Recompute each link before advancing. Check sequence, digest, canonical amounts, side, nonincreasing height and time when walking backward. A missing page, stale reply, bad link or exhausted budget leaves an explicit resume point. Ask a different peer for that digest. A later peer can supply the exact gap without any authority over the result.
4. Stop only when the preceding committed timestamp is strictly before the cutoff or at genesis. Including the previous timestamp lets an archive discard last year's last fill after a long quiet period. Truncation inside the week cannot certify a full week. An idle period is different from missing data.
5. Recompute counts, candles and turnover from verified prints. The chain sequence orders ties in a block. A UI may show verified suffixes while waiting, labelled **partial** and dated. Do not treat missing intervals as zero volume. For two valid, complete reads of the same checkpoint, the expected digest fixes the last record, that record fixes its predecessor and so on to the boundary. Different arrival order only changes the time spent waiting.

## Retention is a separate requirement

At commit time at least one authorized source must create the canonical record, including its predecessor, and publish the public fields. A wallet cannot reconstruct an unknown predecessor reliably from a later head. Use a rollback-aware public print feed or a validating node index that derives it during execution. Retain at least eight days on independent archival peers and support range repair. Never scrape private wallet history. Without durable copies there may be no way to recover a missing body, even with a correct digest. The demo uses memory archives and synthetic input.

At one **fill** per second a week contains 604,800 records, about 41.7 MB before framing. At 100 fills per second this becomes about 4.17 GB. The 100/s ad budget does not imply this many trades. A linear chain is intentionally simple. The demo stops after 4,096 records by default. For large markets use periodic, authenticated hourly summaries with counts, candles, volume and a root of the detailed records, linked to prior summaries. New clients can verify 168 complete hours plus the partial boundary intervals and request detail on demand. This would be another format, with additional computation and tests. Unverified summary shortcuts are only hints.

## Permissions and reputation

[Exchange's public tape](https://github.com/gofractally/exchange/blob/9c3bffad28a4b8088c90e3c77a656a3cbd838d89/rust/r-ex/src/lib.rs#L161-L171) gives no counterparty identifiers. Its [personal history](https://github.com/gofractally/exchange/blob/9c3bffad28a4b8088c90e3c77a656a3cbd838d89/rust/r-ex/src/lib.rs#L1293-L1308) uses the session account. [Tokens transfer reads](https://github.com/gofractally/tokens/blob/f3739a9a06f19b8b7800700abdf327999512e843/rust/r-tokens/src/lib.rs#L581-L594) are restricted. Its [optional public transfer proof](https://github.com/gofractally/tokens/blob/f3739a9a06f19b8b7800700abdf327999512e843/rust/tokens/src/lib.rs#L560-L566) discloses a transfer. Two unrelated transfers are insufficient evidence of an authorized Pit fill.

[Transaction inclusion](https://github.com/gofractally/psibase/blob/2a384709f0e3a5e78e26756a0abf499eed9758c0/packages/system/Transact/include/services/system/InclusionProof.hpp#L17-L33) is intended for senders and does not itself establish finality. The [Merkle service](https://github.com/gofractally/psibase/blob/2a384709f0e3a5e78e26756a0abf499eed9758c0/packages/user/Merkle/INTERFACE.md#L61-L84) can expose public evidence if desired. Its events can be read without a session. A list of individual inclusion proofs still needs an authenticated upper boundary to prove completeness.

Give a newcomer public market activity and mark unknown counterparties **no personal history**. Show distinct counts for known settled attempts and established maker funding failures. Only the local wallet knows which private quotes it actually tried. Exclude public races, ambiguous failures, transport losses, stale submissions, ads and unused quotes. Count one outcome per family after finality. Colluding traders can create genuine economic activity among themselves. Historical volume must never grant spending authority or unlimited relay capacity.
