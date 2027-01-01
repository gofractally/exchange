import { marketPriority } from '../ui/priority'
import { packets } from '../ui/batch'
import { run, suite } from './spec'

const { it: test, expect } = suite('Pit order book')
const assert = {
  equal: (a, b) => expect(a).toBe(b),
  ok: (x) => expect(Boolean(x)).toBe(true),
}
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
  family = 3,
  maker = 257,
} = {}) {
  const price = fixed([
    ...chain,
    ...u64(maker),
    ...u64(1),
    ...u64(taker),
    ...u64(family),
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

test('batch views stay inside their input, even at a nonzero offset', () => {
  const a = new Uint8Array([255, 8, 0, 0, 0, 10, 0, 0, 0, 1, 2, 3, 255])
  const rows = packets(a.subarray(1, 12))
  expect(rows?.length).toBe(2)
  expect(Array.from(rows[0])).toEqual([1, 2])
  expect(Array.from(rows[1])).toEqual([3])
  expect(rows[0].buffer === a.buffer).toBe(true)
})
test('reject empty, oversized and overlapping order batches', () => {
  for (const input of [
    [],
    [0, 0, 0, 0],
    [4, 0, 0, 0],
    [8, 0, 0, 0, 8, 0, 0, 0, 1],
    [8, 0, 0, 0, 12, 0, 0, 0, 1],
    [20, 0, 0, 0, 1],
    new Uint8Array(961),
  ])
    expect(packets(new Uint8Array(input))).toBe(undefined)
})
await run()
