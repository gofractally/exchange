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
  nativeMarkets,
  nativeAsset,
  BTC,
  PSI,
  name,
  decimal,
  amount,
  terms,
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
  quantity(decimal(id, n), nativeAsset(id) ? 8 : precision(id)) + ' ' + name(id)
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
    (x?.coin ? x.coin : scope === 'private' ? 'private' : 'public') +
    (x && !x.coin ? '/' + x.id : '')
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
 <a class="${mode === 'public' ? 'selected' : ''}" href="${linkTo(m?.coin ? null : m, 'public')}">Public</a>
 <a class="${mode === 'private' ? 'selected' : ''}" href="${linkTo(m?.coin ? null : m, 'private')}">${icon('lock', 14)} Private</a>
 <a class="${mode === 'btc' ? 'selected' : ''}" href="#btc">Native ↔ PSI</a>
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
   m?.coin
     ? m.coin.toUpperCase() + ' regtest · PSI #1'
     : 'Token ' +
         pair(m, flip)
           .map((id) => '#' + id)
           .join(' / '),
 )}</div>
 ${m?.coin ? '' : control('flip', icon('flip', 17))}
 <div class="price" id="last"></div></div>`
    : `<div class="title row"><div><h1>${mode === 'private' ? 'Private markets' : 'Markets'}</h1>${small(mode === 'private' ? 'Peer availability · Bilateral quotes' : 'WebRTC orders · Sample price references')}</div>
 <div class="tools"><label class="search">${icon('search', 16)}<input id="search" aria-label="Search assets" placeholder="Token, issuer or #ID" value="${safe(query)}"></label>
 ${control('flip', icon('flip', 16) + ' Flip pairs', 'flip')}</div></div>`
  root.innerHTML = `<main class="live ${m ? 'market' : ''}"><section class="workspace">
 ${marketHeading}${tabs()}
 ${
   m?.coin
     ? `<div class="native-switch">${nativeMarkets.map((n) => `<a class="pill ${m === n ? 'green' : ''}" href="#${n.coin}">${n.coin.toUpperCase()}</a>`).join('')}
 ${m !== bridgeMarket ? `<a class="accent" href="#wallet/${m.coin}">${m.coin.toUpperCase()} wallet →</a>` : ''}</div>`
     : ''
 }
 ${
   m
     ? `<div class="workarea" id="work">
 <div id="progress" aria-live="polite"></div><div id="tradeArea"><section id="book" class="panel"></section><section id="ticketBox" class="panel"></section></div>
 <div id="lower"></div></div>`
     : `<div class="grid legend" id="legend"></div><div id="pairs"></div>`
 }
 </section>
 <aside><div class="roomname"><div class="hash">${icon('hash', 20)}</div><div><strong>${m ? 'Market chat' : 'Trading floor'}</strong><div id="network"></div></div>
 <button class="quiet" aria-label="About this room" data-act="about">${icon('info')}</button></div>
 <div id="lines" role="log"></div>
 <form id="post"><div class="type"><input id="message" maxlength="240" autocomplete="off" placeholder="Public message to ${m ? 'market' : 'floor'}…" aria-label="Message">
 <button aria-label="Send message">${icon('send', 17)}</button></div>
 <div class="row signed-in"><span>${avatar(app.state.me.name)} ${app.state.me.name} · test wallet</span><span id="second"></span></div></form></aside></main>`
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
  $('toast').className = ''
  const [kind, slug] = location.hash.slice(1).split('/')
  const n = nativeMarkets.find(
    (v) => v.coin === (kind === 'wallet' ? slug : kind),
  )
  if (kind === 'wallet' && n && n !== bridgeMarket) {
    document.title = n.title + ' · Regtest wallet'
    root.innerHTML = '<main id="native-wallet"></main>'
    const holder = $('native-wallet')
    if (!app.state.networks.includes(n.coin)) {
      holder.innerHTML =
        '<div class="empty">Test node offline. <a href="#public">Back to Pit</a></div>'
      return
    }
    import('/vendor/native/screen.mjs')
      .then(({ showWallet }) =>
        showWallet(holder, {
          coin: n.coin,
          session: app.state.chain + '-' + app.id,
          request: (command) => app.coinCommand(n.coin, command),
          marketURL: '#' + n.coin,
          switchURL: (c) => '#wallet/' + c,
        }),
      )
      .catch((e) => {
        holder.innerHTML = `<div class="empty">${safe(e.message)} · <a href="#${n.coin}">Back to market</a></div>`
      })
    return
  }
  mode = kind === 'private' ? 'private' : n ? 'btc' : 'public'
  m = n || market(slug)
  if (m?.coin) {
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
      (x) => !x.coin && (!watch || favorites.has(x.id)) && matches(x, query),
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
  update(
    'second',
    app.mesh.live().length
      ? shortcut()
      : '<a class="new-tab" href="/sample">Explore the sample book →</a>',
  )
  const count =
    Object.keys(app.wallet.own).length +
    (app.job?.running ? 1 : 0) +
    app.state.swaps.filter((x) => !x.outcome).length
  update('count', String(count || ''))
  if (!m) return floorRows()
  const btc = m?.coin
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
    `<strong>${lastPrice}</strong>${small(btc ? 'Block ' + (app.state.heights[m.coin] || '—') : last ? 'Last trade' : 'Sample reference')}`,
  )
  const progress = app.progress
  const show =
    progress &&
    progress.market === m.id &&
    mode !== 'private' &&
    (progress.canStop || Date.now() - progress.at < 6500)
  update(
    'progress',
    show
      ? `<div class="tracking row"><span><b>${safe(progress.stage)}</b>${small(safe(progress.detail))}</span>${progress.canStop ? control('stop', 'Cancel', 'pill') : ''}</div>`
      : '',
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
    give === BTC
      ? 'Disposable BTC from regtest'
      : nativeAsset(give)
        ? unit(give, app.state.credit[m.coin] || 0)
        : unit(give, app.free(give)),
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
        return `<div class="level"><div class="${sign}">${quantity(p, 12)}${small(app.display(o.maker) + ' · ' + left(o.until) + 's')}</div><b>${quantity(size, 12)}${small('Total · ' + quantity(decimal(b, terms(o).give === b ? terms(o).out : terms(o).in), 12))}</b>
   ${mine ? control('cancel', app.wallet.own[o.id]?.stop ? 'Withdraw' : 'Stopping', 'quiet', o.id) : control('take', side === 'sell' ? 'Buy' : 'Sell', 'pill ' + (side === 'sell' ? 'green' : 'red'), idOf(o) + ':' + o.rev)}</div>`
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
  if (!app.state.networks.includes(m.coin))
    return empty(
      'Regtest is offline',
      'Start the isolated full node to enable this market.',
    )
  return `<section class="panel records"><div class="row"><h3>${m.title} settlement</h3>${small('Two confirmations · Regtest')}</div>
 ${
   app.state.swaps
     .filter((s) => s.coin === m.coin)
     .map((s) => {
       const pending = Math.max(0, s.locktime - app.state.heights[m.coin])
       const confirmations = s.txid
         ? app.state.heights[m.coin] - s.sentHeight
         : 0
       const status =
         s.outcome === 'paid'
           ? 'PSI released'
           : s.outcome === 'refunded'
             ? 'PSI refunded'
             : s.txid
               ? confirmations + ' / 2 confirmations'
               : 'PSI locked'
       return `<div class="settlement"><div class="row"><strong>${unit(m.base, s.amount)} · ${unit(PSI, s.locked)}</strong><b class="accent">${status}</b></div>
    <p>${s.outcome ? 'Proof accepted in block ' + s.block.slice(0, 16) + '…' : s.problem || (s.txid ? (s.txid === s.payment ? 'Payment sent' : 'Return sent') + ' · Watching for the inclusion proof.' : pending ? 'Waiting for automatic payment. Recovery in ' + pending + ' blocks.' : 'Submitting the signed return.')}</p>
    <div class="trade-buttons">
    ${control('proof', 'Details', 'quiet', s.id)}</div></div>`
     })
     .join('') ||
   empty(
     'No pending exchanges',
     'The signed return is checked before PSI locks. A proven spend determines who receives PSI.',
   )
 }</section>`
}
function ticket() {
  const btc = m?.coin,
    priv = mode === 'private'
  const [a, b] = pair(m, flip)
  const has = priv ? app.availablePrivate(m) : app.state.enabled
  if (
    btc &&
    m !== bridgeMarket &&
    app.state.networks.includes(m.coin) &&
    app.state.credit[m.coin] == null
  ) {
    update(
      'ticketBox',
      `<div class="enable"><h2>${m.title} wallet</h2><p>Open a regtest wallet to receive ${m.coin.toUpperCase()}. Use confirmed wallet funds to sell, or deposit test PSI to buy.</p><a class="primary" href="#wallet/${m.coin}">Open wallet</a></div>`,
    )
    return
  }
  const heading = priv
    ? 'Private quotes'
    : btc
      ? m.title + ' regtest'
      : 'Limit order'
  const allow =
    btc && !app.state.networks.includes(m.coin)
      ? 'Start the test node'
      : priv
        ? 'Open private balances'
        : 'Enable trading'
  const info = priv
    ? 'Issue private test balances for this pair. Each wallet checks the incoming payment before signing.'
    : btc
      ? 'Deposit test PSI to buy BTC. The seller gets a separate Bitcoin Core wallet with disposable coins.'
      : 'Create a test trading account and choose what to deposit.'
  if (!has || (btc && !app.state.networks.includes(m.coin))) {
    update(
      'ticketBox',
      `<div class="enable"><div class="key">${icon('lock', 23)}</div><h2>${heading}</h2><p>${info}</p>
    ${control(btc && !app.state.networks.includes(m.coin) ? 'about' : priv ? 'openprivate' : 'fund', allow, 'primary')}${small('Local sandbox · No real funds')}</div>`,
    )
    return
  }
  if (priv) {
    const j = app.job
    if (j?.running) {
      $('ticketBox').innerHTML =
        `<h3>Active instruction</h3><div id="instruction"></div>`
      return
    }
    $('ticketBox').innerHTML = `<h3>Private trade</h3>
    <div class="sides">${control('buy', 'Buy', side === 'buy' ? 'buy' : '')}${control('sell', 'Sell', side === 'sell' ? 'sell' : '')}</div>
    <form id="privateOrder">
    <label class="field">Order<select id="kind"><option value="limit">Limit</option><option value="market">Market</option><option value="stand">Stand ready to quote</option></select></label>
    ${input('askSize', 'Amount', '', name(a))}
    <label class="field">Min fill<input id="minSize" aria-label="Minimum fill" placeholder="Full size" inputmode="decimal" maxlength="24"><span>${name(a)}</span></label>
    <div id="guard"></div><div id="privateAction"></div></form>`
    $('kind').onchange = () => {
      const k = $('kind').value,
        buy = side === 'buy',
        stand = k === 'stand'
      update(
        'guard',
        input(
          'guardValue',
          k === 'market'
            ? buy
              ? 'Max spend'
              : 'Min return'
            : stand
              ? 'Quote price'
              : buy
                ? 'Max price'
                : 'Min price',
          '',
          name(b),
        ),
      )
      update(
        'privateAction',
        button(
          stand ? 'Start automatic quotes' : (buy ? 'Buy ' : 'Sell ') + name(a),
          'primary ' + (buy ? '' : 'ask'),
        ) +
          `<small class="note">${stand ? 'Automatically answer one request at a time at your price for up to five minutes. Stops after one fill.' : 'Compare up to eight direct replies for 1.5 seconds. The best eligible price wins a single fill within 10 seconds.'}${k === 'market' ? ' The total protection scales with the filled size.' : ''}</small>`,
      )
    }
    $('kind').onchange()
    return
  }
  const active = Object.values(app.wallet.own).find(
    (e) => e.order.market === m.id,
  )
  const p =
    active?.order.flip === flip
      ? active.order.price
      : btc
        ? String(m.price)
        : price(m, flip).replaceAll(',', '')
  $('ticketBox').innerHTML =
    `<div class="row"><h3>${heading}</h3>${control('fund', icon('cross', 14) + 'Deposit', 'accent')}</div>
 <div class="sides">${control('buy', 'Buy', side === 'buy' ? 'buy' : '')}${control('sell', 'Sell', side === 'sell' ? 'sell' : '')}</div>
 ${btc ? (side === 'sell' ? '<p>On a fill, this tab sends test coins after PSI locks. Recovery and proof submission run automatically.</p>' : '<p>Take the cheapest matching offer at or below this price. Pit checks recovery before locking test PSI.</p>') : ''}
 <div class="row funds">${btc && side === 'sell' && m !== bridgeMarket ? 'Largest spend after fees' : 'Available'} <strong id="funds"></strong></div>
 <form id="postOrder">${input('orderPrice', 'Price', p, name(b))}${input('orderSize', 'Amount', active?.order.size || '', name(a))}
 <div class="row funds">Total<span id="orderTotal">—</span></div>
 ${button((side === 'sell' ? 'Offer to sell ' : btc ? 'Buy now · ' : 'Bid for ') + name(a), 'primary ' + (side === 'sell' ? 'ask' : ''))}
 <small class="note">${btc && side === 'buy' ? 'Exact size only. No matching offer means no trade.' : (btc ? '' : 'Takes a full match at your limit or better first. ') + 'Firm for 15 seconds. Refreshes for five minutes. One fill across revisions.'}</small></form>`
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
  const makers = app.makers(m),
    j = app.job
  if (app.availablePrivate(m) && !!$('instruction') !== !!j?.running) ticket()
  const names = makers
    .map(
      ({ peer }) =>
        `<div class="row activity"><div class="asset">${avatar(app.display(peer))}<b>${app.display(peer)}</b></div><small>Online</small></div>`,
    )
    .join('')
  const balance = app.availablePrivate(m)
    ? `<div class="row"><h3>Private balances</h3>${icon('lock', 16)}</div><div id="privateFunds">${pair(
        m,
        flip,
      )
        .map(
          (t) =>
            `<div class="row activity"><span>${identified(t)}</span><b>${quantity(units(t, app.wallet.private[t].n), precision(t))}</b></div>`,
        )
        .join('')}</div>`
    : ''
  update(
    'book',
    `${balance}<div class="row"><h3>Available to quote</h3>${small('Direct · ' + makers.length)}</div>
    ${names || empty('No other makers yet', 'Open another trader and select “Stand ready to quote” on the other side.')}
    <p class="privacy-hint">${icon('lock', 14)} Only peers you ask receive size and direction. Your price protection stays in this wallet.</p>`,
  )
  if (j?.running) {
    const [a, b] = pair(market(j.market), j.flip),
      status = app.live(j.winner || {}) ? j.winner.status : j.status
    update(
      'instruction',
      `<div class="row activity"><b class="accent">${status}</b>${small(left(j.until) + 's')}</div>
      ${details(['Order', (j.side === 'buy' ? 'Buy ' : 'Sell ') + safe(j.size) + ' ' + name(a)], ['Minimum', safe(j.minimum) + ' ' + name(a)], [j.limit ? 'Price' : j.side === 'buy' ? 'Max spend' : 'Min return', safe(j.limit || j.budget) + ' ' + name(b)])}
      <p>${j.kind === 'stand' ? 'This tab automatically quotes your terms. One successful fill stops quoting.' : 'Collecting prices and verifying both payments automatically.'}</p>
      ${app.cancellable() ? control('stopPrivate', 'Cancel', 'secondary wide') : small('Signed · Waiting for settlement')}`,
    )
  }
  const rows = [...app.threads.values()]
    .filter((r) => r.market === m.id)
    .reverse()
  update(
    'lower',
    `<section class="panel records"><div class="row"><h3>Private activity</h3><b class="accent" role="status">${j?.market === m.id ? j.status : 'Only in this wallet'}</b></div>
    ${
      rows
        .map((r) => {
          const [a, b] = pair(m, r.flip),
            q = r.q
          const status =
            !app.live(r) &&
            r.until <= Date.now() &&
            [
              'Quote sent',
              'Request received',
              'Quote requested',
              'Quote received',
              'Verifying fill',
              'Checking payments',
              'Settling',
              'Signing',
            ].includes(r.status)
              ? 'Expired'
              : r.status
          return `<div class="settlement"><div class="row"><b>${app.display(r.peer)} · ${status}</b>${small(app.live(r) ? left(r.until) + 's' : '')}</div>
      <p>${q ? `${safe(q.min)}–${safe(q.max)} ${name(a)} at ${safe(q.price)} ${name(b)}${r.p ? ' · Selected ' + safe(r.size) : ''}` : `Requested ${safe(r.size)} ${name(a)}`}</p></div>`
        })
        .join('') ||
      empty(
        'No requests yet',
        'Set your limits once. The wallets negotiate, verify both incoming payments and sign the exchange.',
      )
    }</section>`,
  )
}
function privateOrder() {
  const size = $('askSize').value.trim(),
    kind = $('kind').value,
    value = $('guardValue').value.trim()
  return app.startPrivate({
    kind,
    side,
    market: m.id,
    flip,
    size,
    minimum: $('minSize').value.trim() || size,
    limit: kind !== 'market' ? value : '',
    budget: kind === 'market' ? value : '',
  })
}
function setup(token) {
  if (app.wallet.authorized) return fund(token)
  dialog(
    'Enable trading',
    `<p>Create a disposable trading account. This test grants access to your local wallet only.</p>
 ${details(['Account', app.state.me.name + '/pit'], ['Authority', 'Session wallet'])}
 <label class="choice"><input required type="checkbox" id="read">Read token labels and test balances</label>
 <label class="choice"><input required type="checkbox" id="write">Submit signed test trades as ${app.state.me.name}/pit</label>
 ${button('Continue')}`,
    () => fund(token),
  )
}
function fund(token) {
  const preferred =
    token ?? (m && !m.coin ? pair(m, flip)[side === 'sell' ? 0 : 1] : PSI)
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
  const instruction = app.job?.running
    ? `<a class="row activity" href="${linkTo(market(app.job.market), 'private')}">Private · ${app.job.status} ${icon('next')}</a>`
    : ''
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
    `<h3>Active</h3>${ongoing + instruction + rfqs || small('No open orders or requests.')}
 ${app.state.swaps.length ? '<p><a class="accent" href="#btc">Review Bitcoin settlement →</a></p>' : ''}<h3>Completed</h3>${history || small('Activity will appear here.')}`,
  )
}
async function placeOrder() {
  const result = await app.place(draftOrder())
  if (result === 'posted') notice('Signed order published')
}
function take(key) {
  const rec = app
    .active()
    .find((e) => idOf(e.order) + ':' + e.order.rev === key)
  check(rec, 'Order changed or expired. Check the current price.')
  const t = publicOrder(rec.order)
  if (m?.coin && m !== bridgeMarket && app.state.credit[m.coin] == null) {
    location.hash = 'wallet/' + m.coin
    return
  }
  if (!app.state.enabled || app.free(t.take) < t.in) return setup(t.take)
  return app.fill(rec)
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
    case 'stopPrivate':
      return app.stopPrivate()
    case 'cancel':
      clear()
      return app.cancel(v)
    case 'take':
      return take(v)
    case 'about':
      return dialog(
        'Test trading floor',
        `<p>Each new tab is a test account. Trade public orders, negotiate confidential fills or exchange disposable native coins for test PSI. Only connected browsers receive the room feed.</p>
 <p>WebRTC uses binary PSSZ messages. Chat checks proof of work on public orders, conversation and availability using a rotating test challenge. Private quotes go directly to the selected peers.</p>
 <p>This loopback test node handles membership, signaling and settlement. Private balances live in this tab. All balances disappear when the node resets. No real funds or production accounts are connected.</p>
 <p>Regtest · ${app.state.networks.join(' · ').toUpperCase() || 'Offline'}</p>
 ${shortcut()}<p><a class="accent" href="/sample">Explore the sample book →</a></p>`,
      )
    case 'proof': {
      const s = app.state.swaps.find((s) => s.id === v)
      check(s, 'Unknown native trade')
      return dialog(
        m.title + ' evidence',
        `<p>Transaction identifiers on the disposable regtest chain.</p>
   ${details(['Output', s.anchor], ['Buyer address', s.destination], ['Expected TXID', s.payment], ['Locktime', s.locktime], ['Fee', unit(m.base, s.fee)], ['Winning TXID', s.txid || 'Pending'], ['Block', s.block || 'Pending'])}
   <details><summary>Signed refund transaction</summary><code>${s.refund}</code></details>`,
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
    } else if (e.target.id === 'postOrder') run(placeOrder)
    else if (e.target.id === 'privateOrder') run(privateOrder)
    else if (e.target.id === 'review' && task) run(task)
  })
  document.addEventListener('click', (e) => {
    if (e.target.closest('dialog a')) clear()
    const btn = e.target.closest('[data-act]')
    if (btn?.dataset.act === 'stop') return app.stop()
    if (btn) run(() => act(btn.dataset.act, btn.dataset.v))
  })
  window.addEventListener('hashchange', route)
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
  route()
}
