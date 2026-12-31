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
        // Observe only the wire type and the stream label on our own test pages.
        const send = RTCDataChannel.prototype.send
        window.transports = new Set()
        RTCDataChannel.prototype.send = function (data) {
          if (
            !(data instanceof Uint8Array) ||
            this.binaryType !== 'arraybuffer'
          )
            throw Error('Expected binary WebRTC transport')
          transports.add(this.label)
          return send.call(this, data)
        }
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
      const prints = await c.evaluate(() => app.state.tape.length)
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
      for (const p of [a, b, c]) await p.evaluate(() => app.privateAccount(m))
      const stand = (p, limit) =>
        p.evaluate(
          (limit) =>
            app.startPrivate({
              kind: 'stand',
              market: m.id,
              flip: false,
              side: 'sell',
              size: '0.006',
              minimum: '0.001',
              limit,
            }),
          limit,
        )
      const buy = (limit) =>
        b.evaluate(
          (limit) =>
            app.startPrivate({
              kind: 'limit',
              market: m.id,
              flip: false,
              side: 'buy',
              size: '0.01',
              minimum: '0.005',
              limit,
            }),
          limit,
        )
      await stand(a, '97000')
      await b.waitForFunction(() => app.makers(m).length === 1)
      const prior = await b.evaluate(() => app.wallet.private[42].n)
      await buy('96500')
      await b.waitForFunction(() => app.job.status === 'No quote within limits')
      assert.equal(await b.evaluate(() => app.wallet.private[42].n), prior)
      await a.waitForFunction(() => thread()?.status === 'Passed')
      console.log('Wallet declined an out-of-limit price without signing.')
      await b.waitForTimeout(5100)
      await buy('97100')
      await b.waitForFunction(() => thread()?.status === 'Quote received')
      await b.evaluate(() => app.stopPrivate())
      await a.waitForFunction(() => thread()?.status === 'Passed')
      await b.waitForTimeout(5150)
      assert.equal(await b.evaluate(() => app.wallet.private[42].n), prior)
      console.log('Cancel during negotiation prevented any exchange.')
      const observer = await open()
      await stand(c, '97010')
      await b.waitForFunction(() => app.makers(m).length === 2)
      await observer.waitForFunction(() => app.mesh.live().length === 3)
      await buy('97100')
      for (const p of [a, b])
        await p.waitForFunction(() => app.job?.status === 'Settled')
      assert.equal(await b.evaluate(() => app.job.winner.peer), aid)
      assert.equal(
        await b.evaluate(() => app.wallet.private[42].n),
        prior + 600000,
      )
      assert.equal(await c.evaluate(() => thread().status), 'Passed')
      assert.equal(await observer.evaluate(() => app.threads.size), 0)
      assert.equal(await c.evaluate(() => app.state.tape.length), prints + 1)
      assert.equal(
        await observer.evaluate(() =>
          JSON.stringify(app.mesh.snapshots).includes('0.006'),
        ),
        false,
      )
      console.log(
        'Best of two eligible makers won a partial fill automatically. The observer saw no RFQ, amount or settlement.',
      )
      const labels = await a.evaluate(() => [...transports])
      assert(labels.includes('pit-private-2'))
      assert.equal(
        labels.filter((n) => n.startsWith('room-stream-v1-')).length,
        3,
      )
      console.log(
        'All three Chat streams and the direct stream used binary data.',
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
