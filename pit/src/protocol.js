import { tokens, markets, atoms, quote, pair, units, label } from './ledger.js'
export const BTC = 'btc-regtest',
  PSI = 1
export const bridgeMarket = {
  id: 'bitcoin-regtest-psi',
  base: BTC,
  quote: PSI,
  price: 50000,
  change: 0,
  trades: 0,
}
export const list = [...markets, bridgeMarket]
export const market = (id) => list.find((m) => m.id === id)
export const name = (id) => (id === BTC ? 'Bitcoin · regtest' : label(id))
export const amount = (id, s) => (id === BTC ? bitcoinAmount(s) : atoms(id, s))
export const decimal = (id, num) => (id === BTC ? num / 1e8 : units(id, num))
export const startFunds = () =>
  Object.fromEntries(tokens.map((t) => [t.id, atoms(t.id, t.funds)]))
export const encode = (o) => new TextEncoder().encode(JSON.stringify(o))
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
function bitcoinAmount(s) {
  requireThat(
    positive(s) &&
      +s <= 1 &&
      +s >= 0.0001 &&
      (s.split('.')[1] || '').length <= 8,
    'Use 0.0001 to 1 BTC on regtest',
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
  if (m === bridgeMarket) {
    requireThat(!t.flip && sell, 'Native BTC listings sell BTC for PSI')
    const [w, f = ''] = t.price.split('.')
    const d = 10n ** BigInt(f.length + 8)
    total = Number((BigInt(n) * BigInt(w + f) * 10000n + d - 1n) / d)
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
    q.market !== bridgeMarket.id &&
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
