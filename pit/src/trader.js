import { matchOrder, requested, fits, bestQuote } from './intent.js'
import { peerNetwork, parse } from './peer.js'
import {
  market,
  route,
  publicOrder,
  quoteTerms,
  terms,
  amount,
  fields,
  requireThat as ok,
  uuid,
  idOf,
  encode,
  PSI,
  nativeAsset,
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
  'Checking payments',
  'Verifying fill',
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
  let progress = null
  function report(stage, detail, canStop = false, market = progress?.market) {
    progress = { stage, detail, canStop, market, at: Date.now() }
    redraw()
  }
  function stop() {
    if (progress?.canStop) report('Canceled', 'Nothing submitted')
  }
  wallet.receipts ??= {}
  wallet.revisions ??= {}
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
          if (market(d.market) && !market(d.market).coin)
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
    if (!nativeAsset(t.give))
      ok(free(t.give, o.id) >= t.out, 'Deposit more of the outgoing asset')
    const signature = await sign('offer', o)
    await mesh.publish('listings', { order: o, signature }, 15000)
    if (market(o.market)?.coin) wallet.revisions[signature] = o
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
    if (market(o.market)?.coin)
      ok(
        state.networks.includes(market(o.market).coin),
        'Start the regtest node first',
      )
    const coin = market(o.market)?.coin
    if (coin && coin !== 'btc' && o.side === 'sell')
      ok(
        state.credit[coin] >= terms(o).out,
        'Use a size covered by one confirmed wallet output after fees',
      )
    // Never make two sizes simultaneously affordable by treating a revision as a new order.
    if (old)
      ok(
        equality([old.order.side, old.order.flip], [o.side, o.flip]),
        'Withdraw the previous side before changing direction',
      )
    if (market(o.market)?.coin && o.side === 'buy') {
      const match = matchOrder(o, active(), id)
      ok(match, 'No exact-size native offer within your limit. No PSI locked.')
      await fill(match)
      return 'matched'
    }
    if (!old && !market(o.market)?.coin) {
      const cross = matchOrder(o, active(), id)
      if (cross) {
        await fill(cross)
        return 'matched'
      }
    }
    if (old) ok(old.stop > 0, 'Previous withdrawal is still expiring')
    await advertise({ order: o, stop: Date.now() + 300000 })
    report(
      'Order live',
      'Refreshing until filled, withdrawn or five minutes pass',
      false,
      o.market,
    )
    return 'posted'
  }
  async function cancel(uuid) {
    const entry = wallet.own[uuid]
    if (!entry) return
    entry.stop = 0
    report(
      'Refresh stopped',
      'A signed order can still fill until it expires.',
      false,
      entry.order.market,
    )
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
    report(
      'Checking offer',
      'Verifying the exact price, size and seller signature',
      true,
      o.market,
    )
    try {
      const checkStage = () =>
        ok(progress.canStop, 'Canceled before submission')
      await verifySigner(person(o.maker), route(chain, 'offer', o), signature)
      checkStage()
      const data = { order: o, signature }
      if (nativeAsset(t.give)) {
        report(
          'Preparing recovery',
          'Checking the signed return and funding output',
          true,
        )
        const coin = nativeAsset(t.give).coin
        const offer =
          coin === 'btc' ? undefined : await getReturn(o, signature, coin)
        checkStage()
        const recovery = await api('prepare', {
          offer,
          ...data,
          approval: await sign('prepare', o, id),
        })
        checkStage()
        ok(
          (!offer ||
            (offer.anchor === recovery.anchor &&
              offer.payment === recovery.payment &&
              offer.refund === recovery.refund &&
              recovery.coin === coin)) &&
            recovery.id === idOf(o) &&
            recovery.buyer === id &&
            recovery.seller === o.maker &&
            recovery.locked === t.in &&
            recovery.amount === t.out &&
            recovery.refund &&
            recovery.payment,
          'Incorrect recovery terms',
        )
        wallet.receipts[recovery.id] = recovery
        save()
        data.recovery = recovery
        data.approval = await sign('lock', o, id, recovery)
      } else data.approval = await sign('take', o, id)
      checkStage()
      publicOrder(o)
      report(
        nativeAsset(t.give) ? 'Locking PSI' : 'Submitting exchange',
        nativeAsset(t.give)
          ? 'Signed recovery saved in this tab'
          : 'Applying both transfers together',
      )
      await api('fill', data)
      await refresh()
      report(
        nativeAsset(t.give) ? 'PSI locked' : 'Trade complete',
        nativeAsset(t.give)
          ? 'Tracking payment and recovery automatically'
          : 'Both transfers settled',
      )
    } catch (e) {
      if (progress.stage === 'Canceled') return
      report('Check activity', e.message)
      throw e
    }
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
    ok(!m.coin, 'Choose a token market')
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
    const generation = job
    await mesh.publish('presence', { market: next }, 30000)
    if (generation === job)
      presence = next && job?.running ? { market: next, at: Date.now() } : null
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
  let job = null
  const makers = (m) =>
    available.filter(
      (a) =>
        a.market === m.id && a.expires > Date.now() && mesh.connected(a.peer),
    )
  const current = () => job?.running
  const inFlight = (j) =>
    j.rows.some((r) => ['Signing', 'Settling'].includes(r.status))
  const cancellable = () => current() && !inFlight(job)
  function finish(j, status) {
    if (!j?.running) return
    clearTimeout(j.timer)
    j.running = false
    j.status = status
    if (j.kind === 'stand') {
      presence = null
      offerAvailability(null).catch(() => {})
    }
    redraw()
  }
  function abandon(j, status) {
    if (!j?.running || inFlight(j)) return
    finish(j, status)
    for (const r of j.rows) if (live(r)) decline(r).catch(() => {})
  }
  function stopPrivate() {
    abandon(job, 'Canceled')
  }
  async function startPrivate(input) {
    ok(
      !current() && Object.keys(wallet.waiting).length === 0,
      'Finish your current private trade first',
    )
    const { side, flip, size, minimum, limit, budget, kind } = input
    const m = market(input.market)
    ok(m && !m.coin && availablePrivate(m), 'Open your private balances first')
    ok(['stand', 'limit', 'market'].includes(kind))
    const n = requested(m, flip, side, size)
    ok(requested(m, flip, side, minimum) <= n, 'Minimum exceeds requested size')
    const [base, denom] = pair(m, flip)
    if (kind === 'market') {
      ok(!limit && typeof budget === 'string', 'Set the total protection')
      const total = amount(denom, budget)
      ok(
        side === 'sell'
          ? wallet.private[base].n >= n
          : wallet.private[denom].n >= total,
        'Insufficient private balance',
      )
    } else {
      ok(!budget)
      const max = terms({ ...input, price: limit })
      terms({ ...input, price: limit }, minimum)
      ok(wallet.private[max.give].n >= max.out, 'Insufficient private balance')
    }
    const now = Date.now(),
      standing = kind === 'stand'
    const peers = standing ? [] : makers(m).slice(0, 8)
    ok(standing || peers.length, 'No available makers in this market')
    const j = (job = {
      ...input,
      requested: size,
      rows: [],
      running: true,
      until: now + (standing ? 300000 : 10000),
      status: standing ? 'Ready to quote' : 'Requesting quotes',
      started: now,
    })
    redraw()
    if (standing) {
      try {
        await offerAvailability(m)
      } catch (e) {
        finish(j, 'Could not share availability')
        throw e
      }
      return
    }
    // Local protection never leaves the requester. Each maker sees a distinct ID.
    const pending = peers.map(async ({ peer }) => {
      const pkt = {
        kind: 'ask',
        id: crypto.randomUUID(),
        market: m.id,
        flip,
        side,
        size,
        until: j.until,
      }
      const row = { ...pkt, peer, requested: size, minimum, limit, budget }
      j.rows.push(row)
      set(row, 'Quote requested')
      try {
        await send(peer, pkt)
      } catch {
        set(row, 'Unavailable')
      }
    })
    j.timer = setTimeout(
      () =>
        choose(j).catch((e) => {
          if (j.running) {
            abandon(j, 'Exchange stopped')
            notice(e.message)
          }
        }),
      1500,
    )
    await Promise.all(pending)
  }
  async function choose(j) {
    if (!j.running || job !== j) return
    const best = bestQuote(j.rows)
    if (!best) {
      abandon(
        j,
        j.rows.some((r) => r.q)
          ? 'No quote within limits'
          : 'No matching quotes',
      )
      return
    }
    j.winner = best.r
    j.status = 'Checking payments'
    for (const r of j.rows)
      if (r !== best.r && live(r)) decline(r).catch(() => {})
    await select(best.r, best.size)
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
      until: r.until,
    }
    const t = quoteTerms(q)
    ok(
      wallet.private[t.give]?.n >= t.out,
      'Insufficient private funds at maximum size',
    )
    r.q = q
    set(r, 'Quote sent')
    await send(r.peer, {
      kind: 'quote',
      id: r.id,
      q,
      permit: await permit(r.peer, r.market, r.id, q.until),
    })
  }
  async function select(r, size) {
    ok(live(r) && r.status === 'Quote received', 'Select a current quote')
    const t = fits(r, r.q, size)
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
    Object.assign(r, { p, size, debit, projectionOfMaker })
    set(r, 'Checking payments')
    await send(r.peer, {
      kind: 'select',
      id: r.id,
      plan: p,
      size,
      takerLeg: debit.leg,
      permit: await permit(r.peer, r.market, r.id, r.until),
    })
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
  async function completeQuote(r) {
    ok(
      live(r) &&
        r.status === 'Verifying fill' &&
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
    ok(
      live(r) &&
        r.status === 'Verifying fill' &&
        state.revision === r.p.makerRevision,
      'Canceled, expired or wallet changed',
    )
    set(r, 'Settling')
    stage(r, a.next, t.give, t.take, r.received)
    await send(r.peer, { kind: 'accept', id: r.id, makerLeg: a.leg, approval })
    set(r, 'Settling')
  }
  async function decline(r) {
    ok(live(r) && !['Signing', 'Settling'].includes(r.status))
    set(r, 'Canceled')
    try {
      await send(r.peer, { kind: 'decline', id: r.id })
    } catch {
      notice('Stopped locally. Peer is offline.')
    }
  }
  const returnRequests = new Map(),
    issued = new Map()
  wallet.payouts ??= {}
  async function coinKeys(coin) {
    const seed = sessionStorage.getItem(
      'regtest-wallet/' + chain + '-' + id + '/' + coin,
    )
    ok(seed, 'Open the native wallet first')
    const { account } = await import('/vendor/native/wallet.mjs')
    return account(seed, coin)
  }
  async function getReturn(o, signature, coin) {
    const buyer = (await coinKeys(coin)).output(0),
      request = crypto.randomUUID()
    const offer = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          returnRequests.delete(request)
          reject(Error('Seller offline or funding unavailable. No PSI locked.'))
        },
        Math.min(4500, Math.max(100, o.until - Date.now())),
      )
      returnRequests.set(request, {
        peer: o.maker,
        accept: (value) => {
          clearTimeout(timer)
          returnRequests.delete(request)
          resolve(value)
        },
      })
      send(o.maker, {
        kind: 'recovery-request',
        id: request,
        order: o,
        signature,
        buyer,
      }).catch(reject)
    })
    const { verifyReturn } = await import('/vendor/native/wallet.mjs')
    ok(
      offer.buyer === buyer && offer.coin === coin,
      'Unexpected native destination',
    )
    verifyReturn(offer, coin)
    return offer
  }
  async function provideReturn(peer, x) {
    const o = wallet.revisions[x.signature]
    if (
      !o ||
      !equality(o, x.order) ||
      o.maker !== id ||
      state.consumed.includes(idOf(o))
    )
      return
    const t = publicOrder(o)
    const coin = nativeAsset(t.give)?.coin
    if (!coin || coin === 'btc' || !/^76a914[0-9a-f]{40}88ac$/.test(x.buyer))
      return
    if ((issued.get(peer) || 0) > Date.now()) return
    issued.set(peer, Date.now() + 1400)
    const keys = await coinKeys(coin)
    const { pairSpends } = await import('/vendor/native/wallet.mjs')
    const command = { kind: 'snapshot' }
    const snap = await api('wallet', {
      coin,
      command,
      sig: await sign('wallet', coin, command),
    })
    const { raw, offer } = pairSpends(keys, coin, snap, x.buyer, t.out)
    publicOrder(o)
    wallet.payouts[offer.payment] = {
      raw,
      peer,
      signature: x.signature,
      anchor: offer.anchor,
      until: o.until + 60000,
    }
    save()
    await send(peer, { kind: 'recovery-response', id: x.id, offer })
  }
  async function receive(peer, { packet: x, sig }) {
    ok(x && uuid(x.id))
    await verifySigner(person(peer), route(chain, 'direct', peer, id, x), sig)
    if (x.kind === 'recovery-request') return provideReturn(peer, x)
    if (x.kind === 'recovery-response') {
      const request = returnRequests.get(x.id)
      if (request?.peer === peer) request.accept(x.offer)
      return
    }
    const r = threads.get(x.id),
      m = market(x.market)
    if (x.kind === 'ask') {
      if (
        r ||
        !presence ||
        presence.market !== x.market ||
        !m ||
        m.coin ||
        !Number.isSafeInteger(x.until) ||
        !(x.until > Date.now() + 2000 && x.until <= Date.now() + 12000) ||
        !current() ||
        job.kind !== 'stand' ||
        job.until < x.until ||
        job.flip !== x.flip ||
        job.side !== opposite(x.side) ||
        job.rows.some(live) ||
        inFlight(job)
      )
        return
      if (
        requests.get(peer) > Date.now() ||
        [...threads.values()].some((t) => t.peer === peer && live(t))
      )
        return
      requests.set(peer, Date.now() + 5000)
      fields(x, 'kind id market flip side size until')
      const n = requested(m, x.flip, x.side, x.size)
      const base = pair(m, x.flip)[0]
      if (n < amount(base, job.minimum)) return
      const row = { ...x, peer }
      job.rows.push(row)
      job.winner = row
      set(row, 'Request received')
      await respond(
        row,
        job.limit,
        job.minimum,
        n < amount(base, job.size) ? x.size : job.size,
      )
      return
    }
    if (!r || r.peer !== peer || !live(r)) return
    if (x.kind === 'decline' && !['Settling', 'Signing'].includes(r.status)) {
      set(r, 'Passed')
      if (current() && job.winner === r && job.kind !== 'stand')
        finish(job, 'Peer canceled')
      return
    }
    if (x.kind === 'quote' && r.status === 'Quote requested') {
      quoteTerms(x.q)
      ok(
        x.q.until === r.until &&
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
      set(r, 'Verifying fill')
      await completeQuote(r)
    } else if (x.kind === 'accept' && r.status === 'Checking payments') {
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
      ok(r.status === 'Checking payments' && live(r))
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
  async function payIfAuthorized(s) {
    const order = wallet.revisions[s.signature]
    if (
      !order ||
      !equality(order, s.order) ||
      idOf(order) !== s.id ||
      order.maker !== id ||
      s.created > order.until ||
      s.created < order.at - 2000 ||
      state.heights[s.coin] >= s.locktime
    )
      return
    const t = terms(order)
    if (!nativeAsset(t.give) || s.amount !== t.out || s.locked !== t.in) return
    await verifySigner(state.me, route(chain, 'offer', order), s.signature)
    const action = 'pay'
    const sig = await sign(
      'bitcoin',
      s.id,
      action,
      s.anchor,
      s.payment,
      s.locked,
    )
    const payout = wallet.payouts[s.payment]
    if (s.coin !== 'btc')
      ok(
        payout &&
          payout.peer === s.buyer &&
          payout.signature === s.signature &&
          payout.anchor === s.anchor,
        'No matching wallet payment',
      )
    await api('native', { id: s.id, action, sig, raw: payout?.raw })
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
    const previous = state
    state = s
    for (const row of s.swaps) {
      const prior = previous?.swaps.find((p) => p.id === row.id)
      if (
        !progress?.canStop &&
        !row.outcome &&
        (!prior || prior.txid !== row.txid)
      )
        report(
          row.txid
            ? row.txid === row.payment
              ? 'Payment sent'
              : 'Recovery sent'
            : 'PSI locked',
          row.txid
            ? 'Checking the winning native spend'
            : 'Tracking automatic payment and recovery',
          false,
          row.order.market,
        )
      if (!row.outcome && !row.txid && row.seller === id) {
        try {
          await payIfAuthorized(row)
        } catch (e) {
          notice(e.message)
        }
      } else if (!progress?.canStop && prior && !prior.outcome && row.outcome) {
        report(
          row.outcome === 'paid' ? 'PSI released' : 'PSI refunded',
          'Native spend proven after two confirmations',
          false,
          row.order.market,
        )
      }
    }
    for (const [key, v] of Object.entries(wallet.payouts))
      if (v.until < Date.now()) delete wallet.payouts[key]
    for (const [sig, o] of Object.entries(wallet.revisions))
      if (o.until + 60000 < Date.now()) delete wallet.revisions[sig]
    if (
      previous &&
      !progress?.canStop &&
      s.history[0]?.kind === 'trade' &&
      previous.history[0]?.time !== s.history[0].time
    )
      report(
        'Trade complete',
        'Both transfers settled',
        false,
        s.history[0].order.market,
      )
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
        if (r) {
          set(r, 'Settled')
          if (job?.winner === r) finish(job, 'Settled')
        }
        notice('Private exchange settled')
      } else if (now > entry.until + 3000) {
        delete wallet.waiting[oid]
        save()
        if (job?.winner?.id === oid) finish(job, 'Expired without settlement')
      }
    }
    if (current() && now > job.until + (inFlight(job) ? 3000 : 0))
      finish(job, 'Expired')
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
    async coinCommand(coin, command) {
      const out = await api('wallet', {
        coin,
        command,
        sig: await sign('wallet', coin, command),
      })
      if (
        command.kind === 'connect' ||
        command.kind === 'deposit' ||
        command.kind === 'withdraw'
      )
        await refresh()
      return out
    },
    deposit,
    privateAccount,
    availablePrivate,
    place,
    cancel,
    fill,
    stop,
    get progress() {
      return progress
    },
    startPrivate,
    stopPrivate,
    cancellable,
    get job() {
      return job
    },
    get presence() {
      return presence
    },
    makers,
    messages: (m) =>
      messages.filter(
        (x) => x.data.market === (m?.id || 'lobby') && x.expires > Date.now(),
      ),
    chat: (m, text) =>
      mesh.publish('conversation', { market: m?.id || 'lobby', text }, 3600000),
    close,
  }
}
