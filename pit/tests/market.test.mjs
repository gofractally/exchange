import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, apply, free, atoms, quote } from '../src/ledger.js'
import { Experience } from '../src/reputation.js'

const fund = {
  kind: 'fund',
  token: 'USD',
  amount: '5000',
  policy: 'Pinned',
  read: true,
  submit: true,
  approval: 'once',
}
const bid = {
  kind: 'place',
  id: 2,
  price: '97400',
  amount: '0.01',
  side: 'buy',
  flip: false,
}
test('setup, permissions and funding are atomic', () => {
  for (const changes of [
    { read: false },
    { submit: false },
    { approval: 'decline' },
    { amount: '60000' },
    { amount: '1.001' },
    { amount: '-1' },
  ]) {
    const s = initial()
    assert.throws(() => apply(s, { ...fund, ...changes }))
    assert.deepEqual(s, initial())
  }
  const s = apply(initial(), fund)
  assert.equal(s.wallet.USD, 4500000)
  assert.equal(s.balance.USD, 500000)
  assert.deepEqual(s.always, [])
  assert.deepEqual(apply(initial(), { ...fund, approval: 'always' }).always, [
    'USD',
  ])
})
test('reserved funds, expiry and failed order rollback', () => {
  const s = apply(apply(initial(), fund), bid, 1000)
  assert.equal(free(s, 'USD'), 402600)
  assert.throws(() => apply(s, { ...bid, amount: '0.05' }, 1500))
  assert.equal(
    apply(s, { kind: 'cancel', rev: s.revision }, 1500).orders.length,
    0,
  )
  assert.equal(apply(s, { kind: 'sweep' }, 15999).orders.length, 1)
  assert.equal(apply(s, { kind: 'sweep' }, 16000).orders.length, 0)
})
test('fills pay the best sample price in whole units and reverse views conserve assets', () => {
  const s = apply(apply(initial(), fund), { ...bid, price: '98000' })
  assert.equal(s.balance.BTC, 1000000)
  assert.equal(s.balance.USD, 500000 - 97473)
  const inv = apply(s, {
    ...bid,
    side: 'sell',
    flip: true,
    amount: '10',
    price: '0.00001',
  })
  assert.equal(inv.balance.USD, s.balance.USD - 1000)
  assert.ok(inv.balance.BTC > s.balance.BTC)
  assert.equal(quote('BTC', 'USD', atoms('BTC', '0.00001'), '12345', false), 12)
  assert.equal(quote('BTC', 'USD', atoms('BTC', '0.00001'), '12345', true), 13)
})
const obs = {
  chain: 'a',
  maker: 'bob+2',
  authSequence: '6',
  base: 1,
  quote: 2,
  family: 'A',
  at: 10,
  localAttempt: true,
  verifiedQuote: true,
  privateToWallet: true,
  onTime: true,
  ownLegValid: true,
  noCompetingFill: true,
  establishedCause: true,
  afterDeadline: true,
  result: 'maker-unfunded',
}
test('new identity, races, missing information, failed alternatives and unused advertisements stay neutral', () => {
  const log = new Experience()
  for (const changes of [
    { onTime: false },
    { localAttempt: false },
    { ownLegValid: false },
    { noCompetingFill: false },
    { privateToWallet: false },
    { establishedCause: false },
    { afterDeadline: false },
    { result: 'timeout' },
    { result: 'settled', final: false },
    { selfTrade: true },
  ]) {
    assert.equal(log.observe({ ...obs, ...changes }, 15), false)
  }
  assert.equal(log.stats(obs, 20).rate, null)
})
test('one local result per family, finality supersedes refusal, scoped history expires', () => {
  const log = new Experience()
  assert.ok(log.observe(obs, 20))
  assert.ok(!log.observe({ ...obs, revision: 4 }, 20))
  const success = {
    ...obs,
    final: true,
    exactSettlement: true,
    result: 'settled',
  }
  assert.ok(log.observe(success, 25))
  assert.ok(!log.observe(obs, 25))
  assert.ok(log.observe({ ...obs, family: 'B' }, 25))
  assert.deepEqual(log.stats(obs, 25), {
    settled: 1,
    unfunded: 1,
    known: 2,
    rate: 0.5,
  })
  for (const changes of [
    { chain: 'b' },
    { authSequence: '7' },
    { maker: 'bob+3' },
    { quote: 3 },
  ])
    assert.equal(log.stats({ ...obs, ...changes }, 30).known, 0)
  assert.equal(log.stats(obs, 10 + 30 * 86400000).known, 0)
})
