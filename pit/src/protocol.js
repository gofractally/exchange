import { peerIntent } from './wire.js'
import { tokens, markets, atoms, quote, pair, units, label } from './ledger.js'
export const BTC = 'btc-regtest',
  PSI = 1
export const bridgeMarket = {
  id: 'bitcoin-regtest-psi',
  coin: 'btc',
  title: 'Bitcoin',
  base: BTC,
  quote: PSI,
  price: 50000,
  change: 0,
  trades: 0,
}
export const nativeMarkets = [
  bridgeMarket,
  ...[
    ['doge', 'Dogecoin', 0.2],
    ['ltc', 'Litecoin', 80],
    ['bch', 'Bitcoin Cash', 420],
  ].map(([coin, title, price]) => ({
    coin,
    title,
    price,
    id: coin + '-regtest-psi',
    base: coin + '-regtest',
    quote: PSI,
    change: 0,
    trades: 0,
  })),
]
export const nativeAsset = (id) => nativeMarkets.find((x) => x.base === id)
export const list = [...markets, ...nativeMarkets]
export const market = (id) => list.find((m) => m.id === id)
export const name = (id) =>
  nativeAsset(id) ? nativeAsset(id).title + ' · regtest' : label(id)
export const amount = (id, s) =>
  nativeAsset(id) ? bitcoinAmount(s, nativeAsset(id).coin) : atoms(id, s)
export const decimal = (id, num) =>
  nativeAsset(id) ? num / 1e8 : units(id, num)
export const startFunds = () =>
  Object.fromEntries(tokens.map((t) => [t.id, atoms(t.id, t.funds)]))
export function encode(o) {
  if (
    Array.isArray(o) &&
    o[0] === 'pit-test/1' &&
    (o[2] === 'offer' || o[2] === 'direct')
  )
    return peerIntent(o[1], o[2], ...o.slice(3))
  return new TextEncoder().encode(JSON.stringify(o))
}
export const equality = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function requireThat(ok, msg = 'Invalid terms') {
  if (!ok) throw Error(msg)
}
export function fields(o, names) {
  requireThat(
    o &&
      typeof o === 'object' &&
      Object.keys(o).sort().join(' ') === names.split(' ').sort().join(' '),
    'Unexpected fields',
  )
}
export const uid = (s) => typeof s === 'string' && /^[1-9][0-9]{0,12}$/.test(s)
export const uuid = (s) =>
  typeof s === 'string' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s)
const positive = (s) =>
  typeof s === 'string' &&
  /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,12})?$/.test(s) &&
  +s > 0
function bitcoinAmount(s, coin) {
  const min = coin === 'doge' ? 0.01 : 0.0001,
    max = coin === 'doge' ? 100 : coin === 'btc' ? 1 : 5
  requireThat(
    positive(s) &&
      +s <= max &&
      +s >= min &&
      (s.split('.')[1] || '').length <= 8,
    'Use ' + min + ' to ' + max + ' ' + coin.toUpperCase() + ' on regtest',
  )
  return Math.round(+s * 1e8)
}
// All quantities are integers in the named asset's own smallest unit.
// The proposer sets price. Buyers cap what they pay, sellers set a floor.
export function terms(t, size = t.size) {
  const m = market(t.market)
  requireThat(
    m &&
      typeof t.flip === 'boolean' &&
      ['buy', 'sell'].includes(t.side) &&
      positive(size) &&
      positive(t.price),
  )
  const [base, denom] = pair(m, t.flip)
  const n = amount(base, size)
  const sell = t.side === 'sell'
  let total
  if (m.coin) {
    requireThat(!t.flip, 'Native coins are priced in PSI')
    const [w, f = ''] = t.price.split('.')
    const d = 10n ** BigInt(f.length + 8)
    total = Number(
      (BigInt(n) * BigInt(w + f) * 10000n + (sell ? d - 1n : 0n)) / d,
    )
  } else total = quote(base, denom, n, t.price, sell)
  requireThat(
    Number.isSafeInteger(total) && total > 0,
    'Invalid rounded amount',
  )
  return {
    base,
    denom,
    n,
    total,
    give: sell ? base : denom,
    take: sell ? denom : base,
    out: sell ? n : total,
    in: sell ? total : n,
  }
}
export function publicOrder(o, now = Date.now()) {
  fields(o, 'id maker market flip side price size rev at until')
  requireThat(
    (!market(o.market)?.coin || o.side === 'sell') &&
      uid(o.maker) &&
      uuid(o.id) &&
      Number.isSafeInteger(o.rev) &&
      o.rev > 0 &&
      Number.isSafeInteger(o.at) &&
      o.at <= now + 2000 &&
      o.until === o.at + 15000 &&
      o.until > now,
    'Expired or invalid order',
  )
  return terms(o)
}
export function quoteTerms(q, size = q.max, now = Date.now()) {
  fields(q, 'id maker taker market flip side price min max until')
  requireThat(
    !market(q.market)?.coin &&
      uid(q.maker) &&
      uid(q.taker) &&
      q.maker !== q.taker &&
      uuid(q.id) &&
      Number.isSafeInteger(q.until) &&
      q.until > now &&
      q.until <= now + 12000,
    'Expired or invalid quote',
  )
  const t = terms(q, size),
    min = terms(q, q.min),
    max = terms(q, q.max)
  requireThat(
    t.n >= min.n && t.n <= max.n,
    'Size outside the signed quote range',
  )
  return t
}
export const route = (chain, type, ...args) => [
  'pit-test/1',
  chain,
  type,
  ...args,
]
export const balanceId = (user, id) => user + '-' + id
export const maxPrivate = (id) => startFunds()[id]
export const idOf = (o) => o.maker + ':' + o.id
