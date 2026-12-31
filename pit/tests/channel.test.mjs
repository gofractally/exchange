import test from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler, signer, verify, decode, frameSize } from '../src/channel.js'
import { chatRoom } from '../src/rooms.js'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

test('500 active identities receive one turn each within five simulated seconds', () => {
  const q = new Scheduler(),
    seen = new Set()
  for (let second = 0; second < 5; second++) {
    for (let n = 0; n < 500; n++)
      q.push({ who: n, id: 2, rev: second + 1, until: 15000 }, second * 1000)
    for (let i = 0; i < 1000; i++) {
      const at = second * 1000 + i,
        item = q.take(at, at)
      if (i % 10) {
        assert.equal(item, undefined)
        continue
      }
      assert.equal(item.rev, second + 1)
      assert.ok(!seen.has(item.who))
      seen.add(item.who)
    }
  }
  assert.equal(seen.size, 500)
})
test('one verified burst leaves other identities at baseline and coalesces per market', () => {
  const q = new Scheduler()
  const ad = { who: 1, id: 2, rev: 1, until: 15000 }
  q.push(ad, 0)
  q.push({ ...ad, id: 3 }, 0)
  for (let i = 2; i < 80; i++) q.push({ ...ad, rev: i }, i)
  assert.equal(q.effort(1, 90), 4096)
  assert.equal(q.effort(2, 90), 64)
  assert.equal(q.take(100, 100).rev, 79)
  assert.ok(!q.push(ad, 101))
  assert.ok(!q.take(1099, 1099))
  assert.equal(q.take(1100, 1100).id, 3)
  assert.equal(q.effort(1, 7100), 64)
  q.clean(31000)
  assert.equal(q.authors.size, 0)
})
test('100 distinct additional identities get 100 of 600 equal turns, not 100 additional turns per second', () => {
  const q = new Scheduler()
  for (let i = 0; i < 600; i++)
    q.push({ who: i, id: 2, rev: 1, until: 15000 }, 0)
  let extra = 0
  for (let t = 0; t < 6000; t += 10) if (q.take(t, t).who >= 500) extra++
  assert.equal(extra, 100)
})
test('expired input, saturation and recovery', () => {
  const q = new Scheduler()
  for (let i = 0; i < 1200; i++) q.push({ who: i, id: 2, rev: 1, until: 10 }, 0)
  assert.equal(q.authors.size, 1024)
  assert.equal(q.take(10, 10), undefined)
  q.clean(30000)
  assert.equal(q.authors.size, 0)
})
test('wire validation binds price, market, expiry and nonce to the session signature', async () => {
  const sig = await signer()
  const now = Date.now()
  const work = async (q, n = 42n) => (n === 42n ? { nonce: n } : undefined)
  const packet = await sig.pack(
    {
      id: '18-42',
      price: '98000',
      amount: 1000000,
      flip: false,
      side: 'buy',
      rev: 1,
      until: now + 12000,
    },
    work,
  )
  assert.equal(packet.byteLength, frameSize)
  const ad = await verify(packet, work)
  assert.equal(ad.id, '18-42')
  assert.equal(ad.price, 98000)
  assert.equal(ad.amount, 1000000)
  assert.equal(decode(packet, now + 12000), undefined)
  assert.equal(decode(packet.slice(0, -1), now), undefined)
  for (const i of [6, 11, 21, 39, 112, 159]) {
    const altered = packet.slice(0)
    new Uint8Array(altered)[i] ^= 1
    assert.equal(await verify(altered, work), undefined)
  }
  assert.equal(await verify(packet, async () => undefined), undefined)
})
test('pinned Tangle miner build hashes', async () => {
  for (const [ext, hex] of [
    ['js', '247720349599ecdd73a4501297b5ebc7efd12a96d86283bc3a14c7834b7d9656'],
    [
      'wasm',
      '717edbc644dceea26085764974217188bdbfa9ac8bc904aa9ed93081dae5c96b',
    ],
  ]) {
    const bytes = await readFile(
      new URL('../room-miner.' + ext, import.meta.url),
    )
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hex)
  }
})
test('room adapter uses canonical market, keeps Chat ordering, blocks spending before readiness and drops stale callbacks', () => {
  let change, lines, sent
  const ctrl = {
    open(name, fn) {
      assert.equal(name, 'pit-18-42')
      change = fn
      return () => {}
    },
    post(line) {
      sent = line
    },
  }
  const r = chatRoom(ctrl, { id: '18-42' }, (v) => (lines = v.lines))
  change({ posts: [], work: { target: 1, state: 'preparing' } })
  assert.throws(() => r.post('text'))
  change({
    posts: [
      { text: 'earlier', at_ms: 12 },
      { text: 'later', at_ms: 12 },
      { pending: true },
    ],
    work: { target: 1, state: 'ready' },
  })
  assert.deepEqual(
    lines.map((x) => x.text),
    ['earlier', 'later'],
  )
  r.post('only human text')
  assert.equal(sent, 'only human text')
  r.close()
  change({ posts: [] })
  assert.equal(lines.length, 2)
  assert.throws(() => r.post('after close'))
})
