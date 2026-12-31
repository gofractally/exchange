import {
  markets,
  label,
  identified,
  precision,
  matches,
  pair,
  initial,
  apply,
  free,
  units,
  digits,
  book,
  atoms,
  quote,
} from './ledger.js'
import {
  icon,
  instrument,
  asset,
  marketName,
  escape,
  coin,
  fmt,
  quantity,
  price,
  delta,
  spark,
  avatar,
  depth,
} from './visuals.js'
import { localPeers, chatRoom } from './rooms.js'
import { slug } from './channel.js'

const $ = (id) => document.getElementById(id)
const page = $('root'),
  sheet = $('sheet')
const key = 'pit:preview:ledger:v2'
const load = () => JSON.parse(localStorage.getItem(key)) || initial()
let state = load(),
  flip = false,
  filter = '',
  sort = 'trades',
  starsOnly = false,
  side = 'buy',
  draft,
  noticeTimer
let m,
  peers = 0,
  history = {},
  lastPost = 0,
  chat,
  link,
  roomController,
  liveView
const stars = new Set(
  JSON.parse(localStorage.getItem('pit:watch:v2') || 'null') ?? [
    markets[0].id,
    markets[2].id,
  ],
)
const ads = new Map()
function notice(text) {
  $('toast').textContent = text
  $('toast').className = 'show'
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('toast').className = ''), 3400)
}
function actions() {
  return `<div class="actions">
    <button data-act="orders" aria-label="My orders" title="My orders">${icon('book', 16)}<span>My orders</span><b id="count"></b></button>
    <button data-act="wallet" aria-label="Balances" title="Balances">${icon('wallet', 16)}<span>Balances</span></button>
  </div>`
}
function route() {
  m = markets.find((x) => location.hash === '#' + x.id)
  side = 'buy'
  filter = ''
  render()
}
function render() {
  document.title =
    'Pit  ·  ' + (m ? pair(m, flip).map(label).join(' / ') : 'Markets')
  page.innerHTML = `   <main class="${m ? 'market' : ''}"><section class="workspace">${m ? trade() : lobby()}</section>
   <aside><div class="roomname"><span class="hash">${icon('hash', 21)}</span>
   <div><strong>${m ? marketName(m, flip) : 'Trading floor'}</strong>
     <div id="network"></div></div><button hidden class="accent" id="prepare" data-act="prepare"></button><button class="quiet" data-act="about" aria-label="About this room">${icon('info')}</button></div>
   <div id="lines" role="log" aria-label="Room messages"></div>
   <form id="post"><div class="type"><input id="message" aria-label="Message" autocomplete="off" maxlength="240" placeholder="Message ${m ? 'this market' : 'the floor'}…"><button aria-label="Send message">${icon('send', 18)}</button></div></form></aside></main>`
  if (!m) {
    $('search').oninput = (e) => {
      filter = e.target.value
      rows()
    }
    rows()
  }
  account()
  if (m) {
    const levels = $('levels')
    levels.scrollTop = (levels.scrollHeight - levels.clientHeight) / 2
  }
  openRoom()
  $('post').onsubmit = post
}
function lobby() {
  return `<div class="title row"><div><h1>Markets</h1><small>Sample activity · 24h</small></div><div class="tools">
  <label class="search">${icon('search', 17)}<input id="search" placeholder="Token, issuer or #ID" aria-label="Search assets" autocomplete="off"></label>
  <button class="flip" data-act="flip" title="Reverse every pair" aria-label="Reverse every pair" aria-pressed="${flip}">${icon('flip', 16)} Flip pairs</button></div></div>
  <div class="switcher">
   <button data-act="all" class="${starsOnly ? '' : 'selected'}">All markets</button>
   <button data-act="watch" class="${starsOnly ? 'selected' : ''}">${icon('star', 15)} Watchlist</button>
   <span class="grow"></span>${actions()}
  </div>
  <div class="grid legend"><span>Base / Quote</span><span>Trend</span><button data-act="sort" data-v="price">Price</button><button data-act="sort" data-v="change">Change</button><button data-act="sort" data-v="trades">Trades</button></div>
  <div id="pairs"></div>`
}
function rows() {
  const metric = (x) =>
    sort === 'price' && flip
      ? 1 / x.price
      : sort === 'change' && flip
        ? 100 / (1 + x.change / 100) - 100
        : x[sort]
  const items = markets
    .filter((x) => (!starsOnly || stars.has(x.id)) && matches(x, filter))
    .sort((a, b) => metric(b) - metric(a))
  for (const el of page.querySelectorAll('[data-act=sort]')) {
    el.textContent =
      { price: 'Price', change: 'Change', trades: 'Trades' }[el.dataset.v] +
      (sort === el.dataset.v ? ' ↓' : '')
    el.classList.toggle('on', sort === el.dataset.v)
  }
  $('pairs').innerHTML =
    items
      .map((x) => {
        return `<div class="pair"><button data-act="star" data-v="${x.id}" class="star ${stars.has(x.id) ? 'saved' : ''}" aria-pressed="${stars.has(x.id)}" aria-label="Star ${marketName(x, flip)}">${icon('star', 16)}</button>
    <a class="grid" href="#${x.id}" title="${escape(pair(x, flip).map(identified).join(' / '))}">${instrument(x, flip)}
     ${spark(x, flip)}<span>${price(x, flip)}</span>${delta(x, flip)}<span>${quantity(x.trades, 0)}</span></a></div>`
      })
      .join('') ||
    `<p class="empty">${starsOnly && !stars.size ? 'Star a market to add it here.' : 'No matching markets.'}</p>`
}

function trade() {
  const [a, b] = pair(m, flip)
  return `<div class="marketbar"><a href="#" aria-label="Back to markets" title="Markets">${icon('back', 20)}</a>
  <div class="identity"><h2>${asset(a)} <i>/ ${asset(b)}</i></h2><small>Token #${a} / #${b}</small></div>
  <button data-act="flip" title="Reverse pair" aria-label="Reverse pair">${icon('flip', 17)}</button>
  <div class="price"><span class="last">${price(m, flip)}</span>${delta(m, flip)}</div>
  ${actions()}
  </div>
  <div class="columns"><section class="orderbook"><div class="row heading"><b>Order book</b><small>Sample levels</small></div>
   <div class="bookrow legend"><span>Price<small>${asset(b)}</small></span><span>Size<small>${asset(a)}</small></span></div><div id="levels"></div>
  </section><section class="middle"><div class="chart">${depth(m, flip)}</div><div id="ticket"></div></section></div>`
}
function orderRows() {
  if (!m) return
  const levels = book(m, flip)
  const visible = new Map(
    state.orders.map((x) => [x.id + '/' + x.rev, { ...x, who: 'You' }]),
  )
  for (const x of ads.values()) visible.set(x.id + '/' + x.rev, x)
  for (const o of visible.values()) {
    if (o.id !== m.id || o.until <= Date.now()) continue
    const invert = o.flip !== flip
    const dir = invert ? (o.side === 'buy' ? 'sell' : 'buy') : o.side
    levels[dir].push({
      price: invert ? 1 / o.price : +o.price,
      quantity: units(pair(m, o.flip)[0], o.amount) * (invert ? o.price : 1),
      tag: o.who === 'You' ? 'You' : 'Peer',
    })
  }
  function group(dir) {
    const buy = dir === 'buy'
    let list = levels[dir].sort((a, b) => (a.price - b.price) * (buy ? -1 : 1))
    const max = Math.max(...list.map((r) => r.quantity))
    if (!buy) list.reverse()
    return list
      .map(
        (r) =>
          `<button data-act="level" data-v="${r.price.toFixed(digits(m, flip))}" data-side="${buy ? 'sell' : 'buy'}" class="bookrow ${buy ? 'green' : 'red'}" style="--amt:${(r.quantity / max) * 89}%"><span>${fmt(r.price, digits(m, flip))}</span>${r.tag ? '<em>' + r.tag + '</em>' : ''}<span>${quantity(r.quantity, precision(pair(m, flip)[0]))}</span></button>`,
      )
      .join('')
  }
  $('levels').innerHTML =
    group('sell') +
    `<div class="row midprice">${price(m, flip)} <small>Last · ${asset(pair(m, flip)[1])}</small></div>` +
    group('buy')
}
function account() {
  $('count').textContent = state.orders.length || ''
  if (!m) return
  orderRows()
  const [a, b] = pair(m, flip),
    buy = side === 'buy',
    token = buy ? b : a
  $('ticket').innerHTML = state.policy
    ? `
  <div class="row"><b>Limit order</b><button data-act="fund" class="accent">${icon('cross', 14)} Deposit</button></div>
  <div class="sides"><button data-act="buy" class="${buy ? 'buy' : ''}">Buy</button><button data-act="sell" class="${buy ? '' : 'sell'}">Sell</button></div>
  <div class="row funds">Available · alex/pit <strong id="available">${quantity(units(token, free(state, token)))} ${asset(token)}</strong></div>
  <form id="limit">
   <label class="field">Price<input id="price" inputmode="decimal" value="${price(m, flip).replaceAll(',', '')}" required><span>${asset(b)}</span></label>
   <label class="field">Amount<input id="amount" inputmode="decimal" placeholder="0" required><span>${asset(a)}</span></label>
   <div class="row funds">Total <span id="total">—</span></div>
   <button class="primary ${buy ? '' : 'ask'}">${buy ? 'Buy' : 'Sell'} ${asset(a)}</button>
   <small class="note">Paper trade · Open ads expire after 15 seconds.</small>
  </form>`
    : `<div class="enable"><div class="key">${icon('lock', 24)}</div><h2>Enable trading</h2>
  <p>Set up <b>alex/pit</b> and add a starting balance to place your first order.</p>
  <button data-act="fund" class="primary">Enable trading ${icon('next', 17)}</button><small class="note">Sandbox only · No real funds</small></div>`
  if ($('limit')) {
    $('limit').oninput = () => {
      try {
        $('total').textContent =
          quantity(
            units(
              b,
              quote(a, b, atoms(a, $('amount').value), $('price').value, buy),
            ),
          ) +
          ' ' +
          label(b)
      } catch {
        $('total').textContent = '—'
      }
    }
    $('limit').onsubmit = async (e) => {
      e.preventDefault()
      const cmd = {
        kind: 'place',
        id: m.id,
        side,
        flip,
        amount: $('amount').value,
        price: $('price').value,
      }
      await commit(cmd)
    }
  }
}

function samples() {
  const base = m && label(m.base)
  const sample = m
    ? [
        ['nova', 'What’s the spread on ' + base + ' looking like?'],
        ['otto', 'Two ticks wider than this morning.'],
        ['jo', 'I’m bidding just under the last trade.'],
        ['mira', 'I’ll take the other side if the size works.'],
        ['lumen', 'Watching the top three levels for now.'],
      ]
    : [
        ['mira', 'Morning, floor. Anyone watching the open on harbor.btc?'],
        ['otto', 'That last move through 97k got my attention.'],
        [
          'lumen',
          'gateway.eth looks a little quieter. Still a pretty tight book.',
        ],
        ['sora', 'Biggest move on my screen so far.', '1-18'],
        ['nova', 'Is there much depth on the bid side?'],
        ['jo', 'A few decent levels. I’m looking for a smaller fill.'],
        ['mira', 'psi just dipped under 2.18 against mybank.usd-savings.'],
        [
          'robin',
          'I’ve got both bitcoin issuers on my watchlist. What else are you following?',
        ],
        ['otto', 'Keeping an eye on aurora.gold this afternoon.'],
      ]
  return sample.map(([author, text, card], i) => ({
    author,
    text,
    card,
    time: Date.now() - (sample.length - i) * 71500,
  }))
}
function openRoom() {
  chat?.close()
  chat = null
  liveView = null
  const room = slug(m)
  if (roomController) {
    history[room] = []
    $('message').placeholder = 'Public Chat room · ' + room
    chat = chatRoom(roomController, m, (view) => {
      liveView = view
      history[room] = view.lines
      lines()
      $('prepare').hidden = !view.work?.target || view.work?.state === 'ready'
      $('prepare').textContent =
        view.work?.state === 'preparing' ? 'Stop work' : 'Prepare work'
      $('message').disabled =
        !$('prepare').hidden || view.loading || !!view.detached
    })
  } else history[room] ??= samples()
  lines(true)
}
function connection() {
  $('network').textContent = liveView
    ? 'Chat · ' + liveView.peers + ' peers'
    : peers
      ? peers + ' local WebRTC peer' + (peers > 1 ? 's' : '')
      : 'Sample conversation'
}
function lines(force = false) {
  connection()
  const el = $('lines')
  const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 72
  const messages = history[slug(m)] || []
  el.innerHTML =
    messages
      .map((entry) => {
        const x = entry.card && markets.find((m) => m.id === entry.card)
        const body = escape(entry.text)
        return `<article>${avatar(entry.author)}<div><div class="by"><b>${escape(entry.author)}</b><time>${new Date(entry.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time></div>
     <div class="body">${body}</div>${x ? `<a class="mention" href="#${x.id}">${coin(pair(x, flip)[0])}<div><b>${marketName(x, flip)}</b><small>${price(x, flip)}</small></div>${spark(x, flip, 'c')}${delta(x, flip)}</a>` : ''}</div></article>`
      })
      .join('') || '<p class="empty">Start the conversation.</p>'
  if (liveView?.error)
    el.insertAdjacentHTML(
      'beforeend',
      '<p class="empty">' + escape(liveView.error) + '</p>',
    )
  if (force || atEnd) el.scrollTop = el.scrollHeight
}
function append(room, line) {
  const list = (history[room] ??= [])
  list.push(line)
  if (list.length > 150) list.shift()
  if (room === slug(m)) lines(line.author === 'alex')
}
async function post(e) {
  e.preventDefault()
  const text = $('message').value.trim()
  if (!text) return
  if (Date.now() - lastPost < 1000)
    return notice('Wait a second before sending again.')
  lastPost = Date.now()
  try {
    if (chat) await chat.post(text)
    else {
      link?.text(slug(m), text)
      append(slug(m), { time: Date.now(), author: 'alex', text })
    }
    $('message').value = ''
  } catch (e) {
    notice(e.message)
  }
}

function modal(title, body, cap = 'Pit sandbox') {
  sheet.innerHTML = `<div class="row"><small class="cap">${cap}</small><button data-act="close" aria-label="Close">${icon('close', 20)}</button></div><h2>${title}</h2>${body}`
  if (!sheet.open) sheet.showModal()
}
const button = (label, action, cls = 'primary') =>
  `<button class="${cls}" data-act="${action}">${label}</button>`
function setup() {
  draft = {
    kind: 'fund',
    token: pair(m || markets[0], flip)[side === 'buy' ? 1 : 0],
  }
  if (state.policy) return deposit()
  modal(
    'Set up alex/pit',
    `<p>A sandboxed subaccount can trade only with the tokens you put in it. You keep control of the primary account.</p>
  <div class="summary"><div class="row">Account<b>alex/pit</b></div><div class="row">Authority<b>auth-pit</b></div></div>
  <label class="choice"><input name="policy" type="radio" value="Pinned" checked> <span>Pin this version<small>Choose when to change the authorization code.</small></span></label>
  <label class="choice"><input name="policy" type="radio" value="Follow"> <span>Follow publisher updates<small>Trust future auth-pit releases automatically.</small></span></label>
  ${button('Continue', 'permissions')}`,
    '1 / 4 · Account',
  )
}
function permissions() {
  draft.policy = sheet.querySelector('input:checked').value
  modal(
    'Review access',
    `<p>These permissions will stay on this device. No access to submit as your primary account is granted.</p>
    <label class="choice"><input id="read" type="checkbox"><span>Read tokens and balances<small>View assets available in your sandbox wallet.</small></span></label>
    <label class="choice"><input id="submit" type="checkbox"><span>Submit actions as alex/pit<small>Scope trading to this subaccount.</small></span></label>
    ${button('Continue', 'accept')}${button('Decline', 'close', 'quiet wide')}`,
    '2 / 4 · Local permissions',
  )
}
function deposit() {
  modal(
    state.policy ? 'Deposit funds' : 'Fund your account',
    `<p>Choose a token from your sample wallet. ${state.policy ? '' : 'Setup and funding will commit together.'}</p>
    <label class="field">Token<select id="token">${Object.keys(state.wallet)
      .map(Number)
      .map(
        (t) =>
          `<option value="${t}" ${draft.token === t ? 'selected' : ''}>${escape(identified(t))}</option>`,
      )
      .join('')}</select></label>
    <label class="field">Amount<input id="deposit" inputmode="decimal" placeholder="0"></label>
    <div class="row funds">Available <b id="walletAmount"></b></div>${button('Review deposit', 'review')}`,
    state.policy ? 'Tokens · Demo' : '3 / 4 · Deposit',
  )
  $('token').onchange = () => {
    const token = Number($('token').value)
    $('walletAmount').textContent =
      quantity(units(token, state.wallet[token])) + ' ' + label(token)
    $('deposit').value = units(
      token,
      Math.floor(state.wallet[token] / 10),
    ).toLocaleString('en-US', {
      useGrouping: false,
      maximumFractionDigits: precision(token),
    })
  }
  $('token').onchange()
}
function warning(text) {
  let hint = $('error')
  if (!hint) {
    hint = document.createElement('p')
    hint.id = 'error'
    sheet.querySelector('.primary')?.before(hint)
  }
  hint.textContent = text
}
function review() {
  try {
    draft.token = Number($('token').value)
    draft.amount = $('deposit').value.trim()
    if (atoms(draft.token, draft.amount) > state.wallet[draft.token])
      throw Error('Insufficient balance.')
    if (state.always.includes(draft.token))
      return commit({ ...draft, approval: 'always' })
    modal(
      'Allow transfer?',
      `<p>Pit requested a deposit from your sample wallet.</p><div class="summary"><div class="row">From<b>alex</b></div><div class="row">To<b>alex/pit</b></div>
     <div class="row">Amount<b>${draft.amount} ${escape(identified(draft.token))}</b></div></div>
     <p>${draft.policy ? 'The account and deposit will be saved together. ' : ''}Always allow skips future prompts for this token and destination on this device.</p>
     ${button('Allow once', 'once')}${button('Always allow', 'always', 'secondary wide')}${button('Decline', 'close', 'quiet wide')}`,
      'Tokens · Transfer request · Demo',
    )
  } catch (e) {
    warning(e.message)
  }
}
async function commit(cmd) {
  try {
    const update = () => {
      const before = load(),
        after = apply(before, cmd)
      localStorage.setItem(key, JSON.stringify(after))
      state = after
      if (cmd.kind === 'place') {
        const order = state.orders.find((o) => o.rev === state.revision)
        if (order) link?.ad(order)
        notice(
          order
            ? 'Advertised for 15 seconds.'
            : 'Paper trade filled at the best sample level.',
        )
      }
      if (cmd.kind === 'cancel') {
        const o = before.orders.find((o) => o.rev === cmd.rev)
        link?.ad({
          ...o,
          side: 'cancel',
          amount: 0,
          price: 0,
          rev: after.revision,
        })
        notice('Removed locally. Peers may retain the ad until expiry.')
      }
      if (cmd.kind === 'fund')
        notice(
          cmd.policy ? 'Trading enabled · alex/pit funded' : 'Deposit complete',
        )
    }
    if (navigator.locks) await navigator.locks.request(key, update)
    else update()
    if (cmd.kind === 'sweep') {
      if ($('available')) {
        const token = pair(m, flip)[side === 'buy' ? 1 : 0]
        $('available').textContent =
          quantity(units(token, free(state, token))) + ' ' + label(token)
      }
      orderRows()
      $('count').textContent = state.orders.length || ''
      if ($('orders')) orders()
      return
    }
    sheet.close()
    account()
  } catch (e) {
    if (sheet.open) warning(e.message)
    else notice(e.message)
  }
}
function orders() {
  modal(
    'My orders',
    `<div id="orders"><h3>Open advertisements</h3>${state.orders.map((o) => `<div class="row activity">${escape(o.label)}<button class="accent" data-act="cancel" data-v="${o.rev}">Cancel</button></div>`).join('') || '<p>No open orders.</p>'}<h3>Activity</h3>
   ${state.history.map((h) => `<div class="activity">${escape(h.label)}<small>${new Date(h.time).toLocaleTimeString()}</small></div>`).join('') || '<p>Deposits and paper trades will appear here.</p>'}</div>`,
  )
}
function wallet() {
  if (!state.policy) return setup()
  modal(
    'alex/pit',
    `<p>Sandboxed · auth-pit · ${state.policy === 'Pinned' ? 'Pinned version' : 'Following publisher'}</p>
   <h3>Available balances</h3>${Object.keys(state.balance)
     .map(Number)
     .map(
       (t) =>
         `<div class="row activity">${escape(identified(t))} <b>${quantity(units(t, free(state, t)))}</b></div>`,
     )
     .join('')}
   <p>Always allow deposits for ${state.always.map((id) => escape(identified(id))).join(', ') || 'no tokens'}.</p>
   ${button('Deposit', 'fund')}${button('My orders', 'orders', 'quiet wide')}`,
  )
}
function about() {
  modal(
    'Local trading sandbox',
    `<p>Prices, messages and funds start with sample data. Orders and balances are stored in this browser. No transactions are submitted.</p>
   <h3>Try it with a peer</h3><p>Open this address in another tab. Both tabs share your sandbox wallet. Chat and signed order ads travel over separate local WebRTC data channels.</p>
   <p>An order that crosses the sample book fills locally at its best level. Other orders are advertised for 15 seconds. Peer ads are indicative only.</p>
   <div class="summary"><div class="row">WebRTC peers <b>${peers}</b></div><div class="row">Room<b>${slug(m)}</b></div></div>${button('Got it', 'close')}`,
  )
}

document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-act]')
  if (!target) return
  const { act, v } = target.dataset
  switch (act) {
    case 'all':
    case 'watch':
      starsOnly = act === 'watch'
      filter = ''
      render()
      break
    case 'star':
      if (stars.has(v)) stars.delete(v)
      else stars.add(v)
      localStorage.setItem('pit:watch:v2', JSON.stringify([...stars]))
      rows()
      break
    case 'sort':
      sort = v
      rows()
      break
    case 'flip':
      flip = !flip
      render()
      if (!m) {
        $('search').value = filter
        rows()
      }
      break
    case 'buy':
    case 'sell':
      side = act
      account()
      break
    case 'level':
      if (!state.policy) return setup()
      side = target.dataset.side
      account()
      $('price').value = v
      $('amount').focus()
      break
    case 'prepare':
      chat?.prepare(liveView?.work?.state !== 'preparing')
      break
    case 'about':
      if (roomController)
        modal(
          'Public Chat room',
          '<p>Posts are visible to peers in this Chat room. Trading uses a separate local sandbox. No real order is submitted.</p>' +
            button('Close', 'close'),
        )
      else about()
      break
    case 'wallet':
      wallet()
      break
    case 'fund':
      setup()
      break
    case 'permissions':
      permissions()
      break
    case 'accept':
      draft.read = $('read').checked
      draft.submit = $('submit').checked
      if (!draft.read || !draft.submit)
        return warning('Both permissions are required to trade.')
      deposit()
      break
    case 'review':
      review()
      break
    case 'once':
    case 'always':
      commit({ ...draft, approval: act })
      break
    case 'orders':
      orders()
      break
    case 'cancel':
      commit({ kind: 'cancel', rev: +v })
      break
    case 'close':
      sheet.close()
      break
  }
})
window.addEventListener('hashchange', route)
window.addEventListener('storage', (e) => {
  if (e.key === key) {
    state = load()
    account()
  }
})
setInterval(() => {
  if (state.orders.some((x) => x.until <= Date.now())) commit({ kind: 'sweep' })
  let dirty = false
  for (const [k, v] of ads)
    if (v.until <= Date.now()) {
      ads.delete(k)
      dirty = true
    }
  if (dirty) orderRows()
}, 500)
function connect() {
  if (!window.RTCPeerConnection || !window.BroadcastChannel || roomController)
    return
  link = localPeers({
    onText: append,
    onCount: (n) => {
      peers = n
      connection()
    },
    onError: notice,
    onOrder: (o) => {
      const k = o.who + '/' + o.id
      if (o.side === 'cancel') ads.delete(k)
      else ads.set(k, o)
      orderRows()
    },
  })
}
window.addEventListener('pagehide', () => {
  link?.close()
  chat?.close()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    route()
    connect()
  }
})
export function start(controller = null) {
  roomController = controller
  route()
  connect()
}
