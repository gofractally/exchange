// Sample TokenInfo fields. The plugin supplies the label verbatim. Names can change.
export const tokens = [
  {
    id: 42,
    label: 'harbor.btc',
    precision: 8,
    color: '#e99530',
    glyph: '₿',
    funds: '0.125',
  },
  {
    id: 18,
    label: 'acme.usd',
    precision: 2,
    color: '#268169',
    glyph: '$',
    funds: '50000',
  },
  {
    id: 53,
    label: 'gateway.eth',
    precision: 8,
    color: '#657cea',
    glyph: '♦',
    funds: '4',
  },
  {
    id: 1,
    label: 'psi',
    precision: 4,
    color: '#4768df',
    glyph: 'Ψ',
    funds: '5000',
  },
  {
    id: 26,
    label: 'mybank.usd-savings',
    precision: 4,
    color: '#ac803d',
    glyph: 'S',
    funds: '10000',
  },
  {
    id: 112,
    label: 'bridge.btc',
    precision: 6,
    color: '#a464de',
    glyph: '₿',
    funds: '0.12',
  },
  {
    id: 7,
    label: 'alice.#7',
    precision: 0,
    color: '#ab5680',
    glyph: '7',
    funds: '100',
  },
  {
    id: 36,
    label: 'ridge.usd',
    precision: 6,
    color: '#3475be',
    glyph: '$',
    funds: '10000',
  },
  {
    id: 115,
    label: 'aurora.gold',
    precision: 3,
    color: '#b49642',
    glyph: '◆',
    funds: '12',
  },
  {
    id: 86,
    label: 'northshore-cooperative.settlement-credit',
    precision: 2,
    color: '#467eab',
    glyph: 'N',
    funds: '3000',
  },
]
const byId = new Map(tokens.map((t) => [t.id, t]))
export const label = (id) => byId.get(id)?.label || 'Token #' + id
export const identified = (id) =>
  label(id).endsWith('#' + id) ? label(id) : label(id) + ' · #' + id
export function precision(id) {
  const token = byId.get(id)
  if (!token) throw Error('Unknown token.')
  return token.precision
}

export const marketKey = (a, b) => (a < b ? a + '-' + b : b + '-' + a)
// wireId is only the short code used by this demo's fixed ad codec.
export const markets = [
  [2, 42, 18, 97421.5, 2.84, 2843],
  [3, 53, 18, 3486.18, 1.28, 1670],
  [4, 1, 26, 2.179, -2.09, 953],
  [5, 1, 18, 2.184, 8.62, 532],
  [6, 112, 1, 44621.31, -1.07, 412],
  [7, 26, 18, 1.0042, 0.32, 299],
  [8, 7, 1, 38.62, -3.38, 241],
  [9, 53, 42, 0.03579, 2.53, 158],
  [10, 115, 36, 2631.88, 6.12, 114],
  [11, 18, 36, 0.9983, -0.62, 98],
  [12, 1, 36, 2.191, 1.33, 83],
  [13, 86, 26, 7.618, -1.65, 74],
].map(([wireId, base, quote, price, change, trades]) => ({
  id: marketKey(base, quote),
  wireId,
  base,
  quote,
  price,
  change,
  trades,
}))
export const pair = (m, flip) => (flip ? [m.quote, m.base] : [m.base, m.quote])
export function matches(m, query) {
  const ids = pair(m)
  return query
    .trim()
    .toLowerCase()
    .split(/[\s/]+/)
    .every((term) =>
      /^#?\d+$/.test(term)
        ? ids.includes(Number(term.replace('#', '')))
        : ids.some((id) => label(id).toLowerCase().includes(term)),
    )
}
export const tick = (m) => (m.price < 2 ? 6 : m.price < 10 ? 4 : 2)
export const digits = (m, flip) =>
  flip ? Math.max(5, Math.ceil(Math.log10(m.price)) + 5) : tick(m)
export function book(m, flip) {
  const scale = 10 ** precision(pair(m, flip)[0])
  const sides = { buy: [], sell: [] }
  for (let n = 0; n < 12; n++)
    for (const side of ['sell', 'buy']) {
      const dir = side === 'sell' ? 1 : -1
      const p = +(m.price * (1 + dir * (0.00052 + n * 0.00058))).toFixed(
        tick(m),
      )
      const price = flip ? Number((1 / p).toFixed(digits(m, true))) : p
      const quantity =
        Math.floor(
          ((5000 + Math.abs(Math.sin(m.wireId * 4 + n * 7 + dir)) * 47200) /
            price) *
            scale,
        ) / scale
      sides[flip ? (dir > 0 ? 'buy' : 'sell') : side].push({ price, quantity })
    }
  return sides
}
export function atoms(s, value) {
  const d = precision(s)
  if (
    !(
      d
        ? new RegExp('^[0-9]{1,10}(?:[.][0-9]{1,' + d + '})?$')
        : /^[0-9]{1,10}$/
    ).test(String(value))
  )
    throw Error(
      'Enter a valid ' + label(s) + ' amount with up to ' + d + ' decimals.',
    )
  const [whole, frac = ''] = String(value).split('.')
  const n = BigInt(whole + frac.padEnd(d, '0'))
  if (!n || n > 9007199254740991n) throw Error('Amount is out of range.')
  return Number(n)
}
export const units = (token, n) => n / 10 ** precision(token)
export function quote(base, denom, amount, price, buy) {
  if (!/^[0-9]{1,10}(?:[.][0-9]{1,12})?$/.test(String(price)))
    throw Error('Check your price.')
  const [whole, frac = ''] = String(price).split('.')
  const divisor = 10n ** BigInt(precision(base) + frac.length)
  const num =
    BigInt(amount) * BigInt(whole + frac) * 10n ** BigInt(precision(denom))
  const n = (num + (buy ? divisor - 1n : 0n)) / divisor
  if (!n || n > 9007199254740991n) throw Error('Order total is out of range.')
  return Number(n)
}
export function initial() {
  return {
    wallet: Object.fromEntries(tokens.map((t) => [t.id, atoms(t.id, t.funds)])),
    balance: {},
    policy: null,
    always: [],
    orders: [],
    history: [],
    revision: 0,
  }
}
export function free(s, token) {
  return s.orders.reduce(
    (n, o) => n - (o.give === token ? o.cost : 0),
    s.balance[token] || 0,
  )
}
function add(map, key, delta) {
  const n = (map[key] || 0) + delta
  if (!Number.isSafeInteger(n) || n < 0)
    throw Error('Insufficient ' + label(key) + ' or balance out of range.')
  map[key] = n
}
export function apply(state, cmd, now = Date.now()) {
  const s = structuredClone(state)
  s.orders = s.orders.filter((o) => o.until > now)
  if (cmd.kind === 'fund') {
    const { token, amount, policy, approval } = cmd
    if (
      !Object.hasOwn(s.wallet, token) ||
      !['once', 'always'].includes(approval)
    )
      throw Error('Transfer declined.')
    if (!s.policy) {
      if (!['Pinned', 'Follow'].includes(policy) || !cmd.read || !cmd.submit)
        throw Error('Review both permissions.')
      s.policy = policy
    } else if (policy) throw Error('Trading account already opened.')
    const n = atoms(token, amount)
    add(s.wallet, token, -n)
    add(s.balance, token, n)
    if (approval === 'always' && !s.always.includes(token)) s.always.push(token)
    s.history.unshift({
      time: now,
      label:
        (policy ? 'Opened alex/pit · ' : '') +
        'Deposited ' +
        amount +
        ' ' +
        identified(token),
    })
  } else if (cmd.kind === 'place') {
    const m = markets.find((m) => m.id === cmd.id)
    if (!s.policy || !m || !['buy', 'sell'].includes(cmd.side))
      throw Error('Enable trading first.')
    const buy = cmd.side === 'buy'
    const [base, denom] = pair(m, cmd.flip)
    const n = atoms(base, cmd.amount)
    const p = cmd.price
    if ((p.split('.')[1] || '').length > digits(m, cmd.flip))
      throw Error('Too many decimals for this price.')
    const total = quote(base, denom, n, p, buy)
    const give = buy ? denom : base,
      take = buy ? base : denom,
      cost = buy ? total : n
    if (cost > free(s, give))
      throw Error('Deposit more ' + label(give) + ' or reduce the amount.')
    const best = book(m, cmd.flip)[buy ? 'sell' : 'buy'][0]
    const crossed = buy ? +p >= best.price : +p <= best.price
    const orderLabel =
      cmd.side.toUpperCase() +
      ' ' +
      cmd.amount +
      ' ' +
      identified(base) +
      ' at '
    if (crossed) {
      if (+cmd.amount > best.quantity)
        throw Error('Exceeds the first sample level. Reduce the size.')
      const paid = quote(
        base,
        denom,
        n,
        best.price.toFixed(digits(m, cmd.flip)),
        buy,
      )
      add(s.balance, give, -(buy ? paid : n))
      add(s.balance, take, buy ? n : paid)
      s.history.unshift({
        time: now,
        label: 'Filled · ' + orderLabel + best.price + ' ' + identified(denom),
      })
    } else {
      if (s.orders.some((o) => o.id === m.id))
        throw Error('Cancel the existing order for this market first.')
      s.orders.push({
        id: m.id,
        side: cmd.side,
        flip: cmd.flip,
        amount: n,
        price: p,
        until: now + 15000,
        give,
        cost,
        label: orderLabel + p + ' ' + identified(denom),
        rev: s.revision + 1,
      })
    }
  } else if (cmd.kind === 'cancel') {
    const o = s.orders.find((o) => o.rev === cmd.rev)
    if (!o) throw Error('This order has expired.')
    s.orders = s.orders.filter((x) => x !== o)
    s.history.unshift({ time: now, label: 'Withdrew · ' + o.label })
  } else if (cmd.kind !== 'sweep') throw Error('Unknown instruction.')
  s.revision++
  s.history.length = Math.min(s.history.length, 32)
  return s
}
