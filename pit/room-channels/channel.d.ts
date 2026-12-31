/** Proposed app-facing interface. Chat owns the handle and authenticates the caller. */
export interface ChannelRef {
  readonly room: string
  readonly protocolOwner: string
  readonly protocolName: string
  readonly major: number
}

export interface ChannelPolicy {
  readonly revision: bigint
  readonly maxBytes: number
  readonly retentionMs: number
  readonly maxRetainedEvents: number
  readonly channelEventsPerSecond: number
  readonly memberEventsPerSecond: number
}

export interface ChannelEvent {
  readonly id: string
  readonly author: string
  readonly logicalClock: bigint
  readonly expiresAtMs: number
  /** Copy of a validated envelope's opaque body. The subscriber validates its schema. */
  readonly bytes: Uint8Array
}

export interface ChannelSnapshot {
  readonly policy: ChannelPolicy
  /** Local generation. Changes on insertion, removal, expiry or reordering. */
  readonly generation: bigint
  readonly events: readonly ChannelEvent[]
  readonly work: 'disabled' | 'needed' | 'preparing' | 'ready'
  readonly mayPublish: boolean
}

export interface RoomChannel {
  /** A bounded, ordered view. This call does not mine, sign or send. */
  snapshot(): Promise<ChannelSnapshot>
  /** Coalesced invalidation or terminal closure. Returns an unsubscribe function. */
  subscribe(notify: (reason: 'changed' | 'closed') => void): () => void
  /** Start only within an existing user grant and local compute budget. */
  prepareWork(enabled: boolean): Promise<void>
  /** Returns the local event ID. It conveys no delivery or finality guarantee. */
  publish(bytes: Uint8Array, ttlMs: number): Promise<string>
  close(): void
}

export interface RoomChannels {
  /** Does not join the room. The host supplies the chain, account and app identity. */
  open(ref: ChannelRef, access: 'read' | 'publish'): Promise<RoomChannel>
}
