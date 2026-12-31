import test from 'node:test'
import assert from 'node:assert/strict'
import { Archive, append, genesis, week, WEEK } from '../src/history.js'

const market = {
  chain: 'a1'.repeat(32),
  policy: 'b2'.repeat(32),
  low: 1,
  high: 2,
}
const asOf = WEEK + 100
const print = (i) => ({
  time: 100 + Math.floor(i / 2),
  block: 300 + Math.floor(i / 2),
  lowAtoms: BigInt(i),
  highAtoms: 2000n,
  makerSellsLow: true,
})
async function split() {
  const left = new Archive(),
    right = new Archive()
  let head = genesis()
  for (let i = 1; i <= 100; i++)
    head = await (i <= 50 ? left : right).add(market, head, print(i))
  return { left, right, anchor: { asOf, head, height: 401 } }
}
test('single island knows which gap to request, two disjoint peers recover identical seven-day history', async () => {
  const { left, right, anchor } = await split()
  const partial = await week(market, anchor, [right])
  assert.equal(partial.complete, false)
  assert.equal(partial.missing.seq, 50n)
  assert.equal(partial.prints.length, 50)
  assert.equal((await week(market, anchor, [left])).prints.length, 0)
  const a = await week(market, anchor, [left, right])
  const b = await week(market, anchor, [right, right, left])
  assert.deepEqual(a, b)
  assert.equal(a.complete, true)
  assert.equal(a.prints.length, 100)
  assert.deepEqual(
    a.prints.map((x) => x.seq),
    Array.from({ length: 100 }, (_, i) => BigInt(100 - i)),
  )
})
test('every peer omitting the newest trade cannot claim completion against a fresh independent head', async () => {
  const { left, right, anchor } = await split()
  anchor.head = await append(market, anchor.head, print(101))
  const missing = await week(market, anchor, [left, right])
  assert.equal(missing.complete, false)
  assert.equal(missing.missing.seq, 101n)
  assert.equal(missing.prints.length, 0)
})
test('altered size, cross-market replay, bad link, repeated page and resource exhaustion', async () => {
  const { left, right, anchor } = await split()
  const evil = {
    async page(digest, max) {
      const rows = await right.page(digest, max)
      if (rows.length) rows[0].fill.lowAtoms++
      return rows
    },
  }
  assert.equal((await week(market, anchor, [evil])).prints.length, 0)
  assert.equal(
    (await week({ ...market, high: 3 }, anchor, [right])).prints.length,
    0,
  )
  const broken = {
    async page(digest, max) {
      const rows = await right.page(digest, max)
      if (rows.length) rows[0].prev.time = 1
      return rows
    },
  }
  assert.equal((await week(market, anchor, [broken])).prints.length, 0)
  const stale = { page: () => right.page(anchor.head.digest, 2) }
  assert.equal((await week(market, anchor, [stale])).prints.length, 2)
  const repaired = await week(market, anchor, [evil, left, right])
  assert.ok(repaired.complete)
  const small = await week(market, anchor, [right, left], { limit: 7 })
  assert.equal(small.prints.length, 7)
  assert.equal(small.complete, false)
})
test('a predecessor time just outside the window proves the boundary without storing the older body', async () => {
  const remote = new Archive()
  const old = await append(market, genesis(), { ...print(1), time: 99 })
  const head = await remote.add(market, old, { ...print(2), time: 100 })
  const result = await week(market, { head, asOf, height: 500 }, [remote])
  assert.equal(result.complete, true)
  assert.equal(result.prints.length, 1)
  assert.equal(
    (await week(market, { head: old, asOf, height: 500 }, [])).complete,
    true,
  )
  assert.equal(
    (await week(market, { head: genesis(), asOf, height: 500 }, [])).complete,
    true,
  )
})
test('a partial week stays incomplete if a predecessor at the inclusive cutoff is absent', async () => {
  const old = await append(market, genesis(), { ...print(1), time: 100 })
  const p = new Archive()
  const head = await p.add(market, old, print(40))
  const partial = await week(market, { asOf, height: 600, head }, [p])
  assert.equal(partial.complete, false)
  assert.equal(partial.missing.time, 100)
})
