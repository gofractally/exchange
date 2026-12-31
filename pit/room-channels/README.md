# Chat room side channels

Proposed reusable Chat interface for review. [Type declarations](channel.d.ts) describe the app boundary. The recovered Chat build provides [room access and routes](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/API.md#L94-L100), [peer transport](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/Transport.md) and [signed tangle events](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/TANGLE.md). This app-facing contract is proposed work.

## One membership, independent streams

```text
Chat room     membership · bans · eligible routes · WebRTC connections
  ├─ Conversation       text tangle       text policy       text history
  ├─ Protocol A v1      binary tangle A    policy A          history A
  └─ Protocol B v2      binary tangle B    policy B          history B
```

Any app with a grant can open a room channel. Two different apps implementing the same protocol can share a channel. One app can use more than one channel. A drawing app could carry strokes on one channel and run a poll on another. A different app could display the same poll read-only. None of these events appears in the conversation, unread count or notification feed.

**Chat owns** room eligibility, app grants, peer discovery, routing, signed envelopes, ordering, duplicate suppression, delivery budgets and bounded history. Reuse one implementation of these facilities with independent state per channel. A logical channel can share a physical connection.

**Apps own** the payload schema, interpretation, display, application signatures and consequences. A room signature authenticates the publisher and bytes. A consumer still has to check the application message. No channel grant authorizes account actions, unrelated data access or background work.

## Channel identity and permissions

Use a canonical, length-delimited encoding of the host's chain ID, room identity, protocol owner's stable account ID, protocol name and major version, under a versioned domain. Resolve names to IDs before deriving the channel key. Include the room creation identity if names can be reused. The protocol owner namespaces the schema. A subscriber need not be that owner. An incompatible schema gets a new major version.

The room policy explicitly enables a bounded set of channels with resource ceilings. Opening a handle cannot create a new budget. Supervisor supplies the caller and signed-in account. Chat checks membership and a local grant scoped to that account, app, room, protocol and requested access. Publishing requires a write grant. Reading grants no signing, mining or notification rights. Never hand out a service key or an unrestricted WebRTC connection.

A ban or departure cuts off all channels for that member. Revoking one app grant closes only its handles. Account switching closes old handles and drops pending work. Recheck membership and policy before publishing, backfill and reconnect. Previously received copies may survive removal.

## Message path

1. The app opens a handle, subscribes to changes and reads its initial snapshot. Requests outside the granted scope fail closed. Multiple handles share one underlying channel and quota.
2. On publish, Chat checks size, lifetime, current eligibility, app grant and available work. Extend the binary transport with a versioned channel envelope. Bind the channel key, policy revision, author, clock, same-channel parents, expiry, payload and work reference into the signed event. Use the same channel domain in event IDs, work scopes and challenges. Reject cross-channel parents and replayed work.
3. Receivers bound bytes, queue space and concurrent verification per connection before expensive work. Check the authorized route, channel, author, signature, expiry and any required work before admitting the event. Charge the verified member after authentication. An invalid frame cannot raise a claimed author's difficulty.
4. Maintain separate tips, logical clocks, repair cursors, recent IDs, work chains, counters and retention per channel. Backfill does not spend fresh publishing quota. Bound its bandwidth separately. Keep enough bounded replay evidence for live deadlines. Stale events never reappear as fresh activity.
5. Notify subscribers of a changed generation. Each receives an ordered, bounded snapshot with copied payloads and authenticated author identities. Late parents and concurrent events can change order. Clients with the same eligible event set can compute the same order. This gives no global finality.

## Resource policy and privacy

Set independent per-member and aggregate rates, work target, byte ceilings and retention for each channel. Count a member across devices and app handles. Share a hard connection and room resource ceiling with reserved service for conversation and control traffic. Use fair scheduling and shed excess work in the busy channel. A burst in one channel cannot increase another channel's work requirement. Rate limits enforced locally are receiver budgets. Exact network-wide quotas would require separate coordination.

A room side channel inherits the room's audience. Binary encoding offers no confidentiality. Use a separately authorized, authenticated private path for bilateral data. Keep private payloads, references and recipient lists out of room gossip, history, parent links and repair requests.

## Review checks

- Two apps read the same protocol. A read-only app cannot publish. Two handles cannot double a member's budget.
- The same bytes under a different chain, room, protocol or version cannot reuse a signature or work ticket.
- Saturate one channel. Conversation and a second channel retain their own quotas and reserved service.
- Remove a member with open sessions. Reject new sends, reconnect and history requests after the update. A lost app grant leaves other apps undisturbed.
- Deliver concurrent events out of order and fill a gap by repair. Views agree on the same retained set. Expired messages stay expired.
- Verify that private traffic never enters room storage or appears in a room snapshot.
