import loadJudge from './chat/module'
import { signedCalls } from './device'
import { clientPlugin, dock, onlyInHome } from '@psibase/common-lib'
import { bytes, randomID } from './peer'
import { batchPriority, orderPolicy, workStarts } from './batch'
import { marketPriority } from './priority'
import { publicRoom } from './chat/public'
import { hex } from './chat/codec'
const el = (id: string) => document.getElementById(id)! as HTMLInputElement
const txt = (id: string, message: string) => (el(id).textContent = message)
const error = (e: unknown) => (e instanceof Error ? e.message : String(e))
const status = (s: string) => txt('status', s)
const show = (id: string, b: boolean) => (el(id).hidden = !b)
const setup = () => document.getElementById('setup') as HTMLDialogElement
function click(id: string, fn: () => unknown) {
  el(id).onclick = async () => {
    try {
      await fn()
    } catch (e) {
      if (setup().open) txt('setupStatus', error(e))
      else status(error(e))
    }
  }
}
function button(title: string, fn: () => void) {
  const b = document.createElement('button')
  b.textContent = title
  b.onclick = fn
  return b
}
function units(id: string, max = 18446744073709551615n) {
  const x = el(id).value.trim()
  if (!/^[1-9]\d{0,19}$/.test(x) || BigInt(x) > max)
    throw Error('Enter a positive whole number for ' + id)
  return BigInt(x)
}
function price(n: bigint, d: bigint) {
  if (n * 100000000n < d) return '<0.00000001'
  return (
    (n / d).toString() +
    (n % d
      ? '.' +
        (((n % d) * 100000000n) / d)
          .toString()
          .padStart(8, '0')
          .replace(/0+$/, '')
      : '')
  )
}
async function desk(name: string, family = '0', end = 0) {
  const r = await fetch('/desk/' + name + '/' + family + '/' + end, {
    cache: 'no-store',
  })
  if (!r.ok)
    throw Error('Could not read the trading account (' + r.status + ')')
  const b = new DataView(await r.arrayBuffer())
  if (b.byteLength !== 55 || b.getUint8(0) !== 54)
    throw Error('Incompatible Pit service')
  return {
    chain: new Uint8Array(b.buffer, 1, 32),
    now: b.getUint32(33, true),
    child: b.getBigUint64(37, true).toString(),
    auth: b.getBigUint64(45, true).toString(),
    mode: b.getUint8(53),
    used: !!b.getUint8(54),
  }
}
type Offer = {
  maker: string
  sell: number
  buy: number
  auth: string
  taker: string
  family: string
  give: string
  want: string
  minimum: string
  end: number
  issued: number
  until: number
}
type Entry = {
  author: string
  packet: Uint8Array
  deadline: number
  o: Offer
  bid: boolean
  quantity: bigint
  total: bigint
}
type Level = { quantity: bigint; total: bigint; family: string }
type Plan = {
  buy: boolean
  make: boolean
  quantity: bigint
  total: bigint
  levels: Level[]
  end: number
  next: number
  until: number
  slot: string
}
async function boot() {
  const session = await dock.ready
  if (!session?.account) {
    txt('account', 'Signed out')
    document
      .querySelectorAll('main button,main input,main select')
      .forEach((e) => e.setAttribute('disabled', ''))
    txt('rows', 'Sign in to discover public quotes.')
    txt('lines', 'Sign in to open Chat.')
    txt('floor', 'Sign in to Home to join this market automatically.')
    show('leave', false)
    txt('start', 'Sign in through Home')
    status('Sign in through Home, then open Pit to join the floor.')
    return
  }
  const plugin = clientPlugin()
  const raw = (method: string, args = {}) =>
    plugin.call(method, args) as Promise<any>
  const user = await raw('who')
  const selection = 'pit.market.' + user
  if (user !== session.account) throw Error('Session changed. Reopen Pit.')
  let gone = false,
    base = 1,
    quote = 2,
    slot = localStorage.getItem('pit.child.' + user) || '2',
    buy = true,
    bids = false,
    networkTime = 0,
    polled = 0
  let current: Awaited<ReturnType<typeof desk>> | undefined,
    plan: Plan | undefined,
    working = false,
    submitting = false
  const call = signedCalls(raw, () => current, user, desk)
  const book = new Map<string, Entry>()
  let paintPending = false
  function queueBook() {
    if (paintPending) return
    paintPending = true
    setTimeout(() => {
      paintPending = false
      if (!gone && !document.hidden) renderBook()
    }, 150)
  }
  const clock = () =>
    networkTime + Math.floor((performance.now() - polled) / 1000)
  function sync(d: Awaited<ReturnType<typeof desk>>) {
    networkTime = d.now
    polled = performance.now()
  }
  const child = () => user + '+' + slot
  const report = (e: unknown) => status(error(e))
  const notice = (s: string) => txt('progress', s)
  let channel: ReturnType<typeof publicRoom> | undefined
  let activeRoom = '',
    count = 0,
    paused = false,
    generation = 0
  let judge: Promise<WebAssembly.Module> | undefined
  function shutdown() {
    gone = true
    plan = undefined
    generation++
    channel?.close()
    book.clear()
  }
  plugin.onSession(() => {
    shutdown()
    status('Session changed. Reopen Pit.')
    location.reload()
  })
  window.addEventListener('pagehide', shutdown)
  function marketRoom() {
    return 'm-' + Math.min(base, quote) + '-' + Math.max(base, quote)
  }
  function room() {
    return el('room').value === 'local' ? marketRoom() : 'lobby'
  }
  function joinMarket() {
    const name = marketRoom()
    if (!current || activeRoom === name || gone || paused) return
    const run = ++generation
    channel?.close()
    activeRoom = name
    count = 0
    txt('count', 'Joining…')
    txt('floor', 'Looking for traders in ' + name + '…')
    judge ??= loadJudge()
    const start = workStarts(current.chain)
    channel = publicRoom({
      module: judge,
      chain: hex(current.chain),
      priority: batchPriority(
        marketPriority(current.chain, base, quote, clock),
      ),
      ref: {
        room: name,
        protocolOwner: 'pit',
        protocolName: 'orders',
        major: 2,
      },
      policy: orderPolicy(start),
      codec: {
        open: async (join: any) => bytes(await call('room_open', { join })),
        signal: async (signal: any) =>
          bytes(await call('room_signal', { signal })),
        read: (data: Uint8Array) => call('room_event', { data }),
      },
      ice: async () => {
        try {
          const servers = await dock.peer.iceServers()
          return [
            ...servers.turn,
            ...servers.stun.map((urls: string) => ({ urls })),
          ]
        } catch {
          return []
        }
      },
      update(info: { peers: number; assigned: number; joined: boolean }) {
        if (gone || generation !== run) return
        count = info.peers
        txt(
          'count',
          info.joined ? count + (count === 1 ? ' peer' : ' peers') : 'Joining…',
        )
        txt(
          'floor',
          !info.joined
            ? 'Rejoining the public room…'
            : info.assigned === 0
              ? 'Waiting for a neighbor. Other traders can join automatically.'
              : count === 0
                ? 'Found other traders. Connecting over WebRTC…'
                : 'Live · ' + count + ' WebRTC link' + (count === 1 ? '' : 's'),
        )
      },
      report(e: unknown) {
        if (gone || generation !== run) return
        txt('count', 'Offline')
        txt('floor', 'Room unavailable. ' + error(e))
      },
      async receive(data: Uint8Array, source: string, deadline: number) {
        if (gone || generation !== run || Date.now() >= deadline) return
        const rows = await call('read_batch', { data })
        if (gone || generation !== run || Date.now() >= deadline) return
        if (!Array.isArray(rows) || !rows.length || rows.length > 4) return
        let dirty = false
        for (const { author, packet, offer } of rows) {
          if (author !== user && /^[a-z][a-z0-9-]{0,23}$/.test(author))
            dirty =
              receive(author, bytes(packet), offer, run, deadline, source) ||
              dirty
        }
        // Consider all levels before choosing a price.
        if (dirty) {
          queueBook()
          tick()
        }
      },
    })
  }
  click('leave', () => {
    if (submitting) return
    paused = !paused
    txt('leave', paused ? 'Join room' : 'Leave room')
    if (paused) {
      if (plan) stop()
      generation++
      activeRoom = ''
      channel?.close()
      channel = undefined
      count = 0
      book.clear()
      txt('count', 'Offline')
      txt('work', '')
      txt('floor', 'You left the public order channel.')
      renderBook()
    } else joinMarket()
  })
  let reading = false,
    lastPage = ''
  async function chat() {
    if (reading || gone) return
    reading = true
    try {
      const where = room(),
        lines = await call('lines', { room: where })
      if (where !== room() || gone) return
      const tag = where + '/' + lines.map((l: any) => l.id).join('/')
      if (tag === lastPage) return
      lastPage = tag
      const box = el('lines')
      box.replaceChildren()
      if (!lines.length)
        box.textContent = 'No messages yet. Start a conversation in Chat.'
      for (const l of lines) {
        const p = document.createElement('p')
        p.append(
          Object.assign(document.createElement('b'), { textContent: l.author }),
          document.createTextNode(' ' + l.text),
        )
        box.append(p)
      }
      box.scrollTop = box.scrollHeight
    } catch (e) {
      lastPage = ''
      txt('lines', 'Chat unavailable. ' + error(e))
    } finally {
      reading = false
    }
  }
  el('room').onchange = () => {
    lastPage = ''
    txt('lines', 'Opening Chat…')
    chat()
  }
  el('post').onsubmit = async (e) => {
    e.preventDefault()
    const text = el('text').value.trim()
    if (!text) return
    try {
      await call('post', { room: room(), text })
      el('text').value = ''
      await chat()
    } catch (e) {
      report(e)
    }
  }
  const extras: number[] = []
  function orderLevels() {
    const levels = ['', ...extras.map(String)].map((id) => ({
      quantity: units('qty' + id),
      total: units('limit' + id),
    }))
    for (let i = 0; i < levels.length; i++) {
      const a = levels[i]
      if (
        levels
          .slice(0, i)
          .some((b) => a.total * b.quantity === b.total * a.quantity)
      )
        throw Error('Each level needs a different price.')
    }
    if (
      levels.reduce((n, l) => n + (buy ? l.total : l.quantity), 0n) >
      18446744073709551615n
    )
      throw Error('The combined offer exceeds the token quantity limit.')
    return levels
  }
  click('addLevel', () => {
    if (plan || submitting || extras.length >= 3) return
    const n = [2, 3, 4].find((k) => !extras.includes(k))!
    extras.push(n)
    const row = document.createElement('div')
    row.className = 'level'
    for (const kind of ['qty', 'limit']) {
      const label = document.createElement('label')
      label.textContent = kind === 'qty' ? 'Quantity' : 'Total'
      const input = document.createElement('input')
      input.id = kind + n
      input.inputMode = 'numeric'
      input.placeholder = '0'
      input.oninput = update
      label.append(input)
      row.append(label)
    }
    const del = button('×', () => {
      if (plan || submitting) return
      extras.splice(extras.indexOf(n), 1)
      row.remove()
      update()
    })
    del.setAttribute('aria-label', 'Remove level ' + n)
    row.append(del)
    el('levels').append(row)
    update()
    el('qty' + n).focus()
  })
  function update() {
    txt('market', 'Token #' + base + ' / #' + quote)
    txt('qtyLabel', 'Quantity · #' + base)
    txt(
      'limitLabel',
      (buy ? 'Maximum total' : 'Minimum total') + ' · #' + quote,
    )
    for (const [id, on] of [
      ['buy', buy],
      ['sell', !buy],
      ['buys', bids],
      ['sells', !bids],
    ] as const)
      el(id).classList.toggle('selected', on)
    const maker = el('mode').value === 'make'
    show('ladder', maker)
    show('addLevel', extras.length < 3)
    for (const field of document.querySelectorAll<
      HTMLInputElement | HTMLButtonElement
    >('#ladder input,#ladder button'))
      field.disabled = !!plan || submitting
    let exposure = ''
    if (maker && extras.length) {
      try {
        const sum = orderLevels().reduce(
          (s, l) => s + (buy ? l.total : l.quantity),
          0n,
        )
        exposure =
          'All levels can fill independently. Total offered · ' +
          sum +
          ' of #' +
          (buy ? quote : base)
      } catch (e) {
        exposure = error(e)
      }
    }
    txt('exposure', exposure)
    txt(
      'terms',
      el('mode').value === 'make'
        ? 'Refresh up to four independently fillable levels for five minutes. Stopping leaves existing signatures valid until expiry.'
        : 'Wait up to one minute for a full match within your limit. Home may request a transaction signature.',
    )
    for (const id of [
      'qty',
      'limit',
      'mode',
      'buy',
      'sell',
      'show',
      'flip',
      'base',
      'quote',
      'slot',
      'check',
    ])
      el(id).disabled = !!plan || submitting
    show('start', !plan && !submitting)
    show('cancel', !!plan && !submitting)
    txt(
      'start',
      !current || current.mode < 3
        ? 'Enable trading'
        : el('mode').value === 'make'
          ? 'Publish offer'
          : 'Find match',
    )
    try {
      txt('preview', price(units('limit'), units('qty')))
    } catch {
      txt('preview', '—')
    }
  }
  function renderBook() {
    for (const [id, e] of book)
      if (e.o.until <= clock() + 3 || Date.now() >= e.deadline) book.delete(id)
    const list = [...book.values()]
      .filter((e) => e.bid === bids)
      .sort((a, b) => {
        const d = a.total * b.quantity - b.total * a.quantity
        return d === 0n ? 0 : (d > 0n ? 1 : -1) * (bids ? -1 : 1)
      })
    const box = el('rows'),
      bars = el('bars')
    box.replaceChildren()
    bars.replaceChildren()
    bars.classList.toggle('bid', bids)
    if (!list.length) {
      const p = document.createElement('p')
      p.className = 'empty'
      p.textContent = paused
        ? 'Outside the public room'
        : count
          ? 'Waiting for live quotes'
          : channel?.ready()
            ? 'Waiting for traders to join'
            : 'Looking for the public room…'
      box.append(p)
    }
    // Match against the entire retained book. Draw only the best 200 levels.
    const visible = list.slice(0, 200)
    const sum = visible.reduce((n, v) => n + v.quantity, 0n)
    let running = 0n
    for (const v of visible) {
      const row = button('', () => {
        if (plan || submitting) return
        buy = !v.bid
        el('qty').value = String(v.quantity)
        el('limit').value = String(v.total)
        el('mode').value = 'take'
        update()
      })
      row.className = 'row' + (v.bid ? ' bid' : '')
      for (const value of [
        price(v.total, v.quantity),
        v.quantity.toString(),
        v.author,
        v.o.until - clock() + 's',
      ]) {
        const span = document.createElement('span')
        span.textContent = value
        row.append(span)
      }
      box.append(row)
      running += v.quantity
      const bar = document.createElement('i')
      bar.style.height = String((running * 100n) / sum) + '%'
      bars.append(bar)
    }
    txt('volume', sum + ' units' + (list.length > 200 ? ' · top 200' : ''))
  }
  function receive(
    author: string,
    packet: Uint8Array,
    o: Offer,
    run: number,
    deadline: number,
    source: string,
  ) {
    const bid = o.sell === quote && o.buy === base
    if (
      gone ||
      run !== generation ||
      Date.now() >= deadline ||
      (!bid && (o.sell !== base || o.buy !== quote)) ||
      o.until <= clock() + 3 ||
      o.issued > clock() + 1 ||
      String(o.taker) !== '0'
    )
      return
    // A provisional claim from another session cannot overwrite a real quote.
    const key = [source, o.maker, o.family, o.end].join('/')
    const old = book.get(key)
    if ((old && old.o.issued >= o.issued) || (!old && book.size >= 2048)) return
    book.set(key, {
      o,
      author,
      packet,
      deadline,
      bid,
      quantity: BigInt(bid ? o.want : o.give),
      total: BigInt(bid ? o.give : o.want),
    })
    return true
  }
  function stop() {
    if (submitting) return
    const p = plan
    plan = undefined
    notice(
      p?.make
        ? 'Stopped refreshing. A signed quote can still fill for up to 15 seconds.'
        : 'Search stopped.',
    )
    update()
  }
  async function tick() {
    const p = plan
    if (!p || working || gone) return
    working = true
    try {
      if (clock() >= p.end) {
        stop()
        return
      }
      if (p.make) {
        if (performance.now() < p.next) return
        p.next = performance.now() + 2500
        const seats = await Promise.all(
          p.levels.map((l) => desk(p.slot, l.family, p.end)),
        )
        if (plan !== p) return
        const d = seats[0]
        sync(d)
        if (
          seats.some(
            (x) =>
              x.mode < 3 || x.auth !== current?.auth || x.child !== d.child,
          )
        ) {
          stop()
          notice('Trading authority changed. Refresh the account.')
          return
        }
        const before = p.levels.length
        p.levels = p.levels.filter((_, i) => !seats[i].used)
        if (!p.levels.length) {
          stop()
          notice('All levels filled on chain.')
          return
        }
        if (p.levels.length < before) {
          notice('Fill confirmed · ' + p.levels.length + ' remaining')
          p.until = 0
        }
        if (!channel?.ready()) {
          notice('Waiting for the public room…')
          return
        }
        if (d.now + 6 >= p.until && d.now + 4 < p.end) {
          const until = Math.min(d.now + 14, p.end)
          const packets: Uint8Array[] = []
          notice(
            'Signing ' +
              p.levels.length +
              ' price level' +
              (p.levels.length === 1 ? '' : 's') +
              '…',
          )
          for (const l of p.levels) {
            const give = String(p.buy ? l.total : l.quantity)
            packets.push(
              bytes(
                await call('quote', {
                  offer: {
                    chain: d.chain,
                    maker: d.child,
                    auth: d.auth,
                    taker: '0',
                    family: l.family,
                    end: p.end,
                    issued: d.now,
                    until,
                    sell: p.buy ? quote : base,
                    buy: p.buy ? base : quote,
                    give,
                    want: String(p.buy ? l.quantity : l.total),
                    minimum: give,
                  },
                }),
              ),
            )
            if (plan !== p || gone) return
          }
          const data = bytes(await call('offer_batch', { packets }))
          if (plan !== p || gone || !channel?.ready()) return
          if (clock() + 3 >= until)
            throw Error('Signing took too long. Try again.')
          notice('Preparing proof of work…')
          const n = await channel.publish(
            data,
            (until - clock()) * 1000,
            () => plan === p && !gone,
          )
          if (plan !== p || gone) return
          p.until = until
          notice(
            n
              ? 'Live · ' +
                  p.levels.length +
                  ' level' +
                  (p.levels.length === 1 ? '' : 's') +
                  '. Refreshing until filled or stopped.'
              : 'Offer ready. Waiting for a peer.',
          )
        }
      } else {
        const matches = [...book.entries()].filter(
          ([, v]) =>
            v.bid !== p.buy &&
            v.quantity === p.quantity &&
            (p.buy ? v.total <= p.total : v.total >= p.total) &&
            Date.now() < v.deadline &&
            v.o.until > clock() + 3,
        )
        matches.sort(([, a], [, b]) =>
          a.total === b.total
            ? 0
            : (a.total < b.total ? -1 : 1) * (p.buy ? 1 : -1),
        )
        if (!matches.length) return
        const [key, v] = matches[0]
        let id
        try {
          id = await call('fill', {
            child: current!.child,
            author: v.author,
            packet: v.packet,
            amount: v.o.give,
            payment: v.o.want,
            beforeSubmit: (verified: Offer) => {
              if (
                gone ||
                plan !== p ||
                book.get(key) !== v ||
                clock() >= p.end ||
                Date.now() >= v.deadline ||
                clock() + 3 >= verified.until
              )
                return false
              submitting = true
              plan = undefined
              update()
              notice('Submitting both transfers through Home…')
              return true
            },
          })
        } catch (e) {
          if (submitting) throw e
          if (book.get(key) === v) book.delete(key)
          if (plan === p)
            notice('Skipped an unverifiable quote. Still looking…')
          return
        }
        if (!submitting) return
        book.delete(key)
        notice(
          'Submitted ' +
            (id || 'to the node') +
            '. Check the transfer in Tokens.',
        )
      }
    } catch (e) {
      if (plan !== p && !submitting) return
      plan = undefined
      notice(error(e))
    } finally {
      working = false
      submitting = false
      update()
    }
  }
  click('start', async () => {
    if (!current || current.mode < 3) {
      await manage()
      return
    }
    if (paused) throw Error('Join the public room to trade.')
    if (plan || working || gone || submitting) return
    if (
      Number(el('base').value) !== base ||
      Number(el('quote').value) !== quote
    )
      throw Error('Select View to apply the new market before trading.')
    const make = el('mode').value === 'make'
    plan = {
      buy,
      make,
      slot: child(),
      quantity: units('qty'),
      total: units('limit'),
      levels:
        el('mode').value === 'make'
          ? orderLevels().map((level) => ({ ...level, family: randomID() }))
          : [],
      end: clock() + (make ? 300 : 60),
      next: 0,
      until: 0,
    }
    notice(
      make
        ? current.mode === 4
          ? 'Signing on this device…'
          : 'Signing in Vault…'
        : 'Waiting for a matching price and size…',
    )
    update()
    tick()
  })
  click('cancel', stop)
  click('buy', () => {
    buy = true
    update()
  })
  click('sell', () => {
    buy = false
    update()
  })
  click('buys', () => {
    bids = true
    update()
    renderBook()
  })
  click('sells', () => {
    bids = false
    update()
    renderBook()
  })
  for (const id of ['qty', 'limit', 'mode']) el(id).oninput = update
  function market() {
    const a = Number(units('base', 4294967295n)),
      b = Number(units('quote', 4294967295n))
    if (a === b) throw Error('Choose two different token IDs.')
    if (a === quote && b === base) {
      for (const v of book.values()) {
        v.bid = !v.bid
        ;[v.quantity, v.total] = [v.total, v.quantity]
      }
    } else if (a !== base || b !== quote) book.clear()
    base = a
    quote = b
    sessionStorage.setItem(selection, base + '/' + quote)
    joinMarket()
    lastPage = ''
    txt('lines', 'Opening Chat…')
    el('qty').value = ''
    el('limit').value = ''
    extras.length = 0
    el('levels').replaceChildren()
    el('asset').replaceChildren(
      ...[a, b].map((x) => new Option('Token #' + x, String(x))),
    )
    update()
    renderBook()
    chat()
  }
  click('show', market)
  click('flip', () => {
    el('quote').value = String(base)
    el('base').value = String(quote)
    market()
  })
  async function refresh() {
    const s = String(units('slot', 255n)),
      name = user + '+' + s
    const d = await desk(name)
    if (gone || String(el('slot').value) !== s) return
    current = d
    slot = s
    localStorage.setItem('pit.child.' + user, s)
    sync(d)
    const descriptions = [
      'You can browse quotes now. Enable trading to place an order.',
      'This account has another policy. Choose an unused child number.',
      'Choose an offer signing method.',
      'Active · Vault signing',
      'Active · P-256 signing',
    ]
    txt('account', d.mode === 0 ? user : name)
    txt('state', name + ' · ' + descriptions[d.mode])
    txt(
      'action',
      JSON.stringify(
        [
          {
            sender: user,
            service: 'accounts',
            method: 'newAccount',
            data: { name, authService: 'pit', mode: 'requireNew' },
          },
        ],
        null,
        2,
      ),
    )
    show('create', d.mode === 0)
    show('funding', [0, 2, 3, 4].includes(d.mode))
    show('method', d.mode === 0 || d.mode === 2)
    txt(
      'enable',
      d.mode === 0 ? 'Create and enable trading' : 'Enable and request deposit',
    )
    show('exit', d.mode >= 3 || d.mode === 2)
    show('revoke', d.mode >= 3)
    status(
      d.mode >= 3
        ? 'Signed in as ' + user + '. Your trading account is active.'
        : 'Signed in as ' + user + '. ' + descriptions[d.mode],
    )
    update()
  }
  async function manage() {
    setup().showModal()
    txt('setupStatus', '')
    await refresh()
  }
  click('account', manage)
  click('manage', manage)
  click('close', () => setup().close())
  click('check', refresh)
  el('slot').oninput = () => {
    for (const id of ['create', 'funding', 'exit']) show(id, false)
    txt('state', 'Check the selected account first.')
  }
  click('copy', async () => {
    await navigator.clipboard.writeText(el('action').textContent!)
    txt('setupStatus', 'Action copied.')
  })
  click('balance', async () => {
    const token = Number(el('asset').value)
    txt(
      'funds',
      'Parent balance · #' +
        token +
        ' · ' +
        (await call('wallet_balance', { token })),
    )
  })
  for (const id of ['enable', 'withdraw', 'revoke'])
    click(id, async () => {
      if (
        !current ||
        child() !== user + '+' + el('slot').value ||
        plan ||
        working ||
        submitting
      )
        throw Error('Stop active trading and check this account first.')
      const token = Number(el('asset').value),
        amount = el('amount').value.trim()
      const args =
        id === 'enable'
          ? {
              create: current.mode === 0,
              device: el('signer').value === 'device',
              assets: [base, quote],
              token,
              amount,
            }
          : id === 'withdraw'
            ? { token, amount: String(units('withdrawal')) }
            : {}
      submitting = true
      update()
      txt('setupStatus', 'Waiting for Home…')
      try {
        const receipt = await call(id, { child: current.child, ...args })
        txt('setupStatus', 'Submitted ' + receipt)
        el('amount').value = ''
        el('withdrawal').value = ''
        await refresh()
      } finally {
        submitting = false
        update()
      }
    })
  el('slot').value = slot
  const last = sessionStorage.getItem(selection)?.split('/')
  if (
    last?.length === 2 &&
    last[0] !== last[1] &&
    last.every((x) => /^[1-9][0-9]{0,9}$/.test(x) && Number(x) <= 4294967295)
  ) {
    el('base').value = last[0]
    el('quote').value = last[1]
  }
  market()
  await refresh()
  joinMarket()
  setInterval(() => {
    if (!gone) {
      const work = channel?.workStatus()
      txt(
        'work',
        work
          ? 'Proof of work · ' +
              work.bits +
              ' bit' +
              (work.bits === 1 ? '' : 's') +
              ' required locally'
          : '',
      )
      renderBook()
      tick()
    }
  }, 1000)
  setInterval(() => {
    if (!gone && !document.hidden) chat()
  }, 6500)
}
if (!onlyInHome())
  boot().catch((e) => {
    txt('account', 'Offline')
    status(error(e))
  })
