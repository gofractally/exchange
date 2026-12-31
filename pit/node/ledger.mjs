import {
  startFunds,
  publicOrder,
  route,
  fields,
  idOf,
  PSI,
  nativeAsset,
  requireThat as ok,
  uid,
  uuid,
  market,
  equality,
} from '../src/protocol.js'
import { verifySigner, verifyLeg } from '../src/ct.js'
import { atoms } from '../src/ledger.js'

const names = ['alex', 'mira', 'sora', 'jo', 'nova', 'lumen', 'parker', 'otto']
const shift = (balances, k, n) => {
  const next = (balances[k] || 0) + n
  ok(Number.isSafeInteger(next) && next >= 0, 'Insufficient trading balance')
  balances[k] = next
}
export function bookkeeper({ ct, btc = null, coins = {}, now = Date.now }) {
  const chain = crypto.randomUUID(),
    people = new Map(),
    used = new Map(),
    spent = new Map()
  const drafts = new Map(),
    swaps = new Map(),
    publicTape = [],
    privateResults = new Map()
  const networks = new Map(Object.entries(coins)),
    heights = {}
  if (btc) networks.set('btc', btc)
  async function walletOperation(u, { coin, command, sig }) {
    const driver = networks.get(coin)
    ok(driver?.connect, 'Regtest wallet unavailable')
    await signed(u, 'wallet', [coin, command], sig)
    if (command.kind === 'connect') {
      ok(
        ![...swaps.values()].some(
          (s) =>
            !s.outcome && s.coin === coin && [s.seller, s.buyer].includes(u.id),
        ),
        'Waiting on native trade',
      )
      await driver.connect(u.id, command.scripts)
      u.enabled = true
    } else if (command.kind === 'destination')
      return driver.destination(command.address)
    else if (command.kind !== 'snapshot') {
      const result = await driver.action(u.id, command)
      heights[coin] = await driver.height()
      return result
    }
    heights[coin] = await driver.height()
    return driver.snapshot(u.id)
  }
  const who = (id) => {
    const u = people.get(id)
    ok(u, 'Unknown trader')
    return u
  }
  function register({ signKey, receiveKey }) {
    ok(
      typeof signKey === 'string' &&
        /^[a-f0-9]{182}$/.test(signKey) &&
        typeof receiveKey === 'string' &&
        /^[a-f0-9]{588}$/.test(receiveKey),
      'Invalid test identity',
    )
    ok(people.size < 128, 'Test room full')
    const i = people.size,
      id = String(i + 1)
    const member = {
      id,
      name:
        names[i % names.length] +
        (i >= names.length ? Math.floor(i / names.length) + 1 : ''),
      signKey,
      receiveKey,
      version: 0,
      key: null,
      seen: 0,
      banned: false,
      signals: [],
      funds: {},
      wallet: startFunds(),
      points: {},
      revision: 0,
      history: [],
      enabled: false,
    }
    people.set(id, member)
    return id
  }
  const publicRow = (u) => ({
    id: u.id,
    name: u.name,
    signKey: u.signKey,
    receiveKey: u.receiveKey,
    key: u.key,
    version: u.version,
    banned: u.banned,
  })
  const remember = (u, event) => {
    u.history.unshift(event)
    u.history.length = Math.min(u.history.length, 64)
  }
  const spendable = (u) => ok(u.enabled, 'Open a test trading account first')
  const signed = (user, kind, values, sig) =>
    verifySigner(user, route(chain, kind, ...values), sig)
  function owner(u) {
    ok(!u.banned, 'Removed from floor')
  }
  function open(u) {
    return !u.banned && u.key && now() - u.seen < 8000
  }
  const memberIds = () => [...people.values()].filter(open)
  function connect(id, key) {
    const u = who(id)
    owner(u)
    ok(/^[0-9a-f]{66}$/.test(key))
    u.key = key
    u.version++
    u.seen = now()
    u.signals = []
    return publicRow(u)
  }
  function signal(id, { to, msg, version }) {
    const src = who(id),
      dest = who(to)
    ok(
      to !== id &&
        open(src) &&
        open(dest) &&
        version === dest.version &&
        dest.signals.length < 160,
      'Peer unavailable',
    )
    ok(
      msg &&
        ['offer', 'answer', 'ice'].includes(msg.type) &&
        JSON.stringify(msg).length < 16000,
      'Invalid signal',
    )
    dest.signals.push({ peer: id, version: src.version, msg })
  }
  // Local simulation only. Every room sees the same unpredictable test anchor.
  // A real host resolves the height through its own final-block view.
  const anchors = []
  function workStarts(time) {
    const interval = 120000
    if (!anchors.length || time - anchors[0].madeMs >= interval) {
      const block = (anchors[0]?.block || 0) + 1
      const id = Buffer.from(
        crypto.getRandomValues(new Uint8Array(32)),
      ).toString('hex')
      anchors.unshift({ block, id, madeMs: time })
      anchors.length = Math.min(anchors.length, 32)
    }
    // Publish against the previous start for a few seconds so every polling
    // client can learn the latest one before any messages require it.
    if (
      anchors[1] &&
      time - anchors[0].madeMs < 3000 &&
      time - anchors[1].madeMs < 500000
    )
      return [anchors[1], anchors[0], ...anchors.slice(2)]
    return anchors.slice()
  }
  function poll(id) {
    const u = who(id)
    u.seen = now()
    for (const [k, end] of used) if (end <= now()) used.delete(k)
    for (const [k, end] of spent) if (end <= now()) spent.delete(k)
    return {
      chain,
      workStarts: workStarts(now()),
      me: publicRow(u),
      roster: u.banned ? [] : memberIds().map(publicRow),
      signals: u.signals.splice(0),
      enabled: u.enabled,
      funds: u.funds,
      wallet: u.wallet,
      points: u.points,
      revision: u.revision,
      history: u.history,
      consumed: [...used.keys()],
      tape: publicTape.slice(0, 80),
      btc: !!btc,
      credit: Object.fromEntries(
        [...networks].map(([k, node]) => [k, node.available?.(u.id)]),
      ),
      height: heights.btc || 0,
      heights,
      networks: [...networks.keys()],
      swaps: [...swaps.values()]
        .filter((s) => s.seller === id || s.buyer === id)
        .map((s) => {
          const { from, unsigned, checkRefund, ...rest } = s
          return rest
        })
        .reverse(),
    }
  }
  async function deposit(u, { token, amount, sig }) {
    ok(Number.isInteger(token) && Object.hasOwn(u.wallet, token))
    await signed(u, 'deposit', [token, amount, u.revision], sig)
    const n = atoms(token, amount)
    shift(u.wallet, token, -n)
    shift(u.funds, token, n)
    u.enabled = true
    u.revision++
    remember(u, { kind: 'deposit', time: now(), token, n })
  }
  async function grant(u, { token, proof, sig }) {
    ok(
      Number.isInteger(token) &&
        Object.hasOwn(u.wallet, token) &&
        !u.points[token],
      'Private grant already issued',
    )
    await signed(u, 'private-grant', [token, proof], sig)
    const point = await ct.verifyGrant(chain, u.id, token, proof)
    u.points[token] = point
    u.enabled = true
    u.revision++
  }
  async function trade(
    taker,
    { order: o, signature, approval, recovery, offer },
    preparing,
  ) {
    const t = publicOrder(o, now()),
      maker = who(o.maker),
      key = idOf(o)
    spendable(taker)
    spendable(maker)
    ok(taker !== maker && !used.has(key), 'Order already used or self trade')
    await signed(maker, 'offer', [o], signature)
    const a = { ...maker.funds },
      b = { ...taker.funds }
    if (nativeAsset(t.give)) {
      const coin = nativeAsset(t.give).coin,
        btc = networks.get(coin)
      ok(btc, 'Native regtest is offline')
      ok(
        ![...swaps.values()].some((s) => s.seller === maker.id && !s.outcome),
        'Seller already has a pending native trade',
      )
      shift(b, PSI, -t.in)
      if (preparing) {
        await signed(taker, 'prepare', [o, taker.id], approval)
        publicOrder(o, now())
        for (const [k, d] of drafts)
          if (d.order.until <= now()) drafts.delete(k)
        const draftId = key + ':' + taker.id
        const old = drafts.get(draftId)
        if (
          old &&
          equality(old.order, o) &&
          (!offer || old.recovery.payment === offer.payment)
        )
          return old.recovery
        ok(
          !old && drafts.size < 32,
          'Another native preparation is in progress',
        )
        const plan = await btc.prepare({
          seller: maker.id,
          buyer: taker.id,
          amount: t.out,
          offer,
        })
        heights[coin] = await btc.height()
        publicOrder(o, now())
        const { from, unsigned, checkRefund, ...visible } = plan
        const receipt = { ...visible, id: key, locked: t.in }
        drafts.set(draftId, { order: o, plan, recovery: receipt })
        return receipt
      }
      const draft = drafts.get(key + ':' + taker.id)
      ok(
        draft && equality(draft.order, o) && equality(draft.recovery, recovery),
        'Recovery or terms changed. No PSI locked.',
      )
      await signed(taker, 'lock', [o, taker.id, recovery], approval)
      await btc.ready(draft.plan)
      heights[coin] = await btc.height()
      publicOrder(o, now())
      btc.hold?.(draft.plan)
      swaps.set(key, {
        ...draft.plan,
        coin,
        id: key,
        locked: t.in,
        created: now(),
        order: o,
        signature,
      })
      for (const [k, d] of drafts) if (d.recovery.id === key) drafts.delete(k)
    } else {
      ok(!preparing)
      await signed(taker, 'take', [o, taker.id], approval)
      publicOrder(o, now())
      shift(a, t.give, -t.out)
      shift(b, t.take, -t.in)
      shift(a, t.take, t.in)
      shift(b, t.give, t.out)
      publicTape.unshift({
        kind: 'print',
        time: now(),
        order: o,
        taker: taker.id,
      })
      if (publicTape.length > 500) publicTape.pop()
    }
    used.set(key, now() + 180000)
    maker.funds = a
    taker.funds = b
    for (const u of [taker, maker]) {
      u.revision++
      remember(u, {
        kind: nativeAsset(t.give) ? 'locked' : 'trade',
        time: now(),
        order: o,
        taker: taker.id,
      })
    }
    return key
  }
  async function projections(id, { auth, sig }) {
    fields(auth, 'from to market id until')
    const peer = who(auth.from),
      m = market(auth.market)
    ok(
      id === auth.to &&
        id !== auth.from &&
        m &&
        !m.coin &&
        uuid(auth.id) &&
        Number.isSafeInteger(auth.until) &&
        auth.until > now() &&
        auth.until <= now() + 65000,
      'Access to this projection has expired',
    )
    await signed(peer, 'projection', [auth], sig)
    const points = {
      [m.base]: peer.points[m.base],
      [m.quote]: peer.points[m.quote],
    }
    ok(points[m.base] && points[m.quote], 'Peer needs a private balance')
    return { id: peer.id, revision: peer.revision, points }
  }
  async function settle(u, { deal, signatures }) {
    fields(deal, 'plan makerLeg takerLeg')
    const { plan: p, makerLeg, takerLeg } = deal
    fields(
      p,
      'id maker taker sell buy market makerRevision takerRevision until',
    )
    const m = market(p.market)
    ok(
      m &&
        !m.coin &&
        uuid(p.id) &&
        uid(p.maker) &&
        uid(p.taker) &&
        p.maker !== p.taker &&
        [p.maker, p.taker].includes(u.id) &&
        p.buy !== p.sell &&
        [p.buy, p.sell].every((k) => [m.base, m.quote].includes(k)),
    )
    const a = who(p.maker),
      b = who(p.taker)
    const fresh = () =>
      ok(
        Number.isSafeInteger(p.until) &&
          p.until > now() &&
          p.until <= now() + 65000 &&
          !spent.has(p.id) &&
          a.revision === p.makerRevision &&
          b.revision === p.takerRevision,
        'Quote expired, used or wallet changed',
      )
    fresh()
    for (const v of [a, b]) {
      ok(v.points[p.sell] && v.points[p.buy], 'Missing confidential account')
      await signed(v, 'exchange', [deal], signatures[v.id])
    }
    const x = await verifyLeg(ct, chain, p, a.id, a.points[p.sell], makerLeg)
    const y = await verifyLeg(ct, chain, p, b.id, b.points[p.buy], takerLeg)
    const receiveA = ct.add(a.points[p.buy], y.payment)
    const receiveB = ct.add(b.points[p.sell], x.payment)
    fresh()
    a.points = { ...a.points, [p.sell]: x.next, [p.buy]: receiveA }
    b.points = { ...b.points, [p.buy]: y.next, [p.sell]: receiveB }
    spent.set(p.id, p.until)
    for (const v of [a, b]) {
      v.revision++
      remember(v, {
        kind: 'private',
        time: now(),
        id: p.id,
        peer: v === a ? b.id : a.id,
      })
    }
    privateResults.set(p.id, [a.id, b.id])
    if (privateResults.size > 512)
      privateResults.delete(privateResults.keys().next().value)
  }
  // The seller's browser authorizes the exact payment after observing the lock.
  // Mining, broadcasting an already signed return and proving a spend require no wallet signature.
  async function native(u, { id, action, sig, raw }) {
    const s = swaps.get(id),
      btc = networks.get(s?.coin)
    ok(
      s && btc && !s.outcome && u.id === s.seller && action === 'pay',
      'Unknown or resolved Bitcoin payment',
    )
    await signed(u, 'bitcoin', [id, action, s.anchor, s.payment, s.locked], sig)
    if (s.txid) return
    ok((await btc.height()) < s.locktime, 'Payment window closed')
    s.txid = await btc.broadcast(s, false, raw)
    s.sentHeight = await btc.height()
  }
  async function progress() {
    for (const [coin, node] of networks) {
      if (![...swaps.values()].some((s) => s.coin === coin && !s.outcome))
        continue
      try {
        await node.mine(1)
        heights[coin] = await node.height()
      } catch (e) {
        console.error('Regtest paused', coin, e.message)
      }
    }
    for (const s of swaps.values()) {
      if (s.outcome) continue
      const btc = networks.get(s.coin),
        height = heights[s.coin]
      try {
        if (!s.txid && height >= s.locktime) {
          s.txid = await btc.broadcast(s, true)
          s.sentHeight = await btc.height()
        }
        if (!s.txid || height - s.sentHeight < 2) continue
        const { result, proof } = await btc.evidence(s, s.txid)
        ok(['paid', 'refunded'].includes(result))
        const recipient = who(result === 'paid' ? s.seller : s.buyer)
        btc.finish?.(s, result)
        shift(recipient.funds, PSI, s.locked)
        recipient.revision++
        s.outcome = result
        s.block = proof.block
        delete s.problem
        for (const v of [who(s.seller), who(s.buyer)])
          remember(v, { kind: result, time: now(), id: s.id, locked: s.locked })
      } catch (e) {
        s.problem = 'Evidence pending. Retrying automatically.'
      }
    }
  }
  // Model one serial executor. No balance mutation crosses an await.
  let pending = Promise.resolve()
  function execute(id, op, arg) {
    const run = async () => {
      const u = who(id)
      if (op === 'wallet') return walletOperation(u, arg)
      if (op === 'deposit') return deposit(u, arg)
      if (op === 'grant') return grant(u, arg)
      if (op === 'prepare' || op === 'fill')
        return trade(u, arg, op === 'prepare')
      if (op === 'settle') return settle(u, arg)
      if (op === 'native') return native(u, arg)
      throw Error('Unknown operation')
    }
    const result = pending.then(run)
    pending = result.catch(() => {})
    return result
  }
  return {
    chain,
    register,
    connect,
    signal,
    poll,
    execute,
    tick() {
      const result = pending.then(progress)
      pending = result.catch(() => {})
      return result
    },
    projections,
    hasSettled: (id, key) => privateResults.get(key)?.includes(id) ?? false,
  }
}
