import { tokens, label, book, pair, digits } from './ledger.js'

const paths = {
  search: 'M20.5 20.5 16 16 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  star: 'm12 2 3 6.4 7 .9-5.1 5 1.3 7L12 18l-6.2 3.3 1.3-7-5.1-5 7-.9Z',
  flip: 'M3 7h17l-4-4m5 14H4l4 4',
  back: 'M20 12H4l7-7m0 14-7-7',
  send: 'M3 3 22 12 3 21l3-9zm3 9h16',
  hash: 'M10 3 6 21M18 3l-4 18M3 9h18M2 15h18',
  close: 'M6 6l12 12M6 18 18 6',
  down: 'M6 9l6 6 6-6',
  next: 'm9 6 6 6-6 6',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zm1 0V7a5 5 0 0 1 10 0v3m-5 5v2',
  signal: 'M4 19v-3m5 3v-7m5 7V8m5 11V4',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.5',
  wallet:
    'M4 6h15a2 2 0 0 1 2 2v11H5q-2 0-2-2V6q0-2 2-2l12-2v4m4 5h-5a2 2 0 0 0 0 4h5',
  chat: 'M4 4h16q1 0 1 1v11q0 1-1 1h-9l-6 4v-4H4q-1 0-1-1V5q0-1 1-1z',
  book: 'M3 5h18M3 12h14M3 19h11',
  cross: 'M12 4v16M4 12h16',
}
export const icon = (key, sz = 18) =>
  '<svg aria-hidden="true" width="' +
  sz +
  '" height="' +
  sz +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[key] +
  '"/></svg>'
export const escape = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export function coin(id) {
  const token = tokens.find((t) => t.id === id)
  return `<span aria-hidden="true" class="coin" style="background:${token?.color || '#424959'}">${escape(token?.glyph || '#')}</span>`
}
export function asset(id) {
  return escape(label(id))
}
export function marketName(m, flip) {
  return pair(m, flip).map(asset).join(' / ')
}
export function instrument(m, flip) {
  const [a, b] = pair(m, flip)
  return `<span class="asset"><span class="coins">${coin(a)}${coin(b)}</span><span class="names"><b>${asset(a)}</b><small>${asset(b)}</small></span></span>`
}
export const fmt = (n, d = 2) =>
  n.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })
export const quantity = (n, d = 8) =>
  n.toLocaleString('en-US', { maximumFractionDigits: d })
export const price = (m, flip) =>
  fmt(flip ? 1 / m.price : m.price, digits(m, flip))
export function delta(m, flip) {
  const n = flip ? 100 / (1 + m.change / 100) - 100 : m.change
  return (
    '<span class="' +
    (n < 0 ? 'red' : 'green') +
    '">' +
    (n > 0 ? '+' : '') +
    fmt(n) +
    '%</span>'
  )
}
export function spark(m, flip, k = 's') {
  const dir = (m.change > 0 ? 1 : -1) * (flip ? -1 : 1),
    id = k + m.id
  let rnd = 19 * m.wireId,
    x = 0
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647
  const values = Array.from(
    { length: 55 },
    (_, i) => (x = x * 0.86 + (rand() - 0.5) * 10 + i * 0.08),
  )
  const v = values.map(
    (y, i) => y + (i / 54) * (values[0] + 17 - values.at(-1)),
  )
  const lo = Math.min(...v),
    hi = Math.max(...v)
  const line = v
    .map(
      (y, i) =>
        i * 2 + ',' + (18 - dir * ((y - lo) / (hi - lo) - 0.5) * 29).toFixed(2),
    )
    .join(' ')
  return (
    '<svg class="spark ' +
    (dir > 0 ? 'green' : 'red') +
    '" viewBox="0 0 108 39" preserveAspectRatio="none"><defs><linearGradient id="' +
    id +
    '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon points="0,39 ' +
    line +
    ' 108,39" fill="url(#' +
    id +
    ')"/><polyline points="' +
    line +
    '" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" fill="none"/></svg>'
  )
}
export function avatar(name) {
  let seed = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1000007, 9)
  const color = [
    '#be9cff',
    '#dfa364',
    '#73bbff',
    '#79dbc8',
    '#f4a4c0',
    '#eada75',
    '#92b6ff',
    '#ef9b85',
  ][seed % 8]
  let p = ''
  for (let row = 1; row <= 5; row++)
    for (let col = 1; col <= 3; col++) {
      seed = (seed * 16807) % 2147483647
      if (seed % 2 || (row === 3 && col === 1))
        p +=
          'M' +
          col +
          ' ' +
          row +
          'h1v1h-1zM' +
          (6 - col) +
          ' ' +
          row +
          'h1v1h-1z'
    }
  return (
    '<svg class="avatar" viewBox="0 0 7 7" style="color:' +
    color +
    '"><rect width="7" height="7" fill="currentColor" opacity=".16"/><path fill="currentColor" d="' +
    p +
    '"/></svg>'
  )
}

export function depth(m, flip) {
  const levels = book(m, flip)
  const cumulative = (rows) => {
    let n = 0
    return rows.map((r) => (n += r.quantity))
  }
  const bids = cumulative(levels.buy),
    asks = cumulative(levels.sell)
  const ymax = Math.max(bids.at(-1), asks.at(-1))
  function side(rows, d, col) {
    const points = rows
      .map(
        (n, i) =>
          ' H' +
          (250 + d * (i + 1) * 20.5) +
          ' V' +
          (158 - (n * 140) / ymax).toFixed(2),
      )
      .join('')
    return (
      '<path d="M250 158' +
      points +
      ' V158Z" fill="' +
      col +
      '" fill-opacity=".17"/><path d="M250 158' +
      points +
      '" stroke="' +
      col +
      '" stroke-width="2" fill="none"/>'
    )
  }
  const labels = [
    levels.buy.at(-1).price,
    flip ? 1 / m.price : m.price,
    levels.sell.at(-1).price,
  ]
  return (
    '<div class="row heading"><b>Market depth</b><small>Cumulative ' +
    asset(pair(m, flip)[0]) +
    '</small></div><div class="depth"><svg viewBox="0 0 500 160" preserveAspectRatio="none"><path d="M0 18H500M0 65H500M0 111H500M0 158H500" stroke="#30363c" stroke-dasharray="4 4"/>' +
    side(bids, -1, '#40dca1') +
    side(asks, 1, '#ff7381') +
    '</svg><small>' +
    quantity(ymax, 3) +
    '</small></div><div class="row ticks">' +
    labels.map((x) => '<span>' + fmt(x, digits(m, flip)) + '</span>').join('') +
    '</div>'
  )
}
