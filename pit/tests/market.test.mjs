import test from 'node:test'
import assert from 'node:assert/strict'
import {
  initial,
  apply,
  free,
  atoms,
  quote,
  markets,
  tokens,
  label,
  pair,
  marketKey,
  matches,
} from '../src/ledger.js'
import { Experience } from '../src/reputation.js'

const fund = {
  kind: 'fund',
  token: 18,
  amount: '5000',
  policy: 'Pinned',
  read: true,
  submit: true,
  approval: 'once',
}
const bid = {
  kind: 'place',
  id: '18-42',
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
  assert.equal(s.wallet[18], 4500000)
  assert.equal(s.balance[18], 500000)
  assert.deepEqual(s.always, [])
  assert.deepEqual(
    apply(initial(), { ...fund, approval: 'always' }).always,
    [18],
  )
})
test('reserved funds, expiry and failed order rollback', () => {
  const s = apply(apply(initial(), fund), bid, 1000)
  assert.equal(free(s, 18), 402600)
  assert.throws(
    () => apply(s, { ...bid, amount: '0.05' }, 1500),
    /Deposit more acme\.usd/,
  )
  assert.equal(
    apply(s, { kind: 'cancel', rev: s.revision }, 1500).orders.length,
    0,
  )
  assert.equal(apply(s, { kind: 'sweep' }, 15999).orders.length, 1)
  assert.equal(apply(s, { kind: 'sweep' }, 16000).orders.length, 0)
})
test('fills pay the best sample price in whole units and reverse views conserve assets', () => {
  const s = apply(apply(initial(), fund), { ...bid, price: '98000' })
  assert.equal(s.balance[42], 1000000)
  assert.equal(s.balance[18], 500000 - 97473)
  const inv = apply(s, {
    ...bid,
    side: 'sell',
    flip: true,
    amount: '10',
    price: '0.00001',
  })
  assert.equal(inv.balance[18], s.balance[18] - 1000)
  assert.ok(inv.balance[42] > s.balance[42])
  assert.equal(quote(42, 18, atoms(42, '0.00001'), '12345', false), 12)
  assert.equal(quote(42, 18, atoms(42, '0.00001'), '12345', true), 13)
})
test('market identity and search survive flipping, issuer collisions and unnamed tokens', () => {
  assert.equal(new Set(markets.map((m) => m.id)).size, markets.length)
  assert.equal(new Set(markets.map((m) => m.wireId)).size, markets.length)
  for (const m of markets) {
    assert.equal(marketKey(...pair(m, true)), m.id)
    assert.equal(marketKey(...pair(m, false)), m.id)
    assert.equal(matches(m, pair(m, true).map(label).join(' / ')), true)
  }
  const find = (term) =>
    markets.filter((m) => matches(m, term)).map((m) => m.id)
  assert.deepEqual(find('harbor.btc / gateway.eth'), ['42-53'])
  assert.deepEqual(find('BRIDGE.BTC'), ['1-112'])
  assert.deepEqual(find('#7'), ['1-7'])
  assert.deepEqual(find('alice.#7'), ['1-7'])
  assert.deepEqual(find('7'), ['1-7'])
  assert.deepEqual(find('usd-savings #86'), ['26-86'])
  assert.equal(label(999), 'Token #999')
  assert.equal(atoms(7, '10'), 10)
  assert.throws(() => atoms(7, '1.2'))
  assert.throws(() => atoms(999, '1'))
  assert.equal(Object.keys(initial().wallet).length, tokens.length)
})
test('approval for one issuer does not follow a shared token name', () => {
  const s = apply(initial(), { ...fund, approval: 'always' })
  const t = apply(s, { ...fund, token: 36, policy: null, amount: '1.234567' })
  assert.deepEqual(t.always, [18])
  assert.equal(t.balance[36], 1234567)
  assert.equal(t.balance[18], 500000)
  assert.match(t.history[0].label, /ridge.usd · #36/)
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
