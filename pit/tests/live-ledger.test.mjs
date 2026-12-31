import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { bookkeeper } from '../node/ledger.mjs'
import { route, terms } from '../src/protocol.js'
import { confidential, walletKeys, receiveLeg, makeLeg } from '../src/ct.js'

async function setup(btc = null) {
  let time = Date.now()
  const ct = await confidential(
    await readFile(new URL('../engines/ct.wasm', import.meta.url)),
  )
  const node = bookkeeper({ ct, btc, now: () => time })
  const keys = {},
    openings = {}
  for (let n = 0; n < 3; n++) {
    const key = await walletKeys()
    const id = node.register(key)
    keys[id] = key
    openings[id] = {}
  }
  const sign = (id, kind, ...v) => keys[id].sign(route(node.chain, kind, ...v))
  const deposit = async (id, token, amount) =>
    node.execute(id, 'deposit', {
      token,
      amount,
      sig: await sign(id, 'deposit', token, amount, node.poll(id).revision),
    })
  const grant = async (id, token) => {
    const { proof, opening } = await ct.grant(node.chain, id, token)
    await node.execute(id, 'grant', {
      token,
      proof,
      sig: await sign(id, 'private-grant', token, proof),
    })
    openings[id][token] = opening
  }
  const order = {
    id: crypto.randomUUID(),
    maker: '1',
    market: '18-42',
    flip: false,
    side: 'sell',
    size: '0.01',
    price: '97000',
    rev: 1,
    at: time,
    until: time + 15000,
  }
  return {
    node,
    ct,
    sign,
    keys,
    deposit,
    grant,
    order,
    openings,
    advance: (n) => (time += n),
  }
}
test('a public advertisement is executable once across replacements, still needs taker authority', async () => {
  const { node, sign, deposit, order, advance } = await setup()
  await deposit('1', 42, '0.12')
  await deposit('2', 18, '2000')
  await deposit('3', 18, '2000')
  async function offer(o, who) {
    return {
      order: o,
      signature: await sign('1', 'offer', o),
      approval: await sign(who, 'take', o, who),
    }
  }
  const a = await offer(order, '2'),
    b = await offer({ ...order, price: '96500', rev: 2 }, '3')
  await assert.rejects(node.execute('3', 'fill', a))
  const edited = structuredClone(a)
  edited.order.price = '1'
  await assert.rejects(node.execute('2', 'fill', edited))
  const results = await Promise.allSettled([
    node.execute('2', 'fill', a),
    node.execute('3', 'fill', b),
  ])
  assert.deepEqual(
    results.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal(node.poll('1').funds[18], 97000)
  assert.equal(node.poll('2').funds[42], 1000000)
  assert.equal(node.poll('3').funds[18], 200000)
  advance(15000)
  await assert.rejects(node.execute('2', 'fill', a))
})
test('confidential legs are checked independently, then applied once together without size or openings in settlement', async () => {
  const { node, ct, sign, keys, grant, order, openings } = await setup()
  for (const id of ['1', '2']) for (const k of [18, 42]) await grant(id, k)
  const permit = {
    id: order.id,
    market: order.market,
    from: '1',
    to: '2',
    until: order.until,
  }
  const auth = { auth: permit, sig: await sign('1', 'projection', permit) }
  await assert.rejects(node.projections('3', auth))
  const projected = await node.projections('2', auth)
  const plan = {
    id: order.id,
    maker: '1',
    taker: '2',
    market: order.market,
    sell: 42,
    buy: 18,
    until: order.until,
    makerRevision: 2,
    takerRevision: 2,
  }
  const t = terms(order)
  const a = await makeLeg(
    ct,
    node.chain,
    plan,
    '1',
    keys['2'],
    openings['1'][42],
    t.out,
  )
  const b = await makeLeg(
    ct,
    node.chain,
    plan,
    '2',
    keys['1'],
    openings['2'][18],
    t.in,
  )
  const deal = { plan, makerLeg: a.leg, takerLeg: b.leg }
  const signed = async (d) => ({
    deal: d,
    signatures: {
      1: await sign('1', 'exchange', d),
      2: await sign('2', 'exchange', d),
    },
  })
  const receive = (key, n) =>
    receiveLeg(ct, key, node.chain, plan, '1', projected.points[42], a.leg, n)
  await assert.rejects(receive(keys['3'], t.out))
  await assert.rejects(receive(keys['2'], t.out + 1))
  const income = await receive(keys['2'], t.out)
  const wrong = structuredClone(deal)
  wrong.makerLeg.proof = 'ff'.repeat(872)
  await assert.rejects(node.execute('1', 'settle', await signed(wrong)))
  assert.equal(node.poll('1').revision, 2)
  const q = await signed(deal)
  assert.doesNotMatch(
    JSON.stringify(q),
    /"(size|amount|price|mask|qty|opening)"/,
  )
  await node.execute('2', 'settle', q)
  assert.equal(
    node.poll('2').points[42],
    ct.point(ct.combine(openings['2'][42], income)),
  )
  assert.equal(node.poll('1').points[42], ct.point(a.next))
  await assert.rejects(node.execute('1', 'settle', q))
  assert.deepEqual(node.poll('3').tape, [])
  assert.equal(node.hasSettled('3', order.id), false)
})

test('PSI lock binds the signed return, refuses stale funding and needs evidence for release', async () => {
  let height = 100,
    ready = false,
    evidence = false
  const btc = {
    height: async () => height,
    mine: async (n) => {
      height += n
    },
    prepare: async (params) => ({
      ...params,
      anchor: 'test:0',
      payment: 'pay-id',
      refund: 'signed-return',
      locktime: 106,
    }),
    ready: async () => assert.ok(ready, 'Funding changed'),
    broadcast: async (_, cancel) => {
      assert.ok(cancel)
      return 'cancel-id'
    },
    evidence: async () => {
      assert.ok(evidence, 'Still waiting for proof')
      return { result: 'refunded', proof: { block: 'proof-id' } }
    },
  }
  const { node, sign, deposit, order } = await setup(btc)
  order.market = 'bitcoin-regtest-psi'
  order.price = '50000'
  await deposit('1', 1, '10')
  await deposit('2', 1, '1000')
  const original = node.poll('2').funds[1]
  const draft = {
    order,
    signature: await sign('1', 'offer', order),
    approval: await sign('2', 'prepare', order, '2'),
  }
  const recovery = await node.execute('2', 'prepare', draft)
  assert.equal(node.poll('2').funds[1], original)
  assert.deepEqual(node.poll('3').swaps, [])
  const fill = {
    ...draft,
    recovery,
    approval: await sign('2', 'lock', order, '2', recovery),
  }
  await assert.rejects(
    node.execute('2', 'fill', {
      ...fill,
      recovery: { ...recovery, refund: 'different' },
    }),
    /Recovery/,
  )
  await assert.rejects(
    node.execute('2', 'fill', { ...fill, approval: draft.approval }),
    /refused/,
  )
  await assert.rejects(node.execute('2', 'fill', fill), /Funding/)
  assert.equal(node.poll('2').funds[1], original)
  ready = true
  await node.execute('2', 'fill', fill)
  const locked = node.poll('2').funds[1]
  assert.equal(locked, original - 5000000)
  await assert.rejects(node.execute('2', 'fill', fill))
  for (let i = 0; i < 9; i++) await node.tick()
  assert.equal(node.poll('2').funds[1], locked)
  evidence = true
  await node.tick()
  await node.tick()
  assert.equal(node.poll('2').funds[1], original)
  assert.equal(node.poll('2').swaps[0].outcome, 'refunded')
})
