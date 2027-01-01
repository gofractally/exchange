// node --test tests/pit-priority.mjs
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const source = await readFile(
  new URL('../psibase-pit/ui/priority.ts', import.meta.url),
  'utf8',
)
const { marketPriority } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(stripTypeScriptTypes(source)).toString('base64')
)
const chain = Uint8Array.from({ length: 32 }, (_, i) => i)
const fixed = (fields) => Uint8Array.of(...fields)
function le(x, n = 4) {
  const a = new Uint8Array(n)
  const d = new DataView(a.buffer)
  if (n === 4) d.setUint32(0, x, true)
  else d.setBigUint64(0, BigInt(x), true)
  return a
}
// Assemble a record independently of the view's offsets.
function pair(a, b) {
  return fixed([...le(8), ...le(8), ...le(8 + a.length), ...a, ...b])
}
const u64 = (x) => le(x, 8)
function offer({
  name = 'bob',
  proof = 64,
  sell = 18,
  buy = 19,
  give = 10,
  want = 10,
  minimum = give,
  issued = 100,
  until = 115,
  taker = 0,
} = {}) {
  const price = fixed([
    ...chain,
    ...u64(257),
    ...u64(1),
    ...u64(taker),
    ...u64(3),
    ...le(150),
    ...le(issued),
    ...le(until),
    ...le(sell),
    ...le(buy),
    ...u64(give),
    ...u64(want),
    ...u64(minimum),
  ])
  const packet = pair(fixed([price.length, ...price]), new Uint8Array(proof))
  const data = pair(new TextEncoder().encode(name), packet)
  const shifted = new Uint8Array(data.length + 9).subarray(4, -5)
  shifted.set(data)
  return shifted
}
test('best bid and ask tie, then compare proportional gaps in either display orientation', () => {
  for (const [base, quote] of [
    [18, 19],
    [19, 18],
  ]) {
    const rank = marketPriority(chain, base, quote, () => 100)
    const ask = rank(offer({ want: 12 }), 'a', 120000)
    const bid = rank(
      offer({
        sell: 19,
        buy: 18,
        want: 11,
        name: 'abcdefghijklmnopqrstuvwxyz'.slice(0, 24),
        proof: 68,
      }),
      'b',
      120000,
    )
    assert.equal(ask(100000), bid(100000))
    const topAsk = rank(offer({ name: 'x' }), 'c', 120000)
    const topBid = rank(offer({ sell: 19, buy: 18 }), 'd', 120000)
    assert.equal(topAsk(100000), topBid(100000))
    assert.ok(topBid(100000) > bid(100000))
    assert.ok(bid(100000) > ask(100000))
    topBid.release()
    assert.equal(topAsk(100000), bid(100000))
  }
})
test('refresh priority at the three-second reserve, on eviction and at the Chat cutoff', () => {
  let now = 100
  const rank = marketPriority(chain, 18, 19, () => now)
  const wide = rank(offer({ want: 13 }), 'a', 120000)
  const before = wide(100000)
  const tip = rank(offer({ until: 110 }), 'b', 119000)
  assert.ok(wide(100000) < before)
  now = 107
  assert.equal(tip(107000), 0n)
  assert.equal(wide(107000), before)
  const fresh = rank(offer({ until: 125, issued: 106 }), 'c', 109000)
  assert.ok(fresh(108999) > wide(108999))
  assert.equal(fresh(109000), 0n)
  assert.equal(wide(109000), before)
})
test('distinguish adjacent u64 quantities without floating point rounding', () => {
  const rank = marketPriority(chain, 18, 19, () => 100)
  const max = (1n << 64n) - 1n
  const a = rank(offer({ give: max - 1n, want: max }), 'a', 120000)
  const b = rank(offer({ give: max, want: max }), 'b', 120000)
  assert.ok(a(100000) < b(100000))
})
test('unrelated, private, malformed or expired indications cannot move the top', () => {
  const rank = marketPriority(chain, 18, 19, () => 100)
  const good = offer()
  const first = rank(good, 'a', 120000)
  const top = first(100000)
  for (let i = 0; i < good.length; i++)
    assert.equal(rank(good.subarray(0, i), 'a', 120000), undefined)
  for (const opts of [
    { sell: 33 },
    { taker: 3 },
    { minimum: 0 },
    { minimum: 11 },
    { want: 0 },
    { proof: 65 },
    { until: 103 },
    { issued: 102 },
    { name: 'a'.repeat(25) },
  ]) {
    assert.equal(rank(offer(opts), 'b', 120000), undefined)
  }
  for (const offset of [0, 4, 8, 15, 19, 23, 27, 28]) {
    const bad = good.slice()
    bad[offset] ^= 1
    assert.equal(rank(bad, 'b', 120000), undefined)
  }
  assert.equal(first(100000), top)
})
