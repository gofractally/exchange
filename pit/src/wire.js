// The room channel identifies the stream. Each stream has one PSIO schema.
// Keep decimal input verbatim and convert binary evidence only at the wallet boundary.
import {
  record,
  variant,
  fixedBytes,
  boundedBytes,
  boundedUtf8,
  bool,
  optional,
  u32,
  u64,
} from '../vendor/psio.mjs'
import { bytes, hex } from '../vendor/chat/codec.mjs'

const market = boundedUtf8(40),
  side = boundedUtf8(4),
  decimal = boundedUtf8(24)
const id = boundedUtf8(36),
  seller = boundedUtf8(13),
  sig = fixedBytes(64)
const Order = record('Order', {
  market,
  flip: bool,
  side,
  price: decimal,
  size: decimal,
  id,
  maker: seller,
  rev: u32,
  at: u64,
  until: u64,
})
const Offer = record('Offer', { order: Order, signature: sig })
const Withdraw = record('Withdraw', { maker: seller, id, rev: u32 })
const Quote = record('Quote', {
  id,
  maker: seller,
  taker: seller,
  market,
  flip: bool,
  side,
  price: decimal,
  min: decimal,
  max: decimal,
  until: u64,
})
const Permit = record('Permit', {
  auth: record('Read', { from: seller, to: seller, market, id, until: u64 }),
  sig,
})
const Plan = record('Plan', {
  id,
  maker: seller,
  taker: seller,
  market,
  sell: u32,
  buy: u32,
  makerRevision: u32,
  takerRevision: u32,
  until: u64,
})
const Leg = record('Leg', { proof: fixedBytes(872), note: fixedBytes(256) })
const Recovery = record('Recovery', {
  coin: boundedUtf8(4),
  payment: fixedBytes(32),
  refund: boundedBytes(2048),
  locktime: u32,
  buyer: fixedBytes(25),
  anchor: boundedUtf8(80),
  value: u64,
  script: fixedBytes(25),
})
const Packet = variant({
  ask: record('Ask', {
    id,
    market,
    flip: bool,
    side,
    size: decimal,
    until: u64,
  }),
  quote: record('Bid', { id, q: Quote, permit: Permit }),
  select: record('Select', {
    id,
    plan: Plan,
    size: decimal,
    takerLeg: Leg,
    permit: Permit,
  }),
  accept: record('Accept', { id, makerLeg: Leg, approval: sig }),
  decline: record('Decline', { id }),
  requestRecovery: record('RequestRecovery', {
    id,
    order: Order,
    signature: sig,
    buyer: fixedBytes(25),
  }),
  sendRecovery: record('SendRecovery', { id, offer: Recovery }),
})
const streams = Object.freeze({
  listings: variant({ offer: Offer, withdraw: Withdraw }),
  presence: record('Presence', { market: optional(market) }),
  conversation: record('Conversation', { market, text: boundedUtf8(920) }),
  direct: record('Direct', { packet: Packet, sig }),
})
function toWire(v, key) {
  if (v === null) return null
  if (typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, toWire(x, k)]),
    )
  if (
    [
      'signature',
      'sig',
      'proof',
      'note',
      'approval',
      'payment',
      'refund',
      'buyer',
      'script',
    ].includes(key)
  )
    return bytes(v)
  if (['at', 'until', 'value'].includes(key)) {
    if (!Number.isSafeInteger(v) || v < 0) throw Error('Invalid wire integer')
    return BigInt(v)
  }
  return v
}
function fromWire(v) {
  if (v instanceof Uint8Array) return hex(v)
  if (typeof v === 'bigint') {
    if (v > BigInt(Number.MAX_SAFE_INTEGER))
      throw Error('Wire integer outside wallet range')
    return Number(v)
  }
  if (v === null || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromWire(x)]))
}
function packetValue({ kind, ...value }) {
  const type =
    kind === 'recovery-request'
      ? 'requestRecovery'
      : kind === 'recovery-response'
        ? 'sendRecovery'
        : kind
  return { type, value }
}
// Sign the same typed fields at the wallet and the verifier, irrespective of
// property insertion order. Bind the direction and the chain outside the payload.
const PeerIntent = record('PeerIntent', {
  domain: boundedUtf8(32),
  chain: boundedUtf8(128),
  action: variant({
    offer: Order,
    direct: record('ToPeer', { from: seller, to: seller, packet: Packet }),
  }),
})
export function peerIntent(chain, type, ...args) {
  const value =
    type === 'offer'
      ? toWire(args[0])
      : { from: args[0], to: args[1], packet: packetValue(toWire(args[2])) }
  return PeerIntent.encode({
    domain: 'pit-test/peer/2',
    chain,
    action: { type, value },
  })
}
export function pack(stream, message) {
  let wire = toWire(message)
  if (stream === 'listings') {
    if (wire.order.cancel === true) {
      const { maker, id, rev } = wire.order
      wire = { type: 'withdraw', value: { maker, id, rev } }
    } else wire = { type: 'offer', value: wire }
  } else if (stream === 'direct') {
    wire.packet = packetValue(wire.packet)
  }
  return streams[stream].encode(wire)
}
export function unpack(stream, frame) {
  const data = new Uint8Array(frame)
  const schema = streams[stream]
  if (
    !schema ||
    !data.length ||
    data.length > (stream === 'direct' ? 15000 : 960)
  )
    throw Error('Invalid Pit frame')
  const check = schema.validate(data)
  if (!check.ok || check.hasUnknown) throw Error('Invalid Pit schema')
  const wire = fromWire(schema.decode(data))
  if (stream === 'listings')
    return wire.type === 'offer'
      ? wire.value
      : { order: { ...wire.value, cancel: true } }
  if (stream === 'direct') {
    const { type, value } = wire.packet
    const kind =
      type === 'requestRecovery'
        ? 'recovery-request'
        : type === 'sendRecovery'
          ? 'recovery-response'
          : type
    wire.packet = { kind, ...value }
  }
  return wire
}
