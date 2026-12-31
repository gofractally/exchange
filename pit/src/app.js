import {
  markets,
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
  logo,
  escape,
  coin,
  fmt,
  compact,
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
const key = 'pit:preview:ledger:v1'
const load = () => JSON.parse(localStorage.getItem(key)) || initial()
let state = load(),
  flip = false,
  filter = '',
  sort = 'volume',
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
const stars = new Set(JSON.parse(localStorage.getItem('pit:watch') || '[2,4]'))
const ads = new Map()
function notice(text) {
  $('toast').textContent = text
  $('toast').className = 'show'
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('toast').className = ''), 3400)
}
function labels() {
  return `<button class="flip" data-act="flip" title="Reverse every pair" aria-label="Reverse every pair">${icon('flip', 16)} ${flip ? 'USD / Asset' : 'Asset / USD'}</button>`
}
function route() {
  m = markets.find((x) => location.hash === '#' + x.symbol)
  side = 'buy'
  filter = ''
  render()
}
function render() {
  document.title = 'Pit  ·  ' + (m ? pair(m, flip).join(' / ') : 'Markets')
  page.innerHTML = `<header>
   <a class="brand" href="#">${logo} Pit</a>
   <a href="#" class="tab active">Markets</a>
   <button class="tab" data-act="orders">My orders <span id="count"></span></button>
   <span class="grow"></span><button data-act="about" class="status">${icon('signal', 17)} Sandbox</button>
   <button class="person" data-act="wallet">${avatar('alex')} alex ${icon('down', 14)}</button>
   </header>
   <main class="${m ? 'market' : ''}"><section class="workspace">${m ? trade() : lobby()}</section>
   <aside><div class="roomname"><span class="hash">${icon('hash', 21)}</span>
   <div><strong>${m ? pair(m, flip).join(' / ') + ' chat' : 'Trading floor'}</strong>
     <div id="network"></div></div><button hidden class="accent" id="prepare" data-act="prepare"></button><button class="quiet" data-act="about" aria-label="About this room">${icon('info')}</button></div>
   <div id="lines" role="log" aria-label="Room messages"></div>
   <form id="post"><div class="type"><input id="message" aria-label="Message" autocomplete="off" maxlength="240" placeholder="Message ${m ? pair(m, flip).join('/') : 'the floor'}…"><button aria-label="Send message">${icon('send', 18)}</button></div></form></aside></main>`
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
  return `<div class="title row"><h1>Markets</h1><div class="tools">
  <label class="search">${icon('search', 17)}<input id="search" placeholder="Search assets" aria-label="Search assets" autocomplete="off"></label>
  ${labels()}</div></div>
  <div class="switcher">
   <button data-act="all" class="${starsOnly ? '' : 'selected'}">All markets</button>
   <button data-act="watch" class="${starsOnly ? 'selected' : ''}">${icon('star', 15)} Watchlist</button>
   <span class="grow"></span><small>Sample data · 24h</small>
  </div>
  <div class="grid legend"><span>Market</span><span>Trend</span><button data-act="sort" data-v="price">Price</button><button data-act="sort" data-v="change">Change</button><button data-act="sort" data-v="volume">Volume</button></div>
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
    .filter(
      (x) =>
        (!starsOnly || stars.has(x.id)) &&
        [x.name, ...pair(x, flip), pair(x, flip).join('/')]
          .join(' ')
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) => metric(b) - metric(a))
  for (const el of page.querySelectorAll('[data-act=sort]')) {
    el.textContent =
      { price: 'Price', change: 'Change', volume: 'Volume' }[el.dataset.v] +
      (sort === el.dataset.v ? ' ↓' : '')
    el.classList.toggle('on', sort === el.dataset.v)
  }
  $('pairs').innerHTML =
    items
      .map((x) => {
        const [a, b] = pair(x, flip)
        return `<div class="pair"><button data-act="star" data-v="${x.id}" class="star ${stars.has(x.id) ? 'saved' : ''}" aria-pressed="${stars.has(x.id)}" aria-label="Star ${x.symbol}">${icon('star', 16)}</button>
    <a class="grid" href="#${x.symbol}"><span class="asset">${coin(x)}<span><b>${a}<i> / ${b}</i></b><small>${x.name}</small></span></span>
     ${spark(x, flip)}<span>${price(x, flip)}</span>${delta(x, flip)}<span>$${compact(x.volume)}</span></a></div>`
      })
      .join('') ||
    `<p class="empty">${starsOnly && !stars.size ? 'Star a market to add it here.' : 'No matching markets.'}</p>`
}

function trade() {
  const [a, b] = pair(m, flip)
  return `<div class="marketbar"><a href="#" aria-label="Back to markets">${icon('back', 20)}</a>${coin(m)}
  <h2>${a} <i>/ ${b}</i></h2>
  <button data-act="flip" title="Reverse pair" aria-label="Reverse pair">${icon('flip', 17)}</button>
  <span class="last">${price(m, flip)}</span>${delta(m, flip)}<span class="grow"></span><small>$${compact(m.volume)} volume · 24h</small>
  </div>
  <div class="columns"><section class="orderbook"><div class="row heading"><b>Order book</b><small>Sample levels</small></div>
   <div class="bookrow legend"><span>Price · ${b}</span><span>Size · ${a}</span></div><div id="levels"></div>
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
          `<button data-act="level" data-v="${r.price.toFixed(digits(m, flip))}" data-side="${buy ? 'sell' : 'buy'}" class="bookrow ${buy ? 'green' : 'red'}" style="--amt:${(r.quantity / max) * 89}%"><span>${fmt(r.price, digits(m, flip))}</span>${r.tag ? '<em>' + r.tag + '</em>' : ''}<span>${quantity(r.quantity, flip ? 2 : 6)}</span></button>`,
      )
      .join('')
  }
  $('levels').innerHTML =
    group('sell') +
    `<div class="row midprice">${price(m, flip)} <small>Last · ${pair(m, flip)[1]}</small></div>` +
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
  <div class="row funds">Available · alex/pit <strong id="available">${quantity(units(token, free(state, token)))} ${token}</strong></div>
  <form id="limit">
   <label class="field">Price<input id="price" inputmode="decimal" value="${price(m, flip).replaceAll(',', '')}" required>${b}</label>
   <label class="field">Amount<input id="amount" inputmode="decimal" placeholder="0" required>${a}</label>
   <div class="row funds">Total <span id="total">—</span></div>
   <button class="primary ${buy ? '' : 'ask'}">${buy ? 'Buy' : 'Sell'} ${a}</button>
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
          b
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
  const base = m?.symbol
  const sample = m
    ? [
        ['nova', 'What’s the spread on ' + base + ' looking like?'],
        ['otto', 'Two ticks wider than this morning.'],
        ['jo', 'I’m bidding just under the last trade.'],
        ['mira', 'I’ll take the other side if the size works.'],
        ['lumen', 'Watching the top three levels for now.'],
      ]
    : [
        ['mira', 'Morning, floor. Anyone watching the open on BTC?'],
        ['otto', 'That last move through 97k got my attention.'],
        ['lumen', 'ETH looks a little quieter. Still a pretty tight book.'],
        ['sora', 'Biggest move on my screen so far.', 3],
        ['nova', 'Is there much depth on the bid side?'],
        ['jo', 'A few decent levels. I’m looking for a smaller fill.'],
        ['mira', 'SOL just dipped under 193 again.'],
        [
          'robin',
          'I’ve got BTC and SOL on my watchlist. What else are you following?',
        ],
        ['otto', 'Keeping an eye on LINK this afternoon.'],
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
        const x = markets[entry.card]
        const body = escape(entry.text).replace(
          /\b(BTC|SOL|ETH|PSI|LINK|SUI)\b/g,
          '<a href="#$1">$1</a>',
        )
        return `<article>${avatar(entry.author)}<div><div class="by"><b>${escape(entry.author)}</b><time>${new Date(entry.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time></div>
     <div class="body">${body}</div>${x ? `<a class="mention" href="#${x.symbol}">${coin(x)}<div><b>${pair(x, flip).join(' / ')}</b><small>${price(x, flip)}</small></div>${spark(x, flip, 'c')}${delta(x, flip)}</a>` : ''}</div></article>`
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
  draft = { kind: 'fund', token: pair(m || markets[0], flip)[1] }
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
      .map(
        (t) => `<option ${draft.token === t ? 'selected' : ''}>${t}</option>`,
      )
      .join('')}</select></label>
    <label class="field">Amount<input id="deposit" inputmode="decimal" placeholder="0"></label>
    <div class="row funds">Available <b id="walletAmount"></b></div>${button('Review deposit', 'review')}`,
    state.policy ? 'Tokens · Demo' : '3 / 4 · Deposit',
  )
  $('token').onchange = () => {
    const token = $('token').value
    $('walletAmount').textContent =
      quantity(units(token, state.wallet[token])) + ' ' + token
    $('deposit').value = String(
      units(token, Math.floor(state.wallet[token] / 10)),
    )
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
    draft.token = $('token').value
    draft.amount = $('deposit').value.trim()
    if (atoms(draft.token, draft.amount) > state.wallet[draft.token])
      throw Error('Insufficient balance.')
    if (state.always.includes(draft.token))
      return commit({ ...draft, approval: 'always' })
    modal(
      'Allow transfer?',
      `<p>Pit requested a deposit from your sample wallet.</p><div class="summary"><div class="row">From<b>alex</b></div><div class="row">To<b>alex/pit</b></div>
     <div class="row">Amount<b>${draft.amount} ${draft.token}</b></div></div>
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
          quantity(units(token, free(state, token))) + ' ' + token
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
    `<div id="orders"><h3>Open advertisements</h3>${state.orders.map((o) => `<div class="row activity">${o.label}<button class="accent" data-act="cancel" data-v="${o.rev}">Cancel</button></div>`).join('') || '<p>No open orders.</p>'}<h3>Activity</h3>
   ${state.history.map((h) => `<div class="activity">${escape(h.label)}<small>${new Date(h.time).toLocaleTimeString()}</small></div>`).join('') || '<p>Deposits and paper trades will appear here.</p>'}</div>`,
  )
}
function wallet() {
  if (!state.policy) return setup()
  modal(
    'alex/pit',
    `<p>Sandboxed · auth-pit · ${state.policy === 'Pinned' ? 'Pinned version' : 'Following publisher'}</p>
   <h3>Available balances</h3>${Object.keys(state.balance)
     .map(
       (t) =>
         `<div class="row activity">${t} <b>${quantity(units(t, free(state, t)))}</b></div>`,
     )
     .join('')}
   <p>Always allow deposits for ${state.always.join(', ') || 'no tokens'}.</p>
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
      if (stars.has(+v)) stars.delete(+v)
      else stars.add(+v)
      localStorage.setItem('pit:watch', JSON.stringify([...stars]))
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
