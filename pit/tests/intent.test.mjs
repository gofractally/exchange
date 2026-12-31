import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchOrder, fits, bestQuote, autoSize } from '../src/intent.js'

const now = 1234000
const base = {
  market: '18-42',
  flip: false,
  side: 'buy',
  size: '0.01',
  price: '97000',
}
const request = {
  ...base,
  requested: base.size,
  minimum: '0.003',
  limit: base.price,
  until: now + 10000,
  status: 'Quote received',
}
const quote = (price, max = '0.01') => ({
  market: base.market,
  side: 'sell',
  flip: false,
  min: '0.001',
  max,
  price,
  maker: '1',
  taker: '2',
  id: crypto.randomUUID(),
  until: request.until,
})
test('public order crosses one full match at best total or advertises', () => {
  const sell = (price, maker = '1', size = '0.01') => ({
    order: { ...base, side: 'sell', price, size, maker },
  })
  const good = sell('96999'),
    worse = sell('97000'),
    ignored = [sell('1', '2'), sell('97001'), sell('90000', '3', '0.009')]
  assert.equal(matchOrder(base, ignored, '2'), undefined)
  assert.equal(matchOrder(base, [...ignored, worse, good], '2'), good)
})
test('private limit, opposing side, exact expiry and minimum are hard bounds', () => {
  assert.equal(autoSize(request, quote('96000', '0.008'), now), '0.008')
  assert.equal(autoSize(request, quote('96000', '0.002'), now), null)
  assert.equal(autoSize(request, quote('97000.0001'), now), null)
  assert.equal(autoSize(request, quote('97000', '0.02'), now), '0.01')
  assert.throws(() => fits(request, quote('96000', '0.02'), '0.015', now))
  assert.throws(() =>
    fits(request, { ...quote('96000'), side: 'buy' }, base.size, now),
  )
  assert.throws(() => fits(request, quote('96000'), base.size, request.until))
  assert.throws(() =>
    fits(request, { ...quote('96000'), until: now + 60000 }, base.size, now),
  )
})
test('market budget scales with chosen size, using exact atoms for both directions', () => {
  const r = { ...request, limit: '', budget: '970' }
  assert.equal(autoSize(r, quote('97000', '0.005'), now), '0.005')
  assert.equal(autoSize(r, quote('97000.01', '0.005'), now), null)
  const seller = { ...r, side: 'sell' }
  assert.equal(
    autoSize(seller, { ...quote('97000', '0.005'), side: 'buy' }, now),
    '0.005',
  )
  assert.equal(
    autoSize(seller, { ...quote('96999.99', '0.005'), side: 'buy' }, now),
    null,
  )
  assert.equal(autoSize({ ...r, budget: '' }, quote('92000'), now), null)
})
test('rank eligible net rates, break ties with size and sign only one candidate', () => {
  const row = (price, size) => ({ ...request, q: quote(price, size) })
  const best = row('96990', '0.007')
  assert.equal(
    bestQuote(
      [
        row('96999', '0.01'),
        row('96990', '0.006'),
        row('95000', '0.001'),
        best,
      ],
      now,
    ).r,
    best,
  )
  assert.equal(bestQuote([best], request.until), undefined)
})
