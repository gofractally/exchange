// Node 22.13+  •  node --test tests/pit-validation.mjs
import { stripTypeScriptTypes } from 'node:module'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Load the same UI modules as the SDK without browser-only storage or a node.
async function asModule(file, peer) {
  const ts = await readFile(
    new URL('../psibase-pit/ui/' + file, import.meta.url),
    'utf8',
  )
  const js = stripTypeScriptTypes(ts).replace(
    "from './peer'",
    "from '" + peer + "'",
  )
  return 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
}
const { signedCalls } = await import(
  await asModule('device.ts', await asModule('peer.ts'))
)
test('only selected orders cause a maker lookup, and submission waits for verification and a final local check', async (t) => {
  const key = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )
  const published = await crypto.subtle.exportKey('spki', key.publicKey)
  const lookup = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, '/quote-key/bob+1')
    return new Response(published)
  })
  const verify = t.mock.method(crypto.subtle, 'verify')
  const offer = { maker: '257', auth: '7', family: '9', end: 42 }
  const body = Uint8Array.of(1, 2, 3)
  const tag = new TextEncoder().encode('psibase/pit/offer/v1\0')
  const proof = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key.privateKey,
      new Uint8Array([...tag, ...body]),
    ),
  )
  const actions = []
  const raw = async (method, args) => {
    if (method === 'preview') return offer
    if (method === 'inspect') return { offer, proof }
    if (method === 'offer_payload') return body
    assert.equal(method, 'fill')
    assert.ok(!('beforeSubmit' in args))
    actions.push(args)
    return 'submitted'
  }
  const read = t.mock.fn(async () => ({
    mode: 4,
    child: '257',
    auth: '7',
    used: false,
  }))
  const call = signedCalls(raw, () => undefined, 'alice', read)
  const packet = { author: 'bob', packet: body }
  for (let i = 0; i < 100; ++i)
    assert.deepEqual(await call('preview', packet), offer)
  for (const f of [read, lookup, verify]) assert.equal(f.mock.callCount(), 0)
  const params = { ...packet, child: '513', amount: '1', payment: '2' }
  await call('fill', { ...params, beforeSubmit: () => false })
  assert.equal(verify.mock.callCount(), 1)
  assert.equal(actions.length, 0)
  proof[0] ^= 1
  await assert.rejects(
    call('fill', { ...params, beforeSubmit: () => assert.fail() }),
    /signature did not verify/,
  )
  assert.equal(actions.length, 0)
  proof[0] ^= 1
  assert.equal(
    await call('fill', { ...params, beforeSubmit: (s) => s === offer }),
    'submitted',
  )
  assert.deepEqual(actions, [params])
})
