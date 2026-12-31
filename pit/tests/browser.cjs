const base = process.env.PIT_URL || 'http://127.0.0.1:4180'
const { chromium } = require('playwright')
require('node:fs').mkdirSync('screens', { recursive: true })
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 910 },
    })
    const errors = []
    function listen(page) {
      page.setDefaultTimeout(4500)
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text().slice(0, 150))
      })
    }
    const page = await ctx.newPage()
    listen(page)
    const tap = (name) =>
      page.getByRole('button', { name, exact: true }).click()
    const click = (selector) => page.locator(selector).first().click()
    const capture = async (name) =>
      page.screenshot({ path: 'screens/' + name + '.png' })
    await page.goto(base + '/sample')
    await page.waitForSelector('.pair')
    await capture('Lobby')
    assert.equal(await page.locator('header').count(), 0)
    await page.fill('#search', 'btc')
    assert.equal(await page.locator('.pair').count(), 3)
    await page.fill('#search', '#7')
    assert.match(await page.locator('.asset').innerText(), /alice\.#7/)
    await page.fill('#search', 'Harbor.btc acme.usd')
    assert.equal(await page.locator('.pair').count(), 1)
    await tap('Reverse every pair')
    assert.equal(await page.locator('.asset b').innerText(), 'acme.usd')
    assert.equal(await page.locator('.pair a').getAttribute('href'), '#18-42')
    await tap('Reverse every pair')
    await click('.pair a')
    await page.waitForSelector('.chart')
    await capture('Market')
    await tap('Enable trading')
    await tap('Continue')
    await tap('Continue')
    await page.waitForSelector('#error')
    await click('#read')
    await click('#submit')
    await tap('Continue')
    await tap('Review deposit')
    await capture('Deposit')
    assert.match(await page.locator('#sheet').innerText(), /acme.usd · #18/)
    await tap('Decline')
    assert.equal(
      await page.evaluate(() => localStorage.getItem('pit:preview:ledger:v2')),
      null,
    )
    await tap('Enable trading')
    await tap('Continue')
    await click('#read')
    await click('#submit')
    await tap('Continue')
    await tap('Review deposit')
    await tap('Allow once')
    await page.waitForSelector('#price')
    const peer = await ctx.newPage()
    listen(peer)
    await peer.goto(page.url())
    await peer.waitForSelector('#price')
    await peer.waitForFunction(
      () => document.getElementById('network').textContent.includes('WebRTC'),
      {},
      { timeout: 6500 },
    )
    await page.fill('#message', 'Test from tab one <b>hi</b>')
    await tap('Send message')
    await peer.getByText('Test from tab one <b>hi</b>').waitFor()
    await tap('Reverse pair')
    await page.getByText('Test from tab one <b>hi</b>').waitFor()
    assert.equal(
      await page.locator('.identity small').innerText(),
      'Token #18 / #42',
    )
    await tap('Reverse pair')
    await page.fill('#amount', '0.01')
    await tap('Buy harbor.btc')

    await peer.locator('em').filter({ hasText: 'Peer' }).waitFor()
    assert.equal(await peer.locator('.bookrow em').count(), 1)
    await peer.evaluate(async () => {
      const { signer, miner, verify } = await import('/src/channel.js')
      const key = await signer(),
        w = miner()
      try {
        const buf = await key.pack(
          {
            id: '18-42',
            rev: 1,
            price: '25',
            amount: 100,
            flip: false,
            until: Date.now() + 12000,
            side: 'buy',
          },
          w.run,
        )
        if (!(await verify(buf, w.run)))
          throw Error('Reactor rejected original')
        new Uint8Array(buf)[39] ^= 1
        if (await verify(buf, w.run))
          throw Error('Reactor accepted tampered price')
      } finally {
        w.close()
      }
    })
    await page.locator('[data-act=orders]').click()
    await tap('Cancel')
    await peer
      .locator('em')
      .filter({ hasText: 'Peer' })
      .waitFor({ state: 'detached' })
    await page.fill('#price', '98000')
    await page.fill('#amount', '0.01')
    await tap('Buy harbor.btc')
    await page
      .getByText('Paper trade filled at the best sample level.')
      .waitFor()
    await page.locator('[data-act=orders]').click()
    await page.getByText('Filled ·', { exact: false }).first().waitFor()
    await tap('Close')
    await peer.close()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await page.waitForSelector('#limit')
    await capture('Mobile')
    for (const route of ['/#18-42', '/#26-86', '/']) {
      await page.goto(base + '/sample' + route.slice(1))
      for (const width of [320, 375, 390, 768, 835, 970, 1150, 1300]) {
        await page.setViewportSize({ width, height: 843 })
        const ext = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        )
        assert.equal(ext, 0, route + ' at width ' + width)
      }
    }
    const host = await ctx.newPage()
    listen(host)
    await host.route('**/home-test', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<style>body{margin:0} iframe{display:block;border:0;width:100%;height:calc(100dvh - 44px)}</style><nav style="height:44px"></nav><iframe src="/sample"></iframe>',
      }),
    )
    await host.goto(base + '/home-test')
    const frame = host.frameLocator('iframe')
    await frame.locator('.pair').first().waitFor()
    assert.equal(await frame.locator('header').count(), 0)
    assert.equal((await frame.locator('main').boundingBox()).y, 44)
    assert.equal((await frame.locator('main').boundingBox()).height, 866)
    await frame.locator('input#search').fill('#86')
    await frame.locator('.pair a').click()
    await frame.locator('#limit').waitFor()
    for (const width of [320, 390, 768, 850, 1024, 1280]) {
      await host.setViewportSize({ width, height: 780 })
      for (let flip = 0; flip < 2; flip++) {
        await frame.locator('button[data-act=flip]').click()
        const bad = await frame
          .locator(
            '.identity, .roomname, .heading, .bookrow.legend, .field, .funds, .primary, .ticks, .marketbar, main',
          )
          .evaluateAll((els) =>
            els
              .filter((e) => e.scrollWidth > e.clientWidth + 1)
              .map((e) => e.className),
          )
        assert.deepEqual(bad, [], 'iframe ' + width + ' ' + bad)
      }
    }
    await host.setViewportSize({ width: 375, height: 844 })
    await frame.locator('button[data-act=sell]').click()
    await frame.locator('#ticket button[data-act=fund]').click()
    assert.equal(await frame.locator('#token').inputValue(), '86')
    await frame.locator('[data-act=review]').click()
    assert.match(
      await frame.locator('.summary').innerText(),
      /northshore-cooperative\.settlement-credit · #86/,
    )
    await frame.getByRole('button', { name: 'Decline' }).click()
    await frame.locator('.marketbar a').click()
    await frame.locator('#search').waitFor()
    await frame.locator('#search').fill('acme.usd / ridge.usd')
    await frame.locator('.pair button').click()
    await frame.locator('[data-act=watch]').click()
    await frame.locator('.flip').click()
    assert.equal(
      await frame.locator('.pair a[href="#18-36"] .names b').innerText(),
      'ridge.usd',
    )
    await host.close()
    console.log(
      'Passed Home-sized iframe, long issuer labels and flipping inside a shared room.',
    )
    const { append, genesis } = await import('../src/history.js')
    let head = genesis()
    const rows = []
    const scope = {
      chain: 'a1'.repeat(32),
      policy: 'b2'.repeat(32),
      low: 1,
      high: 2,
    }
    for (let i = 1; i <= 100; i++) {
      const fill = {
        block: i,
        time: 100 + i,
        lowAtoms: BigInt(i),
        highAtoms: 20n,
        makerSellsLow: true,
      }
      rows.push({ prev: head, fill })
      head = await append(scope, head, fill)
    }
    const lab = await Promise.all(
      [0, 1, 2].map(async (part) => {
        const tab = await ctx.newPage()
        listen(tab)
        await tab.goto(base + '/sample')
        await tab.evaluate(
          async ({ available, head, market }) => {
            const { Archive, week, WEEK } = await import('/src/history.js')
            const { localPeers } = await import('/src/rooms.js')
            const archive = new Archive()
            for (const { prev, fill } of available)
              await archive.add(market, prev, fill)
            const noop = () => {}
            const peers = localPeers({
              archive,
              onText: noop,
              onOrder: noop,
              onCount: noop,
              onError: noop,
            })
            window.lab = {
              peers,
              join: async () => {
                const result = await week(
                  market,
                  { asOf: 100 + WEEK, height: 100, head },
                  peers.sources(),
                )
                return [
                  result.complete,
                  result.prints.length,
                  Number(result.missing?.seq || 0n),
                ]
              },
            }
          },
          {
            market: scope,
            head,
            available:
              part === 0 ? [] : part === 1 ? rows.slice(0, 50) : rows.slice(50),
          },
        )
        return tab
      }),
    )
    await lab[0].waitForFunction(
      () => window.lab.peers.sources().length === 2,
      {},
      { timeout: 9000 },
    )
    assert.deepEqual(await lab[0].evaluate(() => window.lab.join()), [
      true,
      100,
      0,
    ])
    await lab[1].evaluate(() => window.lab.peers.close())
    await lab[0].waitForFunction(() => window.lab.peers.sources().length === 1)
    assert.deepEqual(await lab[0].evaluate(() => window.lab.join()), [
      false,
      50,
      50,
    ])
    console.log(
      'Passed three-tab WebRTC backfill of 100 trades and detected missing history after disconnect.',
    )
    assert.deepEqual(errors, [])
    console.log(
      'Passed onboarding, staged rollback, scoped funding, search, inversion, local WebRTC text, signed binary ad and cancel, and paper fill.',
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
