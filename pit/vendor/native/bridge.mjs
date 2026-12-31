// Bridge and wallet RPC adapter for an isolated regtest only. Full nodes select
// headers. The caller supplies the Bitcoin app's btcbridge-core inclusion check.
import { decode, networks, verifyReturn, spendable } from './wallet.mjs'
const amount = (n) => Number((n / 1e8).toFixed(8))
function need(ok, message = 'Invalid native transfer') {
  if (!ok) throw Error(message)
}
const point = (u) => u.txid + ':' + u.vout
const scriptPattern = /^76a914[0-9a-f]{40}88ac$/
export async function nativeBridge(r, verify) {
  const { coin, call, height } = r,
    { fee, dust, faucet } = networks[coin]
  const miner = await call('getnewaddress')
  const mine = (n) => call('generatetoaddress', n, miner)
  const start = await height()
  const reserved = new Set(),
    users = new Map(),
    receipts = new Set(),
    events = [],
    unspent = new Map()
  let tip = start,
    tipHash = await call('getblockhash', start),
    frozen = false
  const member = (id) => {
    const u = users.get(id)
    need(u, 'Open the ' + coin.toUpperCase() + ' wallet first')
    return u
  }
  const asAddress = async (script) => {
    need(scriptPattern.test(script))
    const info = await call('decodescript', script)
    const address = info.addresses?.[0] || info.address
    need(address, 'Cannot derive address')
    return address
  }
  const destination = async (address) => {
    need(typeof address === 'string' && address.length < 100)
    const obj = await call('validateaddress', address)
    need(
      obj.isvalid && scriptPattern.test(obj.scriptPubKey),
      'Use a P2PKH address on this regtest',
    )
    return obj.scriptPubKey
  }
  async function connect(id, scripts) {
    need(
      Array.isArray(scripts) &&
        scripts.length === 6 &&
        scripts.every((x) => typeof x === 'string' && scriptPattern.test(x)) &&
        new Set(scripts).size === scripts.length,
    )
    const previous = users.get(id)
    if (previous && previous.scripts[0] === scripts[0]) {
      need(JSON.stringify(previous.scripts) === JSON.stringify(scripts))
      return
    }
    need(!previous?.held, 'A native trade is active')
    const addresses = await Promise.all(scripts.map(asAddress))
    const bridgeAddress =
      coin === 'ltc'
        ? await call('getnewaddress', '', 'legacy')
        : await call('getnewaddress')
    const bridgeScript = await destination(bridgeAddress)
    users.set(id, {
      scripts,
      addresses,
      bridgeAddress,
      bridgeScript,
      credit: previous?.credit || 0,
      held: 0,
      funded: previous?.funded || false,
      revision: (previous?.revision || 0) + 1,
      log: previous?.log || [],
    })
  }
  async function sync() {
    need(!frozen, 'Bridge paused after a chain change')
    if (
      (await height()) < tip ||
      (await call('getblockhash', tip)) !== tipHash
    ) {
      frozen = true
      throw Error('Selected chain changed. Bridge paused for reconciliation.')
    }
    const end = await height()
    for (let n = tip + 1; n <= end; n++) {
      const hash = await call('getblockhash', n)
      const b = await call('getblock', hash, 1)
      need(b.previousblockhash === tipHash)
      const txs = []
      for (const id of b.tx.slice(1)) {
        const tx = decode(await call('getrawtransaction', id, false))
        need(tx.id === id)
        txs.push(tx)
      }
      for (const tx of txs) {
        const before = tx.inputs
          .map((u) => unspent.get(point(u)))
          .filter(Boolean)
        for (const u of tx.inputs) unspent.delete(point(u))
        const after = tx.outputs.map((o, vout) => ({
          ...o,
          txid: tx.id,
          vout,
          height: n,
        }))
        for (const out of after) unspent.set(point(out), out)
        events.push({
          id: tx.id,
          height: n,
          block: hash,
          before,
          after,
          time: b.time,
        })
      }
      tip = n
      tipHash = hash
    }
  }
  async function snapshot(id) {
    await sync()
    const u = member(id)
    const own = (o) => u.scripts.includes(o.script)
    const sum = (items) => items.filter(own).reduce((n, x) => n + x.value, 0)
    const utxos = [...unspent.values()]
      .filter(own)
      .map((o) => ({
        ...o,
        held: reserved.has(point(o)),
        index: u.scripts.indexOf(o.script),
        confirmations: tip - o.height + 1,
      }))
    const history = events
      .filter((e) => e.after.some(own) || e.before.some(own))
      .map((e) => ({
        id: e.id,
        block: e.block,
        confirmations: tip - e.height + 1,
        time: e.time,
        net: sum(e.after) - sum(e.before),
      }))
      .reverse()
    const {
      addresses,
      bridgeAddress,
      bridgeScript,
      credit,
      held,
      funded,
      revision,
      log,
    } = u
    return {
      coin,
      addresses,
      bridgeAddress,
      bridgeScript,
      credit,
      held,
      funded,
      revision,
      log,
      utxos,
      history,
      balance: sum(utxos.filter((u) => !u.held)),
      headers: await r.recent(),
    }
  }
  async function prove(txid, anchor, payment) {
    const proof = await r.prove(txid)
    const result = await verify({ ...proof, op: 'prove', anchor, payment })
    await r.current(proof)
    return { result, proof }
  }
  async function releaseToAddress(address, value) {
    const txid = await call('sendtoaddress', address, amount(value))
    await mine(2)
    const tx = decode(await call('getrawtransaction', txid, false))
    const target = await destination(address)
    need(tx.outputs.some((o) => o.value === value && o.script === target))
    const proof = await prove(txid, point(tx.inputs[0]), txid)
    need(proof.result === 'paid')
    return txid
  }
  async function action(id, a) {
    const u = member(id)
    await sync()
    need(
      Number.isSafeInteger(a.revision) && a.revision === u.revision,
      'Wallet changed. Refresh before submitting.',
    )
    if (a.kind === 'faucet') {
      need(!u.funded, 'Test grant already claimed')
      u.funded = true
      await releaseToAddress(u.addresses[0], faucet * 1e8)
    } else if (a.kind === 'withdraw') {
      need(
        Number.isSafeInteger(a.value) &&
          a.value >= dust + fee &&
          a.value <= u.credit,
        'Insufficient available bridge credit',
      )
      u.credit -= a.value
      u.revision++
      const txid = await releaseToAddress(u.addresses[0], a.value - fee)
      u.log.unshift({ kind: a.kind, id: txid, net: -a.value })
    } else if (a.kind === 'send' || a.kind === 'deposit') {
      need(typeof a.raw === 'string' && a.raw.length <= 24000)
      const tx = decode(a.raw)
      const outs = tx.outputs
      need(
        tx.inputs.length &&
          outs.length > 0 &&
          outs.length <= 2 &&
          tx.lock === 0,
      )
      let total = 0
      for (const v of tx.inputs) {
        const src = unspent.get(point(v))
        need(
          src && !reserved.has(point(v)) && u.scripts.includes(src.script),
          'Wrong source',
        )
        total += src.value
      }
      const diff = total - outs.reduce((n, o) => n + o.value, 0)
      need(
        diff >= fee &&
          diff < fee + dust &&
          (!outs[1] || u.scripts.includes(outs[1].script)),
      )
      const target =
        a.kind === 'deposit' ? u.bridgeScript : await destination(a.address)
      need(
        outs[0].script === target &&
          outs[0].value === a.value &&
          a.value >= dust &&
          !receipts.has(tx.id),
      )
      need((await call('sendrawtransaction', a.raw)) === tx.id)
      await mine(2)
      const proof = await prove(tx.id, point(tx.inputs[0]), tx.id)
      need(proof.result === 'paid')
      if (a.kind === 'deposit') {
        receipts.add(tx.id)
        u.credit += a.value
        u.log.unshift({ kind: a.kind, id: tx.id, net: a.value })
      }
    } else throw Error('Unknown wallet operation')
    u.revision++
    return snapshot(id)
  }

  async function prepare({ seller, buyer, amount: value, offer }) {
    const a = member(seller),
      b = member(buyer)
    need(
      offer &&
        offer.coin === coin &&
        value >= dust &&
        offer.buyer === b.scripts[0] &&
        a.scripts.includes(offer.script) &&
        typeof offer.payment === 'string' &&
        /^[a-f0-9]{64}$/.test(offer.payment) &&
        offer.value >= value + fee &&
        Number.isSafeInteger(offer.value),
      'Invalid native offer',
    )
    const { anchor, payment, locktime, script, refund } = offer
    verifyReturn(offer, coin)
    need(locktime <= (await height()) + 6)
    if (coin !== 'doge') {
      const early = (await call('testmempoolaccept', [refund]))[0]
      need(
        !early.allowed && /non-?final/i.test(early['reject-reason']),
        'Expected non-final return',
      )
    }
    const plan = {
      coin,
      seller,
      buyer,
      amount: value,
      fee,
      anchor,
      payment,
      destination: b.addresses[0],
      locktime,
      refund,
      from: script,
      value: offer.value,
    }
    await ready(plan)
    return plan
  }
  async function ready(s) {
    await sync()
    const [id, n] = s.anchor.split(':'),
      out = await call('gettxout', id, Number(n))
    const a = member(s.seller),
      b = member(s.buyer)
    need(
      s.coin === coin &&
        s.destination === b.addresses[0] &&
        a.scripts.includes(s.from) &&
        !reserved.has(s.anchor) &&
        out?.scriptPubKey.hex === s.from &&
        Math.round(out.value * 1e8) === s.value &&
        (await height()) + 4 <= s.locktime,
      'Funding or wallet changed',
    )
  }
  function hold(s) {
    need(!reserved.has(s.anchor))
    reserved.add(s.anchor)
    const u = member(s.seller)
    u.held += s.amount
    u.revision++
  }
  function pays(s, tx) {
    return (
      tx.inputs.length === 1 &&
      point(tx.inputs[0]) === s.anchor &&
      tx.id === s.payment &&
      tx.outputs[0].script === member(s.buyer).scripts[0] &&
      tx.outputs[0].value === s.amount &&
      (s.amount + s.fee === s.value
        ? tx.outputs.length === 1
        : tx.outputs.length === 2 &&
          tx.outputs[1].script === s.from &&
          tx.outputs[1].value === s.value - s.amount - s.fee)
    )
  }
  async function broadcast(s, cancel, raw) {
    need(
      s.coin === coin &&
        (cancel
          ? (await height()) >= s.locktime
          : (await height()) < s.locktime),
      'Outside spend window',
    )
    if (cancel) raw = s.refund
    else need(pays(s, decode(raw)), 'Wrong payment transaction')
    const id = await call('sendrawtransaction', raw)
    need(id === decode(raw).id)
    return id
  }
  async function evidence(s, id) {
    need(s.coin === coin)
    const evidence = await prove(id, s.anchor, s.payment)
    const tx = decode(evidence.proof.raw)
    need(
      tx.id === id &&
        (evidence.result === 'paid'
          ? pays(s, tx)
          : tx.id === decode(s.refund).id),
    )
    await sync()
    return evidence
  }
  function finish(s, result) {
    const u = member(s.seller)
    need(u.held >= s.amount && reserved.has(s.anchor) && !receipts.has(s.txid))
    receipts.add(s.txid)
    reserved.delete(s.anchor)
    u.held -= s.amount
    u.revision++
  }
  function available(id) {
    const u = users.get(id)
    if (!u) return null
    const outs = [...unspent.values()].filter(
      (o) => u.scripts.includes(o.script) && !reserved.has(point(o)),
    )
    return spendable(
      coin,
      outs.map((o) => ({ ...o, confirmations: tip - o.height + 1 })),
    )
  }
  return {
    available,
    connect,
    snapshot,
    destination,
    action,
    prepare,
    ready,
    hold,
    finish,
    broadcast,
    evidence,
    mine,
    height,
  }
}
