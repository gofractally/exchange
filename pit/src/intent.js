import { terms, quoteTerms, amount, requireThat as ok } from './protocol.js'
import { pair } from './ledger.js'

// The maker and taker round in opposite directions. Compare executable atoms,
// including for prices displayed in the opposite orientation.
export function matchOrder(input, records, me) {
  const limit = terms(input)
  let best
  for (const record of records) {
    const o = record.order
    if (o.maker === me || o.market !== input.market) continue
    const t = terms(o)
    if (
      t.give !== limit.take ||
      t.take !== limit.give ||
      t.in > limit.out ||
      t.out < limit.in
    )
      continue
    const sell = input.side === 'sell'
    if ((sell ? t.in : t.out) !== limit.n) continue
    if (!best || (sell ? t.out > best.out : t.in < best.in))
      best = { record, ...t }
  }
  return best?.record
}

export function requested(m, flip, side, size) {
  ok(
    m &&
      typeof flip === 'boolean' &&
      ['buy', 'sell'].includes(side) &&
      typeof size === 'string' &&
      /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,12})?$/.test(size),
    'Check request size',
  )
  return amount(pair(m, flip)[0], size)
}

// A price ceiling/floor is a local instruction. Only the requested size is sent.
export function fits(r, q, size, now = Date.now()) {
  const t = quoteTerms(q, size, now)
  ok(
    q.side !== r.side &&
      r.market === q.market &&
      r.flip === q.flip &&
      t.n <= amount(t.base, r.requested),
    'Outside the requested size',
  )
  ok(t.n >= amount(t.base, r.minimum), 'Below minimum fill')
  if (r.budget) {
    const desired = BigInt(amount(t.base, r.requested))
    const total = BigInt(amount(t.denom, r.budget))
    const spend = BigInt(t.total) * desired
    const guard = total * BigInt(t.n)
    ok(r.side === 'buy' ? spend <= guard : spend >= guard, 'Outside your total')
  } else {
    ok(r.limit, 'Missing price limit')
    const limit = terms({ ...r, price: r.limit }, size)
    ok(t.in <= limit.out && t.out >= limit.in, 'Outside your limit')
  }
  return t
}

export function autoSize(r, q, now = Date.now()) {
  if (!r.limit && !r.budget) return null
  const { base, n } = quoteTerms(q, q.max, now)
  const size = n < amount(base, r.requested) ? q.max : r.requested
  if (amount(base, size) < amount(base, r.minimum)) return null
  try {
    fits(r, q, size, now)
    return size
  } catch {
    return null
  }
}

export function bestQuote(rows, now = Date.now()) {
  let best
  for (const r of rows) {
    if (r.status !== 'Quote received' || r.until <= now) continue
    try {
      const size = autoSize(r, r.q, now)
      if (!size) continue
      const t = fits(r, r.q, size, now)
      // Maximize net receive per outgoing atom. Prefer more size at equal rates.
      const improvement = best
        ? BigInt(t.out) * BigInt(best.t.in) - BigInt(best.t.out) * BigInt(t.in)
        : 1n
      if (improvement > 0n || (improvement === 0n && t.n > best.t.n))
        best = { r, size, t }
    } catch {}
  }
  return best
}
