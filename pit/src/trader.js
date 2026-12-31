import { peerNetwork, parse } from './peer.js'
import {
  market,
  bridgeMarket,
  route,
  publicOrder,
  quoteTerms,
  terms,
  fields,
  requireThat as ok,
  uuid,
  idOf,
  encode,
  PSI,
  BTC,
  equality,
} from './protocol.js'
import {
  walletKeys,
  confidential,
  makeLeg,
  receiveLeg,
  verifySigner,
} from './ct.js'
import { atoms, pair } from './ledger.js'

// Per-tab test profiles. A reload restores pending openings and order families.
function store(id, value) {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open('pit-sessions-v1', 1)
    db.onupgradeneeded = () => db.result.createObjectStore('profiles')
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const tx = db.result.transaction(
        'profiles',
        value ? 'readwrite' : 'readonly',
      )
      const bucket = tx.objectStore('profiles')
      const r = value ? bucket.put(value, id) : bucket.get(id)
      tx.oncomplete = () => {
        db.result.close()
        resolve(r.result)
      }
      tx.onabort = () => reject(tx.error)
    }
  })
}
const opposite = (side) => (side === 'sell' ? 'buy' : 'sell')
const pendingStages = [
  'Request received',
  'Quote requested',
  'Quote sent',
  'Quote received',
  'Awaiting approval',
  'Review trade',
  'Signing',
  'Settling',
]
const key = 'pit-profile-v1'
export async function trader(redraw, notice) {
  let credentials = JSON.parse(sessionStorage.getItem(key) || 'null')
  async function api(op, arg = {}) {
    const response = await fetch('/api', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + (credentials?.token || ''),
      },
      body: JSON.stringify({ op, arg }),
    })
    const data = await response.json()
    if (!response.ok) throw Error(data.error || 'Test node unavailable')
    return data
  }
  if (credentials) {
    try {
      await api('status', { id: 'open' })
    } catch (e) {
      if (e.message !== 'Session ended') throw e
      credentials = null
    }
  }
  const keys = await walletKeys(
    credentials ? await store(credentials.token) : null,
  )
  if (!credentials) {
    credentials = await api('join', {
      signKey: keys.signKey,
      receiveKey: keys.receiveKey,
    })
    await store(credentials.token, keys.storage)
    sessionStorage.setItem(key, JSON.stringify(credentials))
  }
  const { chain, id } = credentials
  const local = 'pit-state-' + chain + '-' + id
  const wallet = JSON.parse(
    sessionStorage.getItem(local) ||
      '{"private":{},"own":{},"waiting":{},"contacts":{},"authorized":false,"always":[]}',
  )
  const save = () => sessionStorage.setItem(local, JSON.stringify(wallet))
  const sign = (kind, ...args) => keys.sign(route(chain, kind, ...args))
  const ct = await confidential(
    await (await fetch('/engines/ct.wasm')).arrayBuffer(),
  )
  let state,
    stopped = false,
    ready = false
  const threads = new Map(),
    requests = new Map(),
    verified = new Map()
  let listing = [],
    available = [],
    messages = []
  let presence = null,
    renewing = false,
    lastSent = 0
  const mesh = await peerNetwork({
    chain,
    actor: id,
    api,
    onData: receive,
    onChange: (key) => {
      if (ready) rebuild(key).catch((e) => notice(e.message))
    },
    onError: notice,
  })
  const person = (peer) => mesh.roster.get(peer)
  const display = (peer) =>
    person(peer)?.name || wallet.contacts[peer]?.name || 'trader ' + peer
  const live = (r) => pendingStages.includes(r.status) && r.until > Date.now()
  function set(r, status, until = r.until) {
    r.status = status
    r.until = until
    threads.set(r.id, r)
    redraw()
  }
  async function rebuild(which) {
    const now = Date.now()
    if (which === 'conversation') {
      messages = mesh.snapshots.conversation.filter(
        ({ data: d }) =>
          d &&
          typeof d.text === 'string' &&
          d.text.length <= 240 &&
          (d.market === 'lobby' || market(d.market)),
      )
    }
    if (which === 'presence') {
      const opts = new Map()
      for (const { author, data: d, expires } of mesh.snapshots.presence)
        if (author !== id && d && Object.hasOwn(d, 'market')) {
          opts.delete(author)
          if (market(d.market) && d.market !== bridgeMarket.id)
            opts.set(author, { peer: author, market: d.market, expires })
        }
      available = [...opts.values()]
    }
    if (which === 'listings') {
      const snap = mesh.snapshots.listings
      const best = new Map()
      for (const e of snap) {
        try {
          const { order: o, signature } = e.data
          if (
            !o ||
            o.maker !== e.author ||
            e.expires <= now ||
            !uuid(o.id) ||
            !Number.isSafeInteger(o.rev)
          )
            continue
          const k = idOf(o)
          if (o.rev <= (best.get(k)?.order.rev || 0)) continue
          if (!o.cancel) {
            publicOrder(o, now)
            if (!verified.has(e.id)) {
              await verifySigner(
                person(e.author),
                route(chain, 'offer', o),
                signature,
              )
              verified.set(e.id, e.expires)
            }
          }
          best.set(k, { order: o, signature })
        } catch {}
      }
      if (mesh.snapshots.listings === snap)
        listing = [...best.values()].filter((x) => !x.order.cancel)
    }
    redraw()
  }
  function active() {
    return listing.filter(
      ({ order: o }) =>
        o.until > Date.now() &&
        person(o.maker) &&
        !state.consumed.includes(idOf(o)),
    )
  }
  function free(token, exempt) {
    let n = state.funds[token] || 0
    for (const { order: o } of Object.values(wallet.own)) {
      if (
        o.id === exempt ||
        o.until <= Date.now() ||
        state.consumed.includes(idOf(o))
      )
        continue
      const t = terms(o)
      if (t.give === token) n -= t.out
    }
    return n
  }
  async function advertise(entry) {
    const o = { ...entry.order, rev: entry.order.rev + 1, at: Date.now() }
    o.until = o.at + 15000
    const t = publicOrder(o)
    if (t.give !== BTC)
      ok(free(t.give, o.id) >= t.out, 'Deposit more of the outgoing asset')
    const signature = await sign('offer', o)
    await mesh.publish('listings', { order: o, signature }, 15000)
    entry.order = o
    lastSent = Date.now()
    wallet.own[o.id] = entry
    save()
    redraw()
  }
  async function place(input) {
    ok(state.enabled, 'Enable trading first')
    ok(!renewing, 'Please wait for the current refresh')
    const old = Object.values(wallet.own).find(
      (e) => e.order.market === input.market,
    )
    const o = {
      ...input,
      id: old?.order.id || crypto.randomUUID(),
      maker: id,
      rev: old?.order.rev || 0,
    }
    if (o.market === bridgeMarket.id)
      ok(state.btc, 'Start the regtest node first')
    // Never make two sizes simultaneously affordable by treating a revision as a new order.
    if (old)
      ok(
        equality([old.order.side, old.order.flip], [o.side, o.flip]),
        'Withdraw the previous side before changing direction',
      )
    await advertise({ order: o, stop: Date.now() + 300000 })
  }
  async function cancel(uuid) {
    const entry = wallet.own[uuid]
    if (!entry) return
    entry.stop = 0
    save()
    const { maker, id: oid, rev } = entry.order
    try {
      await mesh.publish(
        'listings',
        { order: { maker, id: oid, rev: rev + 1, cancel: true } },
        20000,
      )
    } catch {
      notice('Refresh stopped. Signed orders can fill until expiry.')
    }
    redraw()
  }
  async function fill(record) {
    const { order: o, signature } = record,
      t = publicOrder(o)
    ok(
      id !== o.maker && state.enabled && free(t.take) >= t.in,
      'Enable trading and fund the required asset',
    )
    await verifySigner(person(o.maker), route(chain, 'offer', o), signature)
    const approval = await sign('take', o, id)
    await api('fill', { order: o, signature, approval })
    await refresh()
  }
  async function deposit(token, value, always = false) {
    atoms(token, value)
    await api('deposit', {
      token,
      amount: value,
      sig: await sign('deposit', token, value, state.revision),
    })
    wallet.authorized = true
    if (always && !wallet.always.includes(token)) wallet.always.push(token)
    save()
    await refresh()
  }
  async function privateAccount(m) {
    ok(m !== bridgeMarket, 'Choose a token market')
    for (const token of pair(m)) {
      if (!state.points[token]) {
        const { opening, proof } = await ct.grant(chain, id, token)
        wallet.private[token] = opening
        save()
        await api('grant', {
          token,
          proof,
          sig: await sign('private-grant', token, proof),
        })
        await refresh()
      }
      ok(
        wallet.private[token] &&
          ct.point(wallet.private[token]) === state.points[token],
        'Private wallet is out of sync',
      )
    }
    wallet.authorized = true
    save()
  }
  async function offerAvailability(m) {
    const next = m?.id || null
    await mesh.publish('presence', { market: next }, 30000)
    presence = next ? { market: next, at: Date.now() } : null
    redraw()
  }
  async function send(peer, packet) {
    const sig = await sign('direct', id, peer, packet)
    mesh.direct(peer, { packet, sig })
  }
  async function permit(to, m, idOfRequest, until) {
    const auth = { from: id, to, market: m, id: idOfRequest, until }
    return { auth, sig: await sign('projection', auth) }
  }
  async function projection(r, p) {
    ok(
      p.auth.from === r.peer &&
        p.auth.market === r.market &&
        p.auth.id === r.id &&
        p.auth.until === r.until,
    )
    return api('projection', p)
  }
  function availablePrivate(m) {
    return pair(m).every(
      (token) =>
        wallet.private[token] &&
        state.points[token] === ct.point(wallet.private[token]),
    )
  }
  async function request(peer, m, flip, side, size) {
    ok(
      mesh.connected(peer) && availablePrivate(m),
      'Open private balances and connect to a maker',
    )
    ok(
      ![...threads.values()].some((r) => r.peer === peer && live(r)),
      'An active request already exists for this peer',
    )
    const pkt = {
      kind: 'ask',
      id: crypto.randomUUID(),
      market: m.id,
      flip,
      side,
      size,
      until: Date.now() + 60000,
    }
    terms({ ...pkt, price: '1' })
    await send(peer, pkt)
    set({ ...pkt, peer }, 'Quote requested')
  }
  async function respond(r, price, min, max) {
    ok(live(r) && r.status === 'Request received', 'This request expired')
    const q = {
      id: r.id,
      maker: id,
      taker: r.peer,
      market: r.market,
      flip: r.flip,
      side: opposite(r.side),
      price,
      min,
      max,
      until: Date.now() + 60000,
    }
    const t = quoteTerms(q)
    ok(
      wallet.private[t.give]?.n >= t.out,
      'Insufficient private funds at maximum size',
    )
    await send(r.peer, {
      kind: 'quote',
      id: r.id,
      q,
      permit: await permit(r.peer, r.market, r.id, q.until),
    })
    r.q = q
    set(r, 'Quote sent', q.until)
  }
  async function select(r, size) {
    ok(live(r) && r.status === 'Quote received', 'Select a current quote')
    const t = quoteTerms(r.q, size)
    const projectionOfMaker = await projection(r, r.permit)
    ok(availablePrivate(market(r.market)))
    const p = {
      id: r.id,
      maker: r.peer,
      taker: id,
      market: r.market,
      sell: t.give,
      buy: t.take,
      makerRevision: projectionOfMaker.revision,
      takerRevision: state.revision,
      until: r.until,
    }
    const debit = await makeLeg(
      ct,
      chain,
      p,
      id,
      person(r.peer),
      wallet.private[t.take],
      t.in,
    )
    ok(r.status === 'Quote received' && live(r))
    await send(r.peer, {
      kind: 'select',
      id: r.id,
      plan: p,
      size,
      takerLeg: debit.leg,
      permit: await permit(r.peer, r.market, r.id, r.until),
    })
    Object.assign(r, { p, size, debit, projectionOfMaker })
    set(r, 'Awaiting approval')
  }
  function stage(r, next, tokenOut, tokenIn, received) {
    wallet.waiting[r.id] = {
      until: r.until,
      balances: {
        [tokenOut]: next,
        [tokenIn]: ct.combine(wallet.private[tokenIn], received),
      },
    }
    save()
  }
  async function approve(r) {
    ok(
      live(r) &&
        r.status === 'Review trade' &&
        r.p.makerRevision === state.revision,
      'Balance changed or quote expired',
    )
    const t = quoteTerms(r.q, r.size)
    const a = await makeLeg(
      ct,
      chain,
      r.p,
      id,
      person(r.peer),
      wallet.private[t.give],
      t.out,
    )
    const deal = { plan: r.p, makerLeg: a.leg, takerLeg: r.takerLeg }
    const approval = await sign('exchange', deal)
    stage(r, a.next, t.give, t.take, r.received)
    await send(r.peer, { kind: 'accept', id: r.id, makerLeg: a.leg, approval })
    set(r, 'Settling')
  }
  async function decline(r) {
    ok(live(r) && !['Signing', 'Settling'].includes(r.status))
    await send(r.peer, { kind: 'decline', id: r.id })
    set(r, 'Declined')
  }
  async function receive(peer, { packet: x, sig }) {
    ok(x && uuid(x.id))
    await verifySigner(person(peer), route(chain, 'direct', peer, id, x), sig)
    const r = threads.get(x.id),
      m = market(x.market)
    if (x.kind === 'ask') {
      if (
        r ||
        !presence ||
        presence.market !== x.market ||
        !m ||
        m === bridgeMarket ||
        !(x.until > Date.now() && x.until <= Date.now() + 62000)
      )
        return
      if (
        requests.get(peer) > Date.now() ||
        [...threads.values()].some((t) => t.peer === peer && live(t))
      )
        return
      requests.set(peer, Date.now() + 5000)
      fields(x, 'kind id market flip side size until')
      terms({ ...x, price: '1' })
      set({ ...x, peer }, 'Request received')
      notice('New private request from ' + display(peer))
      return
    }
    if (!r || r.peer !== peer || !live(r)) return
    if (x.kind === 'decline' && !['Settling', 'Signing'].includes(r.status)) {
      set(r, 'Declined')
      return
    }
    if (x.kind === 'quote' && r.status === 'Quote requested') {
      quoteTerms(x.q)
      ok(
        x.q.id === r.id &&
          x.q.maker === peer &&
          x.q.taker === id &&
          x.q.market === r.market &&
          x.q.flip === r.flip &&
          x.q.side === opposite(r.side),
      )
      r.q = x.q
      r.permit = x.permit
      set(r, 'Quote received', x.q.until)
    } else if (x.kind === 'select' && r.status === 'Quote sent') {
      const t = quoteTerms(r.q, x.size),
        remote = await projection(r, x.permit)
      const expected = {
        id: r.id,
        maker: id,
        taker: peer,
        market: r.market,
        sell: t.give,
        buy: t.take,
        makerRevision: state.revision,
        takerRevision: remote.revision,
        until: r.until,
      }
      ok(equality(x.plan, expected), 'Changed trade or stale balance')
      const received = await receiveLeg(
        ct,
        keys,
        chain,
        expected,
        peer,
        remote.points[t.take],
        x.takerLeg,
        t.in,
      )
      ok(r.status === 'Quote sent' && live(r))
      Object.assign(r, {
        size: x.size,
        p: expected,
        takerLeg: x.takerLeg,
        received,
      })
      set(r, 'Review trade')
    } else if (x.kind === 'accept' && r.status === 'Awaiting approval') {
      const t = quoteTerms(r.q, r.size)
      ok(state.revision === r.p.takerRevision, 'Wallet changed')
      const deal = { plan: r.p, makerLeg: x.makerLeg, takerLeg: r.debit.leg }
      await verifySigner(
        person(peer),
        route(chain, 'exchange', deal),
        x.approval,
      )
      const money = await receiveLeg(
        ct,
        keys,
        chain,
        r.p,
        peer,
        r.projectionOfMaker.points[t.give],
        x.makerLeg,
        t.out,
      )
      ok(r.status === 'Awaiting approval' && live(r))
      stage(r, r.debit.next, t.take, t.give, money)
      set(r, 'Signing')
      try {
        await api('settle', {
          deal,
          signatures: {
            [id]: await sign('exchange', deal),
            [peer]: x.approval,
          },
        })
        await refresh()
      } catch (e) {
        set(r, 'Settlement failed')
        throw e
      }
    }
  }
  async function bitcoin(s, action) {
    const sig = await sign(
      'bitcoin',
      s.id,
      action,
      s.anchor,
      s.payment,
      s.locked,
    )
    await api('native', { id: s.id, action, sig })
    await refresh()
  }
  async function renew(now) {
    if (renewing) return
    renewing = true
    try {
      if (presence && now - presence.at > 17000)
        await offerAvailability(market(presence.market))
      for (const [oid, e] of Object.entries(wallet.own)) {
        if (state.consumed.includes(idOf(e.order)) || e.order.until <= now) {
          delete wallet.own[oid]
          save()
          continue
        }
        if (now - lastSent > 1100 && e.stop > now && e.order.until - now < 6500)
          await advertise(e)
      }
    } finally {
      renewing = false
    }
  }
  async function poll() {
    if (stopped) return
    const s = await api('poll')
    state = s
    for (const person of s.roster)
      wallet.contacts[person.id] = { name: person.name }
    await mesh.update(s)
    const now = Date.now()
    for (const [oid, entry] of Object.entries(wallet.waiting)) {
      if (
        s.history.some((h) => h.kind === 'private' && h.id === oid) ||
        (await api('status', { id: oid }))
      ) {
        Object.assign(wallet.private, entry.balances)
        delete wallet.waiting[oid]
        save()
        const r = threads.get(oid)
        if (r) set(r, 'Settled')
        notice('Private exchange settled')
      } else if (now > entry.until + 3000) {
        delete wallet.waiting[oid]
        save()
      }
    }
    for (const [k, t] of verified) if (t < now) verified.delete(k)
    for (const [k, r] of threads) if (r.until + 300000 < now) threads.delete(k)
    await renew(now)
    if (ready) redraw()
  }
  let pending = Promise.resolve()
  function refresh() {
    const job = pending.then(poll)
    pending = job.catch(() => {})
    return job
  }
  await refresh()
  ready = true
  let timer
  async function tick() {
    try {
      await refresh()
    } catch (e) {
      notice(e.message)
      if (e.message.includes('Session')) stopped = true
    }
    if (!stopped) timer = setTimeout(tick, 500)
  }
  timer = setTimeout(tick, 400)
  const close = () => {
    stopped = true
    clearTimeout(timer)
    mesh.close()
  }
  window.addEventListener('pagehide', close)
  return {
    id,
    wallet,
    threads,
    mesh,
    display,
    live,
    get state() {
      return state
    },
    active,
    free,
    deposit,
    privateAccount,
    availablePrivate,
    place,
    cancel,
    fill,
    quote: respond,
    select,
    approve,
    decline,
    request,
    bitcoin,
    offerAvailability,
    get presence() {
      return presence
    },
    makers: (m) =>
      available.filter(
        (a) =>
          a.market === m.id && a.expires > Date.now() && mesh.connected(a.peer),
      ),
    messages: (m) =>
      messages.filter(
        (x) => x.data.market === (m?.id || 'lobby') && x.expires > Date.now(),
      ),
    chat: (m, text) =>
      mesh.publish('conversation', { market: m?.id || 'lobby', text }, 3600000),
    close,
  }
}
