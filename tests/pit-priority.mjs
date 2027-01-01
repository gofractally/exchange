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
const { packets, batchPriority, orderPolicy } = await import(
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

test('order policy selects app admission without Chat work', () => {
  const p = orderPolicy()
  assert.equal(p.work, undefined)
  assert.equal(p.every, 1000)
  assert.equal(p.minRemainingMs, 3000)
  assert.equal(p.maxBytes, 960)
})

const asUrl = (ts) =>
  'data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(ts)).toString('base64')
const admissionSource = await readFile(
  new URL('../psibase-pit/ui/admission.ts', import.meta.url),
  'utf8',
)
const { orderAdmission, interval } = await import(
  asUrl(
    admissionSource
      .replace("'./priority'", "'" + asUrl(source) + "'")
      .replace("'./batch'", "'" + asUrl(batchSource) + "'"),
  )
)
const ok = { available: () => true }
const profile = (key, { mode = 4, maker = 257, auth = 1, active = 0 } = {}) =>
  fixed([109, ...u64(maker), ...u64(auth), active, mode, ...key])
const pairKey = await crypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' },
  false,
  ['sign', 'verify'],
)
const pub = new Uint8Array(
  await crypto.subtle.exportKey('spki', pairKey.publicKey),
)
async function signed(fields) {
  const data = offer(fields)
  const payload = new Uint8Array([
    ...new TextEncoder().encode('psibase/pit/offer/v1\0'),
    ...data.slice(-173, -64),
  ])
  for (;;) {
    const proof = new Uint8Array(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        pairKey.privateKey,
        payload,
      ),
    )
    if (proof[32] < 127) {
      data.set(proof, data.length - 64)
      return data
    }
  }
}
test('every level must carry an authentic current maker signature, with the same parent quota across children', async () => {
  let reads = 0
  const verify = orderAdmission(
    chain,
    18,
    19,
    () => 100,
    assert.fail,
    async (name) => {
      reads++
      assert.match(name, /^bob[+][12]$/)
      return profile(pub, { maker: name === 'bob+1' ? 257 : 258, active: 1 })
    },
  )
  const levels = await Promise.all(
    [1, 2, 3, 4].map((family) => signed({ family, want: family + 10 })),
  )
  const body = batch(...levels)
  const result = {
    identity: '256',
    every: 3000,
    issuedAt: 100000,
    expires: 115000,
  }
  assert.deepEqual(await verify(body, ok), result)
  for (const i of [0, 1, 2, 3]) {
    const bad = body.slice()
    const record = packets(bad)[i]
    record[record.length - 9] ^= 1
    assert.equal(await verify(bad, ok), undefined)
  }
  assert.equal(await verify(batch(levels[1], levels[1]), ok), undefined)
  const tampered = body.slice()
  packets(tampered)[1][packets(tampered)[1].length - 80] ^= 1
  assert.equal(await verify(tampered, ok), undefined)
  assert.equal(reads, 1)
  assert.deepEqual(
    await verify(batch(await signed({ maker: 258 })), ok),
    result,
  )
  assert.equal(reads, 2)
})
test('reject before key lookup when ineligible, then refresh cached status and honor revocation', async () => {
  let now = 100000,
    reads = 0,
    auth = 1
  const check = orderAdmission(
    chain,
    18,
    19,
    () => Math.floor(now / 1000),
    assert.fail,
    async () => {
      reads++
      return profile(pub, { auth })
    },
    () => now,
  )
  const data = batch(await signed())
  assert.equal(await check(data, { available: () => false }), undefined)
  for (const item of [
    offer({ issued: 102 }),
    offer({ until: 103 }),
    offer({ sell: 200 }),
    offer({ taker: 7 }),
    offer({ maker: 256 }),
    offer({ name: 'bad/name' }),
  ])
    assert.equal(await check(batch(item), ok), undefined)
  assert.equal(reads, 0)
  assert.equal((await check(data, ok)).every, 10000)
  auth = 2
  now += 10001
  assert.equal(await check(data, ok), undefined)
  assert.equal(reads, 2)
  assert.deepEqual(
    [0, 1, 2, 3, 32].map(interval),
    [10000, 3000, 3000, 1000, 1000],
  )
})
test('Vault-only seats validate each exact inner packet and reject a device proof', async () => {
  const rows = [offer({ proof: 68 }), offer({ proof: 68, family: 4 })]
  const seen = []
  const check = orderAdmission(
    chain,
    18,
    19,
    () => 100,
    async (name, bytes) => {
      assert.equal(name, 'bob')
      seen.push(bytes)
    },
    async () => profile(new Uint8Array(91), { mode: 3, active: 8 }),
  )
  assert.equal((await check(batch(...rows), ok)).every, 1000)
  assert.deepEqual(
    seen,
    rows.map((r) => r.slice(15)),
  )
  assert.equal(await check(batch(await signed()), ok), undefined)
  const denied = orderAdmission(
    chain,
    18,
    19,
    () => 100,
    async () => {
      throw Error('Vault refused')
    },
    async () => profile(new Uint8Array(91), { mode: 3 }),
  )
  await assert.rejects(denied(batch(...rows), ok), /Vault refused/)
})
