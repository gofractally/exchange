import { trader } from './trader.js'
import {
  tokens,
  pair,
  identified,
  atoms,
  units,
  precision,
  matches,
} from './ledger.js'
import {
  list,
  market,
  bridgeMarket,
  BTC,
  PSI,
  name,
  decimal,
  amount,
  terms,
  quoteTerms,
  publicOrder,
  requireThat as check,
  idOf,
} from './protocol.js'
import {
  coin,
  instrument,
  avatar,
  spark,
  icon,
  escape as safe,
  quantity,
  price,
  delta,
} from './visuals.js'
const $ = (id) => document.getElementById(id)
const sheet = $('sheet'),
  root = $('root')
const left = (end) => Math.max(0, Math.ceil((end - Date.now()) / 1000))
const time = (t) =>
  new Date(t).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })
const unit = (id, n) =>
  quantity(decimal(id, n), id === BTC ? 8 : precision(id)) + ' ' + name(id)
const names = (m, f) => pair(m, f).map(name).join(' / ')
const control = (act, txt, cls = '', v = '') =>
  `<button type="button" class="${cls}" data-act="${act}" data-v="${safe(v)}">${txt}</button>`
const small = (x) => `<small>${x}</small>`
const button = (txt, cls = 'primary') =>
  `<button type="submit" class="${cls}">${txt}</button>`
const details = (...rows) =>
  `<div class="summary">${rows.map(([k, v]) => `<div class="row">${k}<b>${v}</b></div>`).join('')}</div>`
const input = (id, title, val, end = '') =>
  `<label class="field">${title}<input id="${id}" inputmode="decimal" value="${safe(val)}" required aria-label="${title}" maxlength="24" autocomplete="off"><span>${end}</span></label>`
const update = (id, html) => {
  const e = $(id)
  if (e && e.preview !== html) {
    e.innerHTML = html
    e.preview = html
  }
}
let app,
  m,
  mode,
  flip = false,
  watch = false,
  query = '',
  side = 'sell',
  sort = 'activity',
  busy = false,
  task,
  noticeId
const favorites = new Set(
  JSON.parse(localStorage.getItem('pit:watch:v2') || '["18-42","1-26"]'),
)
function notice(text) {
  $('toast').textContent = text
  $('toast').className = 'show'
  clearTimeout(noticeId)
  noticeId = setTimeout(() => ($('toast').className = ''), 4100)
}
function clear() {
  sheet.close()
  task = null
}
function dialog(title, body, submit, cap = 'Trading sandbox') {
  task = submit
  sheet.innerHTML = `<div class="row"><small class="cap">${cap}</small>${control('close', icon('close'))}</div><h2>${title}</h2><form id="review">${body}<small id="warn" role="alert"></small></form>`
  sheet.querySelector('[data-act=close]').ariaLabel = 'Close'
  if (!sheet.open) sheet.showModal()
}
async function run(fn) {
  if (busy) return
  busy = true
  document.body.classList.add('working')
  try {
    await fn()
  } catch (e) {
    if (sheet.open && $('warn')) $('warn').textContent = e.message
    else notice(e.message)
  } finally {
    busy = false
    document.body.classList.remove('working')
    draw()
  }
}
function linkTo(x, scope = mode) {
  return (
    '#' +
    (x === bridgeMarket ? 'btc' : scope === 'private' ? 'private' : 'public') +
    (x && x !== bridgeMarket ? '/' + x.id : '')
  )
}
const shortcut = () =>
  `<a class="new-tab" href="/${linkTo(m)}" target="_blank" rel="noopener">${icon('cross', 14)} Open another trader</a>`
function controls() {
  return `<div class="actions">
 <button aria-label="My activity" data-act="activity" title="My activity">${icon('book', 16)}<span>Activity</span><b id="count"></b></button>
 <button aria-label="Balances" data-act="wallet" title="Balances">${icon('wallet', 16)}<span>Balances</span></button>
 </div>`
}
function tabs() {
  return `<div class="switcher live-nav">
 <a class="${mode === 'public' ? 'selected' : ''}" href="${linkTo(m === bridgeMarket ? null : m, 'public')}">Public</a>
 <a class="${mode === 'private' ? 'selected' : ''}" href="${linkTo(m === bridgeMarket ? null : m, 'private')}">${icon('lock', 14)} Private</a>
 <a class="${mode === 'btc' ? 'selected' : ''}" href="#btc">BTC ↔ PSI</a>
 ${!m ? control('watch', icon('star', 15) + '<span>Watchlist</span>', watch ? 'on' : '') : ''}
 ${controls()}
 </div>`
}
function render() {
  if (!app) return
  document.title = 'Pit · ' + (m ? names(m, flip) : 'Markets')
  const marketHeading = m
    ? `<div class="marketbar">
 <a aria-label="Back to markets" href="${linkTo(null, mode === 'btc' ? 'public' : mode)}">${icon('back', 20)}</a>
 <div class="identity"><h2>${names(m, flip)}</h2>${small(
   m === bridgeMarket
     ? 'Bitcoin Core regtest · PSI #1'
     : 'Token ' +
         pair(m, flip)
           .map((id) => '#' + id)
           .join(' / '),
 )}</div>
 ${m === bridgeMarket ? '' : control('flip', icon('flip', 17))}
 <div class="price" id="last"></div></div>`
    : `<div class="title row"><div><h1>${mode === 'private' ? 'Private markets' : 'Markets'}</h1>${small(mode === 'private' ? 'Peer availability · Bilateral quotes' : 'WebRTC orders · Sample price references')}</div>
 <div class="tools"><label class="search">${icon('search', 16)}<input id="search" aria-label="Search assets" placeholder="Token, issuer or #ID" value="${safe(query)}"></label>
 ${control('flip', icon('flip', 16) + ' Flip pairs', 'flip')}</div></div>`
  root.innerHTML = `<main class="live ${m ? 'market' : ''}"><section class="workspace">
 ${marketHeading}${tabs()}
 ${
   m
     ? `<div class="workarea" id="work">
 <div id="tradeArea"><section id="book" class="panel"></section><section id="ticketBox" class="panel"></section></div>
 <div id="lower"></div></div>`
     : `<div class="grid legend" id="legend"></div><div id="pairs"></div>`
 }
 </section>
 <aside><div class="roomname"><div class="hash">${icon('hash', 20)}</div><div><strong>${m ? 'Market chat' : 'Trading floor'}</strong><div id="network"></div></div>
 <button class="quiet" aria-label="About this room" data-act="about">${icon('info')}</button></div>
 <div id="lines" role="log"></div>
 <form id="post"><div class="type"><input id="message" maxlength="240" autocomplete="off" placeholder="Public message to ${m ? 'market' : 'floor'}…" aria-label="Message">
 <button aria-label="Send message">${icon('send', 17)}</button></div>
 <div class="row signed-in"><span>${avatar(app.state.me.name)} ${app.state.me.name} · test wallet</span>${shortcut()}</div></form></aside></main>`
  if ($('search'))
    $('search').oninput = () => {
      query = $('search').value
      draw()
    }
  if ($('ticketBox')) ticket()
  root
    .querySelector('[data-act=flip]')
    ?.setAttribute('aria-label', 'Reverse pair')
  root
    .querySelector('[data-act=watch]')
    ?.setAttribute('aria-label', 'Watchlist')
  draw()
}
function route() {
  if (!app) return
  clear()
  const [kind, slug] = location.hash.slice(1).split('/')
  mode = kind === 'private' ? 'private' : kind === 'btc' ? 'btc' : 'public'
  m = mode === 'btc' ? bridgeMarket : market(slug)
  if (m === bridgeMarket) {
    mode = 'btc'
    flip = false
  }
  side = mode === 'private' ? 'buy' : 'sell'
  query = ''
  render()
}
function floorRows() {
  const privateMode = mode === 'private'
  const ads = app.active()
  const rows = list
    .filter(
      (x) =>
        x !== bridgeMarket &&
        (!watch || favorites.has(x.id)) &&
        matches(x, query),
    )
    .map((x) => {
      const activity = privateMode
        ? app.makers(x).length
        : ads.filter(({ order }) => order.market === x.id).length
      const mult = flip ? 1 / x.price : x.price
      return {
        x,
        activity,
        price: mult,
        change: flip ? 100 / (1 + x.change / 100) - 100 : x.change,
      }
    })
    .sort((a, b) => b[sort] - a[sort] || b.x.trades - a.x.trades)
  const sortButton = (k, word) =>
    control('sort', word + (k === sort ? ' ↓' : ''), k === sort ? 'on' : '', k)
  update(
    'legend',
    `<span>Base / Quote</span><span>Sample 24h</span>${sortButton('price', 'Reference')}${sortButton('change', 'Change')}${sortButton('activity', privateMode ? 'Makers' : 'Orders')}`,
  )
  update(
    'pairs',
    rows
      .map(
        ({
          x,
          activity,
        }) => `<div class="pair"><button class="star ${favorites.has(x.id) ? 'saved' : ''}" data-act="star" data-v="${x.id}" aria-label="Watch ${names(x, flip)}">${icon('star', 16)}</button>
 <a class="grid" href="${linkTo(x)}" title="${pair(x, flip).map(identified).join(' / ')}">${instrument(x, flip)}${spark(x, flip)}<span>${price(x, flip)}</span>${delta(x, flip)}<span class="${activity ? 'green' : 'quiet'}">${activity || '—'}</span></a></div>`,
      )
      .join('') || '<p class="empty">No markets match this filter.</p>',
  )
}
function drawChat() {
  const n = app.mesh.live().length
  update(
    'network',
    `<span class="dot ${n ? 'up' : ''}"></span>Public · ${n} WebRTC peer${n === 1 ? '' : 's'}`,
  )
  const lines = $('lines'),
    bottom = lines.scrollHeight - lines.clientHeight - lines.scrollTop < 60
  const entries = app.messages(m)
  update(
    'lines',
    entries
      .map(
        ({ author, data, time: t }) =>
          `<article>${avatar(app.display(author))}<div><div class="by"><b>${app.display(author)}</b><time>${time(t)}</time></div><div class="body">${safe(data.text)}</div></div></article>`,
      )
      .join('') ||
      `<div class="chat-empty">
 <div class="people">${[...app.mesh.roster.values()]
   .slice(0, 5)
   .map((x) => avatar(x.name))
   .join('')}</div>
 <h3>${n ? 'The room is connected' : 'You’re first on the floor'}</h3><p>${n ? 'Say hello or post a public order. Private quotes stay in your trading panel.' : 'Open a second test wallet to trade with another account over WebRTC.'}</p>
 ${n ? '' : shortcut()}</div>`,
  )
  if (bottom || entries.at(-1)?.author === app.id)
    lines.scrollTop = lines.scrollHeight
}
function draw() {
  if (!app || !$('network')) return
  drawChat()
  const count =
    Object.keys(app.wallet.own).length +
    [...app.threads.values()].filter(app.live).length +
    app.state.swaps.filter((x) => !x.outcome).length
  update('count', String(count || ''))
  if (!m) return floorRows()
  const btc = m === bridgeMarket
  const last = app.state.tape.find((x) => x.order.market === m.id)
  const lastPrice = last
    ? quantity(
        last.order.flip === flip ? +last.order.price : 1 / last.order.price,
        11,
      )
    : btc
      ? 'Regtest'
      : price(m, flip)
  update(
    'last',
    `<strong>${lastPrice}</strong>${small(btc ? 'Block ' + (app.state.height || '—') : last ? 'Last trade' : 'Sample reference')}`,
  )
  if (mode === 'private') {
    privateRows()
    return
  }
  orderBook()
  update('lower', btc ? swaps() : tape())
  const give = pair(m, flip)[side === 'sell' ? 0 : 1]
  update(
    'funds',
    give === BTC ? 'Disposable BTC from regtest' : unit(give, app.free(give)),
  )
  if ($('postOrder')) preview()
}
function empty(h, p) {
  return `<div class="subtle"><strong>${h}</strong>${small(p)}</div>`
}
function plotted(rows) {
  const width = 470,
    mid = 235,
    bottom = 109
  const totals = ['buy', 'sell'].map((side) =>
    rows.filter((r) => r.side === side).reduce((sum, r) => sum + r.size, 0),
  )
  const high = Math.max(...totals, 1e-12)
  const paths = ['buy', 'sell']
    .map((side, i) => {
      let sum = 0
      const data = rows
        .filter((x) => x.side === side)
        .sort((a, b) => (i ? a.price - b.price : b.price - a.price))
      let path = `M${mid} ${bottom}`
      for (const [j, r] of data.entries()) {
        sum += r.size
        path += ` H${mid + ((i ? 1 : -1) * 218 * (j + 0.5)) / data.length} V${bottom - (94 * sum) / high}`
      }
      if (!data.length) return ''
      return `<path d="${path} H${i ? width : 0} V${bottom} Z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.8" class="${i ? 'red' : 'green'}"/>`
    })
    .join('')
  return `<div class="real-depth"><div class="row">${small('Bid depth · ' + quantity(totals[0]))}${small('Ask depth · ' + quantity(totals[1]))}</div><svg viewBox="0 0 470 110" preserveAspectRatio="none"><path d="M0 16H470M0 63H470M235 0V110M0 109H470" stroke="#354047" stroke-dasharray="4 4"/>${paths}</svg></div>`
}
function orderBook() {
  const rows = app
    .active()
    .filter((x) => x.order.market === m.id)
    .map(({ order: o }) => {
      const reverse = o.flip !== flip,
        t = terms(o)
      return {
        o,
        side: reverse ? (o.side === 'buy' ? 'sell' : 'buy') : o.side,
        price: reverse ? 1 / +o.price : +o.price,
        size: reverse ? decimal(t.denom, t.total) : decimal(t.base, t.n),
      }
    })
  const [a, b] = pair(m, flip)
  const section = (side) =>
    rows
      .filter((r) => r.side === side)
      .sort((a, b) => b.price - a.price)
      .map(({ o, price: p, size }) => {
        const mine = o.maker === app.id,
          sign = side === 'sell' ? 'red' : 'green'
        return `<div class="level"><div class="${sign}">${quantity(p, 12)}${small(app.display(o.maker) + ' · ' + left(o.until) + 's')}</div><b>${quantity(size)}</b>
   ${mine ? control('cancel', app.wallet.own[o.id]?.stop ? 'Withdraw' : 'Stopping', 'quiet', o.id) : control('take', side === 'sell' ? 'Buy' : 'Sell', 'pill ' + (side === 'sell' ? 'green' : 'red'), idOf(o))}</div>`
      })
      .join('')
  const waiting = !rows.length
    ? empty(
        'No open orders',
        'Post a price or invite a second trader. Quotes here come from connected wallets.',
      )
    : ''
  const active = Object.values(app.wallet.own).find(
    (e) => e.order.market === m.id,
  )
  update(
    'book',
    `<div class="row"><h3>Order book</h3>${small('Live · ' + rows.length)}</div>
 ${plotted(rows)}
 <div class="level legend"><span>Price${small(name(b))}</span><span>Size${small(name(a))}</span><span>Action</span></div>
 ${section('sell')}${waiting}${section('buy')}
 ${active ? `<div class="subtle">${active.stop ? 'Refreshing for up to ' + left(active.stop) + 's' : 'Withdrawal sent. Signed orders may fill for ' + left(active.order.until) + 's.'}</div>` : ''}`,
  )
}
function tape() {
  const entries = app.state.tape.filter((x) => x.order.market === m.id)
  return `<section class="panel records"><div class="row"><h3>Recent trades</h3>${small('Public fills · This session')}</div>
 ${
   entries
     .slice(0, 12)
     .map(
       (e) =>
         `<div class="row activity"><span>${description(e.order)}</span>${small(time(e.time))}</div>`,
     )
     .join('') ||
   empty(
     'Waiting for the first fill',
     'Only completed public trades appear here.',
   )
 }</section>`
}
function description(o, size = o.size) {
  const t = terms(o, size)
  return `${unit(t.give, t.out)} → ${unit(t.take, t.in)}`
}
function swaps() {
  if (!app.state.btc)
    return empty(
      'Regtest is offline',
      'Start with the isolated Bitcoin Core test runner to enable this market.',
    )
  return `<section class="panel records"><div class="row"><h3>Bitcoin settlement</h3>${small('Two confirmations · Regtest')}</div>
 ${
   app.state.swaps
     .map((s) => {
       const mine = s.seller === app.id,
         pending = Math.max(0, s.locktime - app.state.height)
       const confirmations = s.txid ? app.state.height - s.sentHeight : 0
       const status =
         s.outcome === 'paid'
           ? 'PSI released'
           : s.outcome === 'refunded'
             ? 'PSI refunded'
             : s.txid
               ? confirmations + ' confirmations'
               : 'PSI locked'
       return `<div class="settlement"><div class="row"><strong>${unit(BTC, s.amount)} · ${unit(PSI, s.locked)}</strong><b class="accent">${status}</b></div>
    <p>${s.outcome ? 'Proof accepted in block ' + s.block.slice(0, 16) + '…' : s.txid ? 'Waiting for proof of the winning Bitcoin spend.' : pending ? 'Buyer can broadcast the signed refund in ' + pending + ' blocks.' : 'The refund is now eligible. Either spend can win.'}</p>
    <div class="trade-buttons">
    ${!s.outcome && !s.txid && mine ? control('pay', 'Send BTC', 'pill green', s.id) : ''}
    ${!s.outcome && !s.txid && !mine && !pending ? control('cancelbtc', 'Broadcast refund', 'pill red', s.id) : ''}
    ${!s.outcome && confirmations < 2 ? control('mine', 'Mine 1 block', 'pill', s.id) : ''}
    ${!s.outcome && confirmations >= 2 ? control('resolve', 'Submit proof', 'pill green', s.id) : ''}
    ${control('proof', 'Details', 'quiet', s.id)}</div></div>`
     })
     .join('') ||
   empty(
     'No pending exchanges',
     'The seller signs a delayed refund before PSI is locked. A confirmed Bitcoin spend determines who receives PSI.',
   )
 }</section>`
}
function ticket() {
  const btc = m === bridgeMarket,
    priv = mode === 'private'
  const [a, b] = pair(m, flip)
  const has = priv ? app.availablePrivate(m) : app.state.enabled
  const heading = priv
    ? 'Private quotes'
    : btc
      ? 'Bitcoin regtest'
      : 'Limit order'
  const allow =
    btc && !app.state.btc
      ? 'Start Bitcoin Core'
      : priv
        ? 'Open private balances'
        : 'Enable trading'
  const info = priv
    ? 'Issue private test balances for this pair. Each wallet checks the incoming payment before signing.'
    : btc
      ? 'Deposit test PSI to buy BTC. The seller gets a separate Bitcoin Core wallet with disposable coins.'
      : 'Create a test trading account and choose what to deposit.'
  if (!has || (btc && !app.state.btc)) {
    update(
      'ticketBox',
      `<div class="enable"><div class="key">${icon('lock', 23)}</div><h2>${heading}</h2><p>${info}</p>
    ${control(btc && !app.state.btc ? 'about' : priv ? 'openprivate' : 'fund', allow, 'primary')}${small('Local sandbox · No real funds')}</div>`,
    )
    return
  }
  if (priv) {
    update(
      'ticketBox',
      `<div class="row"><h3>Private balances</h3>${icon('lock', 17)}</div>
   <div id="privateFunds"></div>
   <p>Share availability with members. Only the peers you negotiate with receive your terms.</p>
   <div id="optIn"></div>${small('Funds are checked when the exact fill is selected. A quote does not reserve a balance.')}`,
    )
    return
  }
  const active = Object.values(app.wallet.own).find(
    (e) => e.order.market === m.id,
  )
  const p =
    active?.order.flip === flip
      ? active.order.price
      : btc
        ? '50000'
        : price(m, flip).replaceAll(',', '')
  $('ticketBox').innerHTML =
    `<div class="row"><h3>${heading}</h3>${control('fund', icon('cross', 14) + 'Deposit', 'accent')}</div>
 ${btc ? '<p>List BTC for PSI or accept another seller’s signed order. All Bitcoin activity stays on regtest.</p>' : `<div class="sides">${control('buy', 'Buy', side === 'buy' ? 'buy' : '')}${control('sell', 'Sell', side === 'sell' ? 'sell' : '')}</div>`}
 <div class="row funds">Available <strong id="funds"></strong></div>
 <form id="postOrder">${input('orderPrice', 'Price', p, name(b))}${input('orderSize', 'Amount', active?.order.size || '', name(a))}
 <div class="row funds">Total<span id="orderTotal">—</span></div>
 ${button((side === 'sell' ? 'Offer to sell ' : 'Bid for ') + name(a), 'primary ' + (side === 'sell' ? 'ask' : ''))}
 <small class="note">Firm for 15 seconds. Refreshes for five minutes while open. One full fill per order ID.</small></form>`
  $('postOrder').oninput = preview
}
const draftOrder = () => ({
  market: m.id,
  flip,
  side,
  price: $('orderPrice').value.trim(),
  size: $('orderSize').value.trim(),
})
function preview() {
  try {
    const t = terms(draftOrder())
    update('orderTotal', unit(t.denom, t.total))
  } catch {
    update('orderTotal', '—')
  }
}
function privateRows() {
  const rows = [...app.threads.values()]
    .filter((r) => r.market === m.id)
    .reverse()
  const makers = app.makers(m)
  update(
    'book',
    `<div class="row"><h3>Available to quote</h3>${small('Direct · ' + makers.length)}</div>
 ${makers.map(({ peer }) => `<div class="row activity"><div class="asset">${avatar(app.display(peer))}<b>${app.display(peer)}</b></div>${control('ask', 'Request quote', 'pill green', peer)}</div>`).join('') || empty('No other makers yet', 'Let peers know you are available, or open another trader to negotiate a quote.')}
 <p class="privacy-hint">${icon('lock', 14)} Sizes and prices stay out of the public chat and order book.</p>`,
  )
  update(
    'privateFunds',
    pair(m, flip)
      .map(
        (t) =>
          `<div class="row activity"><span>${identified(t)}</span><b>${quantity(units(t, app.wallet.private[t]?.n || 0))}</b></div>`,
      )
      .join(''),
  )
  const active = app.presence?.market === m.id
  update(
    'optIn',
    control(
      'available',
      active ? 'Stop offering quotes' : 'Offer private quotes',
      active ? 'secondary wide' : 'primary',
    ),
  )
  update(
    'lower',
    `<section class="panel records"><div class="row"><h3>Private requests</h3>${small('Only in this wallet')}</div>
 ${
   rows
     .map((r) => {
       const live = app.live(r),
         status =
           !live &&
           [
             'Request received',
             'Quote requested',
             'Quote received',
             'Quote sent',
             'Review trade',
             'Awaiting approval',
             'Settling',
           ].includes(r.status)
             ? 'Expired'
             : r.status
       const ops = {
         'Request received': ['respond', 'Quote'],
         'Quote received': ['select', 'Choose size'],
         'Review trade': ['approve', 'Review fill'],
       }[status]
       const q = r.q,
         [a, b] = pair(m, r.flip)
       const req = `${r.side === 'buy' ? 'Buy' : 'Sell'} ${safe(r.size)} ${name(a)}`
       return `<div class="settlement"><div class="row"><b>${app.display(r.peer)} · ${status}</b>${small(live ? left(r.until) + 's' : '')}</div>
    <p>${q ? `${safe(q.min)}–${safe(q.max)} ${name(a)} at ${safe(q.price)} ${name(b)}${r.p ? ' · Selected ' + safe(r.size) : ''}` : req}</p>
    <div class="trade-buttons">${ops && live ? control(ops[0], ops[1], 'pill green', r.id) : ''}
    ${live && !['Settling', 'Signing'].includes(status) ? control('decline', 'Decline', 'quiet', r.id) : ''}</div></div>`
     })
     .join('') ||
   empty(
     'No requests yet',
     'The requester picks a size within the maker’s range. Both wallets must authorize the exact exchange.',
   )
 }</section>`,
  )
}
function setup() {
  if (app.wallet.authorized) return fund()
  dialog(
    'Enable trading',
    `<p>Create a disposable trading account. This test grants access to your local wallet only.</p>
 ${details(['Account', app.state.me.name + '/pit'], ['Authority', 'Session wallet'])}
 <label class="choice"><input required type="checkbox" id="read">Read token labels and test balances</label>
 <label class="choice"><input required type="checkbox" id="write">Submit signed test trades as ${app.state.me.name}/pit</label>
 ${button('Continue')}`,
    fund,
  )
}
function fund() {
  const preferred =
    m && m !== bridgeMarket ? pair(m, flip)[side === 'sell' ? 0 : 1] : PSI
  dialog(
    'Deposit test funds',
    `<p>Only your test trading balance can be used for public orders.</p>
 <label class="field">Token<select id="fundToken">${tokens.map((t) => `<option value="${t.id}" ${preferred === t.id ? 'selected' : ''}>${identified(t.id)}</option>`).join('')}</select></label>
 ${input('fundAmount', 'Amount', '', '')}
 <div id="left" class="funds"></div>${button('Review deposit')}`,
    () => {
      const token = +$('fundToken').value,
        value = $('fundAmount').value.trim(),
        n = atoms(token, value)
      check(
        n <= app.state.wallet[token],
        'Deposit exceeds the test wallet balance',
      )
      const submit = async (remember) => {
        await app.deposit(token, value, remember)
        clear()
        render()
        notice('Test account funded')
      }
      if (app.wallet.always.includes(token)) return submit(false)
      dialog(
        'Approve transfer?',
        `${details(['From', app.state.me.name], ['To', app.state.me.name + '/pit'], ['Token', identified(token)], ['Amount', quantity(units(token, n))])}
   ${button('Allow once')}${control('always', 'Always allow', 'secondary wide')}${control('close', 'Decline', 'quiet wide')}
   <small>Always allow remembers only this token and test account in this tab.</small>`,
        () => submit(false),
        'Tokens · Local permission',
      )
      $('review').querySelector('[data-act=always]').onclick = (e) => {
        e.stopPropagation()
        run(() => submit(true))
      }
    },
  )
  $('fundToken').onchange = () => {
    const token = +$('fundToken').value,
      available = app.state.wallet[token]
    $('fundAmount').value = String(units(token, Math.floor(available / 2)))
    $('left').textContent = 'Available · ' + unit(token, available)
  }
  $('fundToken').onchange()
}
function privateSetup() {
  const [a, b] = pair(m, flip)
  dialog(
    'Open private balances',
    `<p>Generate separate test balances for these assets. The node records commitments. This tab stores the openings locally.</p>
 ${details(['Base', identified(a)], ['Quote', identified(b)])}
 <label class="choice"><input required type="checkbox" id="allowPrivate">Allow this tab to create and use private test balances.</label>
 ${button('Open balances')}<small class="note">Test accounts only. This browser preview has no production Vault recovery.</small>`,
    async () => {
      await app.privateAccount(m)
      clear()
      render()
    },
    'Private Pit · Test funds',
  )
}
function wallet() {
  const funds = app.state.funds,
    privateFunds = app.wallet.private
  const rows = (table, priv) =>
    Object.entries(table)
      .map(
        ([t, n]) =>
          `<div class="row activity"><span>${identified(+t)}</span><b>${quantity(units(+t, priv ? n.n : app.free(+t)))}</b></div>`,
      )
      .join('') || small('No deposits yet.')
  dialog(
    app.state.me.name + '/pit',
    `<h3>Available for public orders</h3>${rows(funds, false)}
 <h3>Private test balances</h3>${rows(privateFunds, true)}
 ${control('fund', 'Deposit test funds', 'primary')}${control('activity', 'View activity', 'quiet wide')}`,
  )
}
function activity() {
  const ongoing = Object.values(app.wallet.own)
    .map(
      ({ order: o }) =>
        `<div class="row activity"><a href="${linkTo(market(o.market), 'public')}">${description(o)}</a>${control('cancel', 'Withdraw', 'accent', o.id)}</div>`,
    )
    .join('')
  const rfqs = [...app.threads.values()]
    .filter(app.live)
    .map(
      (r) =>
        `<a class="row activity" href="${linkTo(market(r.market), 'private')}">${r.status} · ${app.display(r.peer)} ${icon('next')}</a>`,
    )
    .join('')
  const history = app.state.history
    .map((h) => {
      const info =
        h.kind === 'deposit'
          ? 'Deposit · ' + unit(h.token, h.n)
          : h.kind === 'private'
            ? 'Private exchange · ' + app.display(h.peer)
            : h.kind === 'locked'
              ? 'PSI locked · ' + description(h.order)
              : h.kind === 'trade'
                ? 'Public fill · ' + description(h.order)
                : (h.kind === 'paid' ? 'Released ' : 'Refunded ') +
                  unit(PSI, h.locked)
      return `<div class="row activity">${info}${small(time(h.time))}</div>`
    })
    .join('')
  dialog(
    'My activity',
    `<h3>Active</h3>${ongoing + rfqs || small('No open orders or requests.')}
 ${app.state.swaps.length ? '<p><a class="accent" href="#btc">Review Bitcoin settlement →</a></p>' : ''}<h3>Completed</h3>${history || small('Activity will appear here.')}`,
  )
}
function reviewOrder() {
  const o = draftOrder(),
    t = terms(o),
    btc = m === bridgeMarket
  const prior = Object.values(app.wallet.own).find(
    (x) => x.order.market === m.id,
  )
  dialog(
    prior ? 'Replace advertisement?' : 'Publish firm order?',
    `${details(['You give', unit(t.give, t.out)], ['You receive', unit(t.take, t.in)], ['Unit price', o.price + ' ' + name(t.denom)])}
 <p>Anyone can take this entire order. Each signature lasts 15 seconds. This tab refreshes it for up to five minutes. Withdrawing stops refreshes.</p>
 ${prior ? '<p>Older signatures can still fill until expiry. Only one revision can settle.</p>' : ''}
 ${btc ? '<p>Use test BTC only. On a fill the test node signs a delayed return of your BTC. You approve sending BTC after PSI locks.</p>' : ''}
 ${button('Sign and publish')}`,
    async () => {
      await app.place(o)
      clear()
      notice('Signed order published')
    },
  )
}
function take(key) {
  const rec = app.active().find((e) => idOf(e.order) === key)
  check(rec, 'Order expired')
  const t = publicOrder(rec.order),
    btc = t.give === BTC
  dialog(
    btc ? 'Lock test PSI?' : 'Confirm full fill',
    `${details(['Counterparty', app.display(rec.order.maker)], ['You give', unit(t.take, t.in)], ['You receive', unit(t.give, t.out)], ['Valid until', time(rec.order.until)])}
 <p>${btc ? 'The test node verifies a signed, delayed Bitcoin return before locking PSI. A confirmed payment or competing spend must be proven to release the lock.' : 'Both transfers settle together in the test ledger. No partial fills on a firm order.'}</p>
 ${button(btc ? 'Sign and lock PSI' : 'Sign and fill')}`,
    async () => {
      await app.fill(rec)
      clear()
      notice(
        btc ? 'PSI locked · See settlement below' : 'Both transfers settled',
      )
    },
  )
}
function rfq(act, r, peer) {
  const [a, b] = pair(m, r?.flip ?? flip)
  if (act === 'ask') {
    if (!app.availablePrivate(m)) return privateSetup()
    dialog(
      'Request a quote',
      `<p>Only ${app.display(peer)} will receive your request.</p><label class="field">I want to<select id="direction"><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
   ${input('askSize', 'Amount', '', name(a))}${button('Send private request')}`,
      async () => {
        await app.request(
          peer,
          m,
          flip,
          $('direction').value,
          $('askSize').value,
        )
        clear()
      },
      'Private · Direct WebRTC',
    )
    return
  }
  check(r && app.live(r), 'This request has expired')
  const from = app.display(r.peer)
  if (act === 'respond') {
    dialog(
      'Quote for ' + from,
      `<p>${from} wants to ${r.side} ${safe(r.size)} ${name(a)}. You would ${r.side === 'buy' ? 'sell' : 'buy'}.</p>
   ${input('quotePrice', 'Price', price(m, r.flip).replaceAll(',', ''), name(b))}
   ${input('minimum', 'Minimum', r.size, name(a))}${input('maximum', 'Maximum', r.size, name(a))}
   ${button('Send signed quote')}`,
      async () => {
        await app.quote(
          r,
          $('quotePrice').value,
          $('minimum').value,
          $('maximum').value,
        )
        clear()
      },
      'Private · Valid for 60 seconds',
    )
  } else if (act === 'select') {
    dialog(
      'Select your fill',
      `<p>${from} will ${r.q.side} ${safe(r.q.min)}–${safe(r.q.max)} ${name(a)} at ${safe(r.q.price)} ${name(b)}.</p>
   ${input('selected', 'Amount', r.q.max, name(a))}<div id="exact"></div>
   <p>Your wallet will sign this exact exchange only if the peer approves and the incoming amount verifies.</p>
   ${button('Authorize selected size')}`,
      async () => {
        await app.select(r, $('selected').value)
        clear()
      },
      'Private · Conditional consent',
    )
    $('selected').oninput = () => {
      try {
        const t = quoteTerms(r.q, $('selected').value)
        update(
          'exact',
          details(
            ['You give', unit(t.take, t.in)],
            ['You receive', unit(t.give, t.out)],
          ),
        )
      } catch {
        update('exact', small('Select a size within the quoted range.'))
      }
    }
    $('selected').oninput()
  } else {
    const t = quoteTerms(r.q, r.size)
    dialog(
      'Approve exact exchange?',
      `${details(['Peer', from], ['You give', unit(t.give, t.out)], ['You receive', unit(t.take, t.in)])}
   <p>Your wallet verified the incoming amount and the peer’s debit proof. The node checks both current balances again at settlement.</p>
   ${button('Sign exchange')}`,
      async () => {
        await app.approve(r)
        clear()
      },
      'Private · Proof checked',
    )
  }
}
function act(action, v) {
  switch (action) {
    case 'close':
      return clear()
    case 'wallet':
      return wallet()
    case 'activity':
      return activity()
    case 'fund':
      return setup()
    case 'flip':
      flip = !flip
      return render()
    case 'watch':
      watch = !watch
      return render()
    case 'sort':
      sort = v
      return floorRows()
    case 'star':
      if (favorites.has(v)) favorites.delete(v)
      else favorites.add(v)
      localStorage.setItem('pit:watch:v2', JSON.stringify([...favorites]))
      return floorRows()
    case 'buy':
    case 'sell':
      side = action
      ticket()
      return draw()
    case 'openprivate':
      return privateSetup()
    case 'available':
      return app.offerAvailability(app.presence?.market === m.id ? null : m)
    case 'ask':
    case 'respond':
    case 'select':
    case 'approve':
      return rfq(action, app.threads.get(v), v)
    case 'decline':
      return app.decline(app.threads.get(v))
    case 'cancel':
      clear()
      return app.cancel(v)
    case 'take':
      if (!app.state.enabled) return setup()
      return take(v)
    case 'about':
      return dialog(
        'Test trading floor',
        `<p>Each new tab is a test account. Trade public orders, negotiate confidential fills or exchange disposable BTC for test PSI. Only connected browsers receive the room feed.</p>
 <p>This loopback test node handles membership, signaling and settlement. Private balances live in this tab. All balances disappear when the node resets. No real funds or production accounts are connected.</p>
 <p>Bitcoin Core regtest · ${app.state.btc ? 'Running' : 'Offline'}</p>
 ${shortcut()}<p><a class="accent" href="/sample">Explore the sample book →</a></p>`,
      )
    case 'proof':
    case 'pay':
    case 'cancelbtc':
    case 'mine':
    case 'resolve': {
      const s = app.state.swaps.find((s) => s.id === v)
      check(s, 'Unknown Bitcoin trade')
      if (action === 'proof')
        return dialog(
          'Bitcoin evidence',
          `<p>Transaction identifiers on the disposable regtest chain.</p>
   ${details(['Output', s.anchor], ['Buyer address', s.destination], ['Expected TXID', s.payment], ['Locktime', s.locktime], ['Fee', s.fee + ' sat'], ['Winning TXID', s.txid || 'Pending'], ['Block', s.block || 'Pending'])}
   <details><summary>Signed refund transaction</summary><code>${s.refund}</code></details>`,
        )
      if (action === 'mine' || action === 'resolve')
        return app.bitcoin(s, action)
      const cancel = action === 'cancelbtc'
      return dialog(
        cancel ? 'Broadcast the return?' : 'Release native test BTC?',
        `<p>${cancel ? 'This transaction returns Bitcoin to the seller. The confirmed winning transaction determines who receives PSI.' : 'The test node has locked PSI. The seller’s Bitcoin Core wallet will sign the exact payment to the buyer.'}</p>
    ${details(['Amount', unit(BTC, s.amount)], ['Locked', unit(PSI, s.locked)], ['Payment TXID', s.payment])}
    ${button(cancel ? 'Broadcast cancellation' : 'Sign and send BTC')}`,
        async () => {
          await app.bitcoin(s, cancel ? 'cancel' : 'pay')
          clear()
        },
        'Bitcoin Core · Regtest only',
      )
    }
  }
}
export async function start() {
  root.innerHTML = '<p class="empty">Connecting to the local trading floor…</p>'
  try {
    app = await trader(draw, notice)
  } catch (e) {
    root.innerHTML = `<section class="enable"><h2>Trading floor unavailable</h2><p>${safe(e.message)}</p><a class="accent" href="/sample">Explore the sample market</a></section>`
    return
  }
  document.addEventListener('submit', (e) => {
    e.preventDefault()
    if (e.target.id === 'post') {
      const text = $('message').value.trim()
      if (text)
        run(async () => {
          await app.chat(m, text)
          $('message').value = ''
        })
    } else if (e.target.id === 'postOrder') run(reviewOrder)
    else if (e.target.id === 'review' && task) run(task)
  })
  document.addEventListener('click', (e) => {
    if (e.target.closest('dialog a')) clear()
    const btn = e.target.closest('[data-act]')
    if (btn) run(() => act(btn.dataset.act, btn.dataset.v))
  })
  window.addEventListener('hashchange', route)
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
  route()
}
