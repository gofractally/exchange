import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pack, unpack, peerIntent } from '../src/wire.js'
import { walletKeys, verifySigner } from '../src/ct.js'
import { route } from '../src/protocol.js'
import { bookkeeper } from '../node/ledger.mjs'
const id = crypto.randomUUID()
const order = {
  id,
  maker: '1',
  market: '18-42',
  side: 'sell',
  size: '0.0100',
  price: '97000',
  flip: false,
  rev: 2,
  at: 1700000000000,
  until: 1700000015000,
}
test('PSSZ preserves exact decimal strings, raw signatures, identities and withdrawals', async () => {
  const wallet = await walletKeys()
  const signature = await wallet.sign(route('test', 'offer', order))
  const frame = pack('listings', { order, signature })
  assert.equal(Buffer.from(frame).includes(Buffer.from(signature, 'hex')), true)
  assert(frame.length < 180)
  const received = unpack('listings', frame.buffer)
  assert.deepEqual(received, { order, signature })
  await verifySigner(wallet, route('test', 'offer', received.order), signature)
  await assert.rejects(
    verifySigner(
      wallet,
      route('test', 'offer', { ...order, size: '0.02' }),
      signature,
    ),
  )
  await assert.rejects(
    verifySigner(wallet, route('other', 'offer', received.order), signature),
  )
  const withdrawal = { order: { maker: '1', id, rev: 3, cancel: true } }
  assert.deepEqual(unpack('listings', pack('listings', withdrawal)), withdrawal)
  for (const key of ['listings', 'conversation', 'presence', 'direct']) {
    assert.throws(() =>
      unpack(
        key,
        new TextEncoder().encode(JSON.stringify({ order, signature })),
      ),
    )
  }
  // The last string can be shortened without corrupting the framing. It
  // still changes the signed order and must fail wallet verification.
  const shortened = unpack('listings', frame.slice(0, -1))
  await assert.rejects(
    verifySigner(wallet, route('test', 'offer', shortened.order), signature),
  )
  assert.throws(() => unpack('listings', frame.slice(0, 12)))
  assert.throws(() => unpack('listings', new Uint8Array(961)))
})
test('direct binary packets bind recipient and carry raw payment proof and ciphertext', () => {
  const packet = {
    kind: 'accept',
    id,
    makerLeg: { proof: '01'.repeat(872), note: 'ff'.repeat(256) },
    approval: 'aa'.repeat(64),
  }
  const msg = { packet, sig: 'ee'.repeat(64) }
  const data = pack('direct', msg)
  assert(data.length < 1400)
  assert.deepEqual(unpack('direct', data), msg)
  assert.notDeepEqual(
    peerIntent('x', 'direct', '1', '2', packet),
    peerIntent('x', 'direct', '1', '3', packet),
  )
  assert.throws(() =>
    pack('direct', {
      ...msg,
      packet: { ...packet, makerLeg: { ...packet.makerLeg, note: 'ab' } },
    }),
  )
})
test('presence can be cleared, and conversation preserves non-ASCII text', () => {
  for (const [key, val] of [
    ['presence', { market: null }],
    ['presence', { market: '18-42' }],
    ['conversation', { market: 'lobby', text: 'Ψ · こんにちは' }],
  ]) {
    assert.deepEqual(unpack(key, pack(key, val)), val)
  }
})
test('the sandbox announces the new anchor before switching and retains the prior one', async () => {
  let time = 1700000000000
  const node = bookkeeper({ now: () => time })
  const id = node.register(await walletKeys())
  const starts = () => node.poll(id).workStarts
  const first = starts()[0]
  assert.match(first.id, /^[a-f0-9]{64}$/)
  time += 120000
  const second = starts()[1]
  assert.notEqual(first.id, second.id)
  assert.equal(starts()[0].id, first.id)
  time += 3000
  assert.deepEqual(starts(), [second, first])
})
