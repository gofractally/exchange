const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const base = process.env.PIT_URL || 'http://127.0.0.1:4180'
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const failures = []
  try {
    async function open() {
      const p = await browser.newPage()
      p.on('pageerror', (e) => failures.push(e.message))
      p.on('console', (m) => {
        if (m.type() === 'error') failures.push(m.text())
      })
      p.setDefaultTimeout(10000)
      await p.route('**/test', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<body></body>' }),
      )
      await p.goto(base + '/test')
      await p.evaluate(async () => {
        const { trader } = await import('/src/trader.js')
        window.m = (await import('/src/protocol.js')).market('18-42')
        window.alerts = []
        window.app = await trader(
          () => {},
          (v) => alerts.push(v),
        )
        window.thread = () => [...app.threads.values()].at(-1)
      })
      return p
    }
    const a = await open(),
      b = await open(),
      c = await open()
    const aid = await a.evaluate(() => app.id)
    const peers = [a, b, c]
    try {
      for (const p of peers)
        await p.waitForFunction(() => app.mesh.live().length >= 2)
      await a.evaluate(() => app.chat(m, 'Testing real WebRTC'))
      for (const p of [b, c])
        await p.waitForFunction(() =>
          app.messages(m).some((x) => x.data.text === 'Testing real WebRTC'),
        )
      console.log('Three isolated accounts exchanged signed Chat messages.')
      await a.evaluate(() => app.deposit(42, '0.1'))
      await b.evaluate(() => app.deposit(18, '2000'))
      await a.evaluate(() =>
        app.place({
          market: m.id,
          flip: false,
          side: 'sell',
          size: '0.01',
          price: '97000',
        }),
      )
      await b.waitForFunction(() => app.active().length === 1)
      const d = await open()
      await d.waitForFunction(() => app.active().length === 1)
      await d.close()
      await b.evaluate(() => app.fill(app.active()[0]))
      await a.waitForFunction(() => app.state.funds[18] === 97000)
      await c.waitForFunction(() => app.active().length === 0)
      console.log(
        'A late joiner recovered the ad and a fill settled against two wallets.',
      )
      for (const p of [a, b]) await p.evaluate(() => app.privateAccount(m))
      await a.evaluate(() => app.offerAvailability(m))
      await b.waitForFunction(() => app.makers(m).length === 1)
      await b.evaluate(
        (peer) => app.request(peer, m, false, 'buy', '0.01'),
        aid,
      )
      await a.waitForFunction(() => thread()?.status === 'Request received')
      await a.evaluate(() => app.quote(thread(), '97000', '0.001', '0.01'))
      await b.waitForFunction(() => thread()?.status === 'Quote received')
      const prior = await b.evaluate(() => app.wallet.private[42].n)
      await assert.rejects(b.evaluate(() => app.select(thread(), '0.02')))
      await b.evaluate(() => app.select(thread(), '0.006'))
      await a.waitForFunction(() => thread()?.status === 'Review trade')
      await a.evaluate(() => app.approve(thread()))
      for (const p of [a, b])
        await p.waitForFunction(() => thread()?.status === 'Settled')
      assert.equal(
        await b.evaluate(() => app.wallet.private[42].n),
        prior + 600000,
      )
      assert.equal(await c.evaluate(() => app.threads.size), 0)
      assert.equal(await c.evaluate(() => app.state.tape.length), 1)
      assert.equal(
        await c.evaluate(() =>
          JSON.stringify(app.mesh.snapshots).includes('0.006'),
        ),
        false,
      )
      console.log(
        'Two peers negotiated a partial RFQ and exchanged confidential payments. The third saw no RFQ, amount or settlement.',
      )
      assert.deepEqual(failures, [])
    } catch (e) {
      for (const p of peers)
        console.log(
          await p.evaluate(() => ({
            id: app.id,
            live: app.mesh.live(),
            status: thread()?.status,
            alerts: alerts.slice(-3),
            counts: Object.fromEntries(
              Object.entries(app.mesh.snapshots).map(([k, v]) => [k, v.length]),
            ),
          })),
        )
      console.error(failures)
      throw e
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
