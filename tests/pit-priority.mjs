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
  family = 3,
} = {}) {
  const price = fixed([
    ...chain,
    ...u64(257),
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

const batchSource = await readFile(
  new URL('../psibase-pit/ui/batch.ts', import.meta.url),
  'utf8',
)
const { packets, batchPriority, workStarts, orderPolicy } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(stripTypeScriptTypes(batchSource)).toString('base64')
)
function batch(...parts) {
  let offset = parts.length * 4
  const offsets = parts.map((p) => {
    const n = le(offset)
    offset += p.length
    return n
  })
  return fixed([...offsets, ...parts].flatMap((a) => [...a]))
}
test('one to four public offers share the envelope, with no copy or inner repacking', () => {
  const rows = [1, 2, 3, 4].map((family) =>
    offer({ family, want: 10 + family }),
  )
  for (let n = 1; n <= 4; n++) {
    const buf = batch(...rows.slice(0, n))
    const data = new Uint8Array(buf.length + 20).subarray(9, -11)
    data.set(buf)
    const list = packets(data)
    assert.deepEqual(list, rows.slice(0, n))
    assert.ok(list.every((p) => p.buffer === data.buffer))
  }
  for (const bad of [
    batch(),
    le(5),
    le(0),
    le(4),
    batch(new Uint8Array()),
    batch(rows[0], new Uint8Array()),
    batch(...Array(5).fill(le(5))),
    new Uint8Array(961),
  ]) {
    assert.equal(packets(bad), undefined)
  }
  const bad = batch(...rows)
  bad.set(le(bad.length + 1), 4)
  assert.equal(packets(bad), undefined)
})
test('ranking considers the closest level first, releases mixed and duplicate groups, then expires all levels', () => {
  let t = 100
  const rank = batchPriority(marketPriority(chain, 18, 19, () => t))
  const best = rank(
    batch(offer({ want: 11 }), offer({ family: 2, want: 19 })),
    'a',
    120000,
  )
  const behind = rank(batch(offer({ want: 12 })), 'b', 120000)
  assert.ok(best(100000) > behind(100000))
  const score = best(100000)
  for (const bad of [
    offer({ family: 1, name: 'amy' }),
    offer(),
    offer({ family: 1, buy: 18, sell: 19 }),
    offer({ family: 2, until: 114 }),
    offer({ family: 5, taker: 1 }),
    le(4),
  ]) {
    assert.equal(rank(batch(offer({ want: 1 }), bad), 'c', 120000), undefined)
    assert.equal(best(100000), score)
  }
  const close = rank(
    batch(offer({ want: 11 }), offer({ family: 2, want: 13 })),
    'd',
    120000,
  )
  assert.ok(close(100000) > best(100000))
  best.release()
  close.release()
  assert.ok(behind(100000) > score)
  t = 112
  assert.equal(behind(100000), 0n)
  behind.release()
})
test('work starts check the local finalized header, coalesce reads, and cap unknown references', async () => {
  let now = 1000000
  const header = (n = 320, at = 995) => {
    const id = chain.slice()
    new DataView(id.buffer).setUint32(0, n)
    return fixed([72, ...chain, ...le(n), ...id, ...le(at)])
  }
  let count = 0
  const start = workStarts(
    chain,
    async (n) => {
      count++
      return header(n || 320)
    },
    () => now,
  )
  const policy = orderPolicy(start)
  assert.deepEqual(policy.adaptive, { max: 4, target: 25 })
  assert.equal(policy.work, 1)
  assert.equal(policy.every, 1000)
  assert.equal(policy.minRemainingMs, 3000)
  assert.equal(policy.maxBytes, 960)
  const [a, b] = await Promise.all([start(), start()])
  assert.equal(a, b)
  assert.equal(a.block, 320)
  assert.equal(await start(320), a)
  assert.equal(await start(321), undefined)
  assert.equal(count, 1)
  for (let i = 1; i <= 8; i++) await start(320 + i * 32)
  assert.equal(count, 5)
  now += 21000
  await start()
  assert.equal(count, 6)
  const foreign = header()
  foreign[16] ^= 1
  const badID = header()
  badID[39] ^= 1
  for (const bad of [
    header(288),
    header(320, 1),
    header(320, 1300),
    foreign,
    badID,
    header().slice(1),
  ]) {
    const resolve = workStarts(
      chain,
      async () => bad,
      () => now,
    )
    assert.equal(await resolve(320), undefined)
  }
})
