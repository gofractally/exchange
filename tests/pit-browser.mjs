// Accept two disposable Playwright Pages from the local Psinet fixture.
// Use fresh accounts with trading enabled and Home's default privacy settings.
// The test spends 100 and 175 atoms respectively on the test chain.
import assert from 'node:assert/strict'

const east = 'https://home.pitnet.localhost:9173'
const west = 'https://home.pitwest.localhost:9174'

async function open(page) {
  const origin = new URL(page.url()).origin
  assert.ok([east, west].includes(origin), 'Only disposable local nodes')
  const pit = origin.replace('home.', 'pit.')
  await page.goto(origin + '/@pit/')
  const frame = page.frameLocator('iframe[src^="' + pit + '/"]').first()
  const field = (id) => frame.locator('#' + id)
  await field('start')
    .filter({ hasText: 'Find match' })
    .waitFor({ timeout: 15000 })
  await field('base').fill('11')
  await field('quote').fill('2')
  await field('show').click()
  await field('market')
    .filter({ hasText: 'Token #11 / #2' })
    .waitFor({ timeout: 3000 })
  const account = (await field('account').innerText()).split('+')[0]
  assert.match(account, /^desk[0-9a-f]{6}$/, 'Only disposable desk accounts')
  return { field, account }
}

export async function checkFederatedTrade(seller, buyer) {
  const origins = [seller, buyer].map((p) => new URL(p.url()).origin)
  assert.deepEqual(new Set(origins), new Set([east, west]))
  const nodes = await Promise.all(
    [seller, buyer].map(async (p) => {
      const response = await p.request.get(
        new URL('/common/chainid', p.url()).href,
      )
      assert.equal(response.status(), 200)
      return {
        block: Number(response.headers()['psibase-block']),
        chain: await response.json(),
      }
    }),
  )
  assert.match(nodes[0].chain, /^[0-9a-f]{64}$/i)
  assert.equal(nodes[0].chain, nodes[1].chain)
  const blocks = nodes.map((node) => node.block)
  assert.ok(
    blocks.every((n) => n > 0) && Math.abs(blocks[0] - blocks[1]) < 5,
    'Both local psinodes must be following the test chain',
  )
  return checkTrade(seller, buyer)
}

export async function checkTrade(seller, buyer) {
  assert.notEqual(seller.context(), buyer.context())
  const [s, b] = await Promise.all([open(seller), open(buyer)])
  assert.notEqual(s.account, b.account)
  const within = { timeout: 15000 }
  const a = s.field,
    z = b.field
  for (const f of [a, z]) {
    assert.equal(await f('person').count(), 0)
    await f('floor')
      .filter({ hasText: /WebRTC link/ })
      .waitFor({ timeout: 35000 })
  }

  try {
    await a('sell').click()
    await a('buys').click()
    await a('qty').fill('100')
    await a('limit').fill('174')
    await a('start').click()
    await z('mode').selectOption('make')
    await z('qty').fill('100')
    await z('limit').fill('173')
    await z('addLevel').click()
    await z('qty2').fill('100')
    await z('limit2').fill('172')
    assert.match(await z('exposure').innerText(), /345 of #2/)
    await z('start').click()
    await a('rows').filter({ hasText: '1.73' }).waitFor(within)
    await a('rows').filter({ hasText: '1.72' }).waitFor(within)
    assert.match(await z('admission').innerText(), /Maker signatures/)
    assert.equal(await z('qty2').isDisabled(), true)
    assert.match(
      await a('progress').innerText(),
      /Waiting for a matching price/,
    )
    await z('cancel').click()
    // Stop leaves the first signed price in the room until it expires.
    await buyer.waitForTimeout(1100)
    await z('levels').locator('button').click()
    await z('limit').fill('175')
    await z('start').click()
    await a('progress')
      .filter({ hasText: 'Submitted' })
      .waitFor({ timeout: 25000 })
    await z('progress')
      .filter({ hasText: 'All levels filled on chain.' })
      .waitFor(within)
    const tx = (await a('progress').innerText()).match(
      /Submitted ([0-9a-f]{64})/,
    )
    assert.ok(tx)
    return tx[1]
  } finally {
    for (const f of [a, z]) {
      if (await f('cancel').isVisible())
        await f('cancel').click({ timeout: 1500 })
    }
  }
}

// Run while Chat's 498 Chrome observers are connected to the same test market.
// Record only the first handoff of each live line to the buyer's WebRTC links.
// The carrier shares one Uint8Array across a publication's outgoing edges.
export async function checkGossipTrade(seller, buyer) {
  await buyer.addInitScript(() => {
    if (!location.hostname.startsWith('pit.')) return
    const original = RTCDataChannel.prototype.send
    const seen = new WeakSet()
    window.testPublicationTimes = []
    RTCDataChannel.prototype.send = function (data) {
      const stamp = performance.timeOrigin + performance.now()
      const result = original.call(this, data)
      if (data instanceof Uint8Array && data[0] === 0 && !seen.has(data)) {
        seen.add(data)
        window.testPublicationTimes.push(stamp)
      }
      return result
    }
  })
  const transaction = await checkFederatedTrade(seller, buyer)
  const frame = buyer.frames().find((f) => f.url().startsWith('https://pit.'))
  const sent = await frame.evaluate(() => window.testPublicationTimes)
  assert.ok(sent.length >= 2)
  return { transaction, sent }
}
