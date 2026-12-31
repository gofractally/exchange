# Private trading floors

Design proposal for review. The browser sandbox still models a public book with sample data.

## Use a Chat room as the floor

Use the [generic Chat room side channel](room-channels/README.md) for the shared market feed. One room provides the roster, moderators, discovery and routes for conversation and binary traffic. Subscribe to a versioned market protocol in that room. No extra market-specific Chat methods are required.

| Path | Contents | Handling |
| --- | --- | --- |
| Room conversation | Human messages | Chat's existing tangle and work policy |
| Room side channel | Short-lived maker availability, replacements, withdrawals and optional public solicitations | Independent binary tangle, rate limits, work budget and repair |
| Private wallet connection | Private RFQ, quote, selected size, proofs and signatures | Authenticated bilateral traffic, recipient budgets, no room replication |

Use the sorted token IDs inside the market payload. A single floor-wide binary channel can carry many markets. A new pair cannot create fresh publishing quota. A wallet projects the latest valid revision per author and advertisement ID, honors withdrawals and expires stale entries. The tangle orders shared announcements. Chain execution decides settlement. Start by measuring 100 admitted updates per second per receiver and one per member per second across all markets. At 500 active members, a fair saturated queue has about one slot per member every five seconds. Coalesce pending refreshes and give withdrawals priority within the sender's turn.

The public Chat roster exposes membership. “Private” here describes the negotiation. A restricted audience requires an admission policy. A confidential membership list would require a different roster design.

A floor answers two questions. Who may contact members? Which members are currently willing to quote a given market? The wallets decide what they will trade and authorize settlement.

## Who can see what?

| Audience | Default visibility |
| --- | --- |
| Prospective member | Floor operator, rules, fees, supported markets and a way to apply |
| Active members | Market availability inside the floor, keyed by chain and sorted token IDs |
| Invited maker | One private request with size, direction, deadline and a reply address |
| Requester | Private quotes from the invited makers |
| Selected pair | Agreed terms, optional funds evidence and the exact settlement plan |
| Moderator | Admission and removal records, abuse reports deliberately shared by members |
| Chain observers | Whatever the membership payment and actual Tokens settlement reveal |

Keep one membership across markets. A per-market enrollment record can reveal trading interests. If membership itself must stay private, avoid public rosters and identifiable on-chain fee payments. Relays may observe routing and timing. Recipients can copy what they receive.

## A first version for 500 members

1. **Admit members.** Use the existing room membership as the seat. An open floor can use current Chat membership. For restricted floors, invitations or moderator approval could gate joining. Optional dues make replacement memberships expensive. Treat admission and payment as separate decisions. Aggregate quotas across its sessions, devices and subaccounts. Decline unsolicited connections and cap work per incoming link even before identity is verified.
2. **Find liquidity.** Makers opt into short-lived availability for a market. Coalesce updates and let stale entries expire. A newcomer samples from currently eligible makers, rotating across members. Expose neither balance nor executable order. A searchable directory can list floor rules and supported markets without a public order book.
3. **Ask privately.** The private default asks eight makers drawn from the eligible set. A requester willing to disclose interest can broadcast a short solicitation on the binary channel instead and set a separate work requirement for unsolicited replies. In private mode each gets one authenticated invitation for one reply, scoped to the floor, requester, maker, unpredictable request ID and short deadline. If liquidity is thin, try a second disjoint group within the requester's budget. More recipients improve coverage at a privacy cost.
4. **Limit both directions.** Each wallet limits received requests per seat and in total. A requester accepts a bounded reply from each invited sender once and drops stale, duplicate or unsolicited responses before expensive proof work. Enforce byte and queue limits at the receiver and relay. A malicious requester can ignore the suggested fanout. A hard floor-wide limit needs shared admission accounting. Local counters alone cannot enforce one.
5. **Select one quote.** Let the taker choose a size inside the quoted bounds. Exchange [funds evidence](confidential/README.md#private-proof-of-funds-for-a-quote) only with the selected peer. The two wallets authorize an exact exchange. Losing a quote competition is ordinary activity. Track silence or an abandoned acceptance locally and allow for disconnects. No public score or automatic penalty follows from a missing response.

For five requests a second, eight invitations per request give 40 deliveries and up to 40 replies per second in the first round. Sending all five requests to all 500 members would generate about 2,500 request deliveries before replies. These are illustrative endpoint counts, excluding relay hops, presence, chat, retries and settlement. Eight is a starting value for measurement. A sample cannot promise the best price on the floor.

## Work and revocation

Use the floor's normal admission budget first. A maker under load can require a small work ticket before accepting a new RFQ. Bind it to the intended recipient, authenticated seat, request, expiry and difficulty. Wallets cap work locally and refuse excessive demands. An invitation already bounds the expected replies. Requiring work on every invited response would leave the requester free to trigger mining across many honest makers.

Moderators may suspend discovery, routing and future sessions. Stop accepting new requests from revoked seats, close their sessions, and recheck eligibility before reconnecting. Use short-lived membership assertions and stop admitting new traffic if freshness cannot be established. If a shared encrypted channel exists, rotate group secrets on removal, following the [MLS removal model](https://www.rfc-editor.org/rfc/rfc9420.html#section-2). Previously delivered content may survive. A kick cannot retract a valid settlement signature. Keep short expiries and leave settlement authority with the accounts.

[Chat's room API](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/API.md#L94-L100) provides membership checks, bans, peer sampling and route filtering. Its [public rooms](https://github.com/gofractally/chat/blob/9669fc2ae6168a07ba82c52f5f27a0aab84bfff4/docs/ROOMS.md) expose membership and cannot guarantee secrecy. Approval-gated seats, private availability, pairwise authenticated RFQ transport and any dues policy remain design work. A paper test should cover a revoked member with an open connection, a partitioned peer holding stale admission, repeated invitations across devices, duplicate replies and a flood from paid seats.
