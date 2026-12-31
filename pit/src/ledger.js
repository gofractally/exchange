export const markets = [
  ['BTC', 'Bitcoin', 97421.5, 2.84, 2843, '#f8992d', '₿'],
  ['ETH', 'Ethereum', 3486.18, 1.28, 1670, '#657cea', '♦'],
  ['SOL', 'Solana', 192.67, -2.09, 953, '#151127', '≋'],
  ['PSI', 'Psi', 2.184, 8.62, 532, '#4768df', 'Ψ'],
  ['XRP', 'XRP', 2.394, -1.07, 412, '#292e38', 'X'],
  ['DOGE', 'Dogecoin', 0.34681, 4.52, 299, '#b49642', 'Ð'],
  ['AVAX', 'Avalanche', 38.62, -3.38, 241, '#e84747', '▲'],
  ['LINK', 'Chainlink', 21.73, 2.53, 158, '#305bea', '⬡'],
  ['SUI', 'Sui', 4.274, 6.12, 114, '#509be4', '◊'],
  ['LTC', 'Litecoin', 112.43, -0.62, 98, '#6b86af', 'Ł'],
  ['ADA', 'Cardano', 0.927, 1.33, 83, '#4363ca', '⁜'],
  ['DOT', 'Polkadot', 7.618, -1.65, 74, '#d22d80', '●'],
].map(([symbol, name, price, change, volume, color, glyph], i) => ({
  id: i + 2,
  symbol,
  name,
  price,
  change,
  volume: volume * 1000000,
  color,
  glyph,
}))
export const pair = (m, flip) => (flip ? ['USD', m.symbol] : [m.symbol, 'USD'])
export const tick = (m) => (m.price < 1 ? 5 : m.price < 10 ? 3 : 2)
export const digits = (m, flip) =>
  flip ? Math.max(5, Math.ceil(Math.log10(m.price)) + 5) : tick(m)
export function book(m, flip) {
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
          ((5000 + Math.abs(Math.sin(m.id * 4 + n * 7 + dir)) * 47200) /
            price) *
            1e6,
        ) / 1e6
      sides[flip ? (dir > 0 ? 'buy' : 'sell') : side].push({ price, quantity })
    }
  return sides
}
const precision = (s) => (s === 'USD' ? 2 : 8)
export function atoms(s, value) {
  const d = precision(s)
  if (
    !new RegExp('^[0-9]{1,10}(?:[.][0-9]{1,' + d + '})?$').test(String(value))
  )
    throw Error('Enter a valid ' + s + ' amount with up to ' + d + ' decimals.')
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
    wallet: {
      USD: 5000000,
      ...Object.fromEntries(
        markets.map((m) => [m.symbol, Math.floor((10000 / m.price) * 1e8)]),
      ),
    },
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
    throw Error('Insufficient ' + key + ' or balance out of range.')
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
        token,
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
      throw Error('Deposit more ' + give + ' or reduce the amount.')
    const best = book(m, cmd.flip)[buy ? 'sell' : 'buy'][0]
    const crossed = buy ? +p >= best.price : +p <= best.price
    const label =
      cmd.side.toUpperCase() + ' ' + cmd.amount + ' ' + base + ' at '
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
        label: 'Filled · ' + label + best.price + ' ' + denom,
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
        label: label + p + ' ' + denom,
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
