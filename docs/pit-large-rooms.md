# Large public rooms without a global member list

ChatRoomLink 0.5 and Pit use bounded neighbor assignments for public topics. Managed rooms keep their existing membership rules. Neither XIntro nor XPeers knows how to interpret an order. See [the three-node benchmark](pit-webrtc.json) and [the network diagrams](pit-network.html).

See the [current WebRTC transport report](pit-admission.md) for 500 real peers, and the [verification and settlement measurements](pit-webcrypto.md) for the remaining-lifetime policy, CPU breakdown and trade delivery under load.

## What grows with the network

A market is a topic scoped to a chain, app and canonical pair of asset IDs. Only subscribers need its traffic. One hundred thousand users spread across many markets is different from one hundred thousand subscribers in a single market. Under the earlier full-roster wire format, a member has an eight-byte ID and a 33-byte key. Ignoring framing, 100,000 of them cost 4.1 MB per browser and 410 GB for one round of snapshots. The new protocol sends a membership change only to the browsers whose direct neighbors change.

A bounded graph needs connectivity, alternate paths and repair. Eight links per participant can give 400,000 undirected edges at 100,000 participants. That number alone says nothing about whether the graph is connected. A cluster with eight neighbors per member can still be isolated. A graph of degree at most eight needs at least six hops to reach that many vertices from one source, even with ideal expansion. Measure propagation against the quote lifetime. No graph eliminates the cost of delivering a message to everyone who subscribes.

## What is deployed

1. **Discover a topic.** A node holds its own local sockets. It gossips the first eight bridge endpoints for each active topic across its existing XPeers links. Changes to other local positions do not require a new advertisement. Each advertisement expires. Sequence numbers suppress duplicates and the eight-hop limit bounds propagation. There are no roster pages.
2. **Assign edges.** Locally, a binary tree plus a second set of deterministic edges bounds the number of neighbors. Sites form a ring with additional links across larger gaps. Each browser receives only its own ID and changes to at most eight direct neighbors. The last local slot fills a vacancy. This avoids reshuffling an entire room after one departure. The UI reports open links, since a browser cannot know the exact population.
3. **Verify the author.** In Pit the maker signs each order. Each relay checks every order against a current seat profile and applies a quota to the verified parent account. The random routing ID has no trading authority. Ordinary signed Chat rooms retain their outer public key and scope-bound signature. The managed-room host still consults its membership source.
4. **Advertise and request.** Chat batches 64-bit ID prefixes over each public data channel. The receiver requests each missing line from one supplier, remembering alternate neighbors. A Pit reply includes its full ID and the application payload. The signed Chat format also includes the original public key. Setup and repair can advertise up to 32 recent full IDs. The host rechecks signatures, limits and deadlines. Queues send newer eligible lines first and stop at WebRTC's high-water mark. A recovering edge resumes from a low-buffer event. Repair remains best effort.

## What is still proposed

- **Diversity and recovery.** A fixed first-eight sample keeps signaling predictable and can put disproportionate load on early joiners. Test rotating a small reserve, replacing unreachable assigned edges and diversifying across independently learned paths. Add capacity controls for oversubscribed sites and topics. The current local service keeps up to 2,048 local subscriptions and 512 remote site-topic routes. A large room on one node can still hit that node's local limit.
- **Control work at the receiver.** Enforce byte, message, verification and recipient-delivery budgets before expensive work. Keep independent aggregate limits per room and per node. Coalesce membership churn and superseded prices. Preserve withdrawal priority and drop stale offers first. Do not assume the sender ran the official client. Reconnection should not reset account limits. Proof of funds can inform trade admission, but cannot meter relay work. Proof of work is optional extra friction. Neither replaces receiver limits.
- **Protect block sync.** Prioritize blocks, apply a strict aggregate cap to queued discovery bytes and shed optional discovery work when block lag grows. Existing links share ordered sockets. A priority queue can prevent new backlog, but cannot preempt bytes already handed to the transport. Track per-link drops, callback time, pending bytes and p99 block lag. Keep fallback discovery paths independent of one peer or network.

## Lessons from Bitcoin

Bitcoin's [inventory and getdata flow](https://developer.bitcoin.org/devguide/p2p_network.html#transaction-broadcasting) separates an announcement from downloading a transaction. Bitcoin Core [limits per-peer transaction tracking and delays requests](https://github.com/bitcoin/bitcoin/blob/master/src/node/txdownloadman.h). [Fee filters](https://bips.dev/133/) reduce unwanted announcements. A transaction must also pass the receiving node's [local acceptance policy](https://github.com/bitcoin/bitcoin/blob/master/src/validation.cpp). The fee is paid on inclusion. It does not charge a peer per packet. There is no transaction mining requirement for ordinary announcements.

Use inventory and repair for retained objects and small direct pushes for latency-sensitive changes. The [GossipSub mesh](https://github.com/libp2p/specs/blob/master/pubsub/gossipsub/gossipsub-v1.1.md) offers relevant patterns for independent outbound neighbors, scoring and opportunistic repair. These are design references. The current implementation uses neither Bitcoin wire messages nor libp2p.

## Evidence needed before increasing the limit

Test a simulated 100,000-member topic and many smaller topics separately. Measure coverage by deadline, path length, duplicate bytes, recovery from a node restart and a partition, queue depth, and signaling during churn. Include the 80/20 placement and geographically distributed nodes. Validate with real browsers at smaller scale before raising caps. The current evidence covers 500 independent Chrome WebRTC peers in shared browser processes on one machine. It cannot establish capacity or latency for 100,000 browsers on distinct networks.
