const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const base = process.env.PIT_URL || 'http://127.0.0.1:4180'
const shots = process.env.PIT_SHOTS || 'screens'
fs.mkdirSync(shots, { recursive: true })
;(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const errors = [],
    pages = []
  async function user() {
    const page = await browser.newPage({
      viewport: { width: 1392, height: 884 },
    })
    pages.push(page)
    page.setDefaultTimeout(7000)
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.goto(base + '/')
    await page.waitForSelector('.pair')
    return page
  }
  const shot = (page, name) =>
    page.screenshot({ path: shots + '/' + name + '.png' })
  const btn = (p, name) => p.getByRole('button', { name, exact: true })
  const click = (p, name) => btn(p, name).click()
  const see = (p, t) => p.getByText(t, { exact: false }).first().waitFor()
  const open = (p, route) => p.goto(base + '/' + route)
  const fund = async (p, token, n) => {
    await click(p, 'Enable trading')
    await p.check('#read')
    await p.check('#write')
    await click(p, 'Continue')
    await p.selectOption('#fundToken', String(token))
    await p.fill('#fundAmount', n)
    await click(p, 'Review deposit')
    await click(p, 'Allow once')
    await p.waitForSelector('#postOrder')
  }
  async function place(p, price = '97000', size = '0.01') {
    await p.fill('#orderPrice', price)
    await p.fill('#orderSize', size)
    await p.locator('#postOrder button').click()
    await see(p, 'Refreshing for up to')
  }
  const privateSetup = async (p) => {
    await click(p, 'Open private balances')
    await p.check('#allowPrivate')
    await click(p, 'Open balances')
    await p.waitForSelector('#privateOrder')
  }
  try {
    const a = await user()
    await shot(a, 'Public')
    const b = await user()
    await a.waitForFunction(() =>
      document.querySelector('#network').innerText.includes('1 WebRTC'),
    )
    await a.fill('#message', 'Who can quote harbor.btc today?')
    await click(a, 'Send message')
    await see(b, 'Who can quote')
    for (const p of [a, b]) {
      await p.locator('a[href="#public/18-42"]').click()
      await p.waitForSelector('#ticketBox')
    }
    await fund(a, 42, '0.1')
    await fund(b, 18, '4000')
    await place(a)
    await b.locator('#book [data-act=take]').waitFor()
    await shot(b, 'OrderBook')
    await b.locator('#book [data-act=take]').click()
    await see(a, 'Recent trades')
    await a.locator('#funds').filter({ hasText: '0.09 harbor.btc' }).waitFor()
    await click(b, 'Balances')
    await see(b, '0.01')
    await click(b, 'Close')
    await a.waitForTimeout(1150)
    await place(a, '96100', '0.003')
    await b.locator('#book [data-act=take]').waitFor()
    await b.locator('#ticketBox [data-act=buy]').click()
    await b.fill('#orderPrice', '96200')
    await b.fill('#orderSize', '0.003')
    await b.locator('#postOrder button').click()
    await a.locator('#funds').filter({ hasText: '0.087 harbor.btc' }).waitFor()
    await a
      .locator('#lower .activity')
      .first()
      .filter({ hasText: '288.3 acme.usd' })
      .waitFor()
    assert.equal(await b.locator('#sheet').isVisible(), false)
    console.log(
      'Two accounts filled directly, then crossed a better-priced maker from a single limit order.',
    )
    for (const p of [a, b]) {
      await p.getByRole('link', { name: 'Private', exact: true }).click()
      await privateSetup(p)
    }
    await a.locator('#ticketBox [data-act=sell]').click()
    await a.selectOption('#kind', 'stand')
    await a.fill('#askSize', '0.004')
    await a.fill('#guardValue', '97000')
    await a.fill('#minSize', '0.001')
    await a.locator('#privateOrder button').click()
    await b.locator('#book .asset').waitFor()
    await b.selectOption('#kind', 'market')
    await b.fill('#askSize', '0.01')
    await b.fill('#guardValue', '980')
    await b.fill('#minSize', '0.003')
    await shot(b, 'PrivateQuote')
    await b.locator('#privateOrder button').click()
    await see(b, 'Quote received')
    await shot(b, 'PrivateReview')
    for (const p of [a, b]) await see(p, 'Settled')
    await see(b, 'Selected 0.004')
    await shot(b, 'Private')
    await b.reload()
    await b.waitForSelector('#privateFunds')
    await b.waitForFunction(() =>
      document.querySelector('#network').innerText.includes('1 WebRTC'),
    )
    console.log(
      'Partial private RFQ, both wallet signatures and reload recovery passed.',
    )
    for (const p of [a, b])
      await p.getByRole('link', { name: 'Native ↔ PSI' }).click()
    if (process.env.PIT_BTC_TEST) {
      await click(b, 'Deposit')
      await b.selectOption('#fundToken', '1')
      await b.fill('#fundAmount', '1500')
      await click(b, 'Review deposit')
      await click(b, 'Allow once')
      await b.locator('#sheet').waitFor({ state: 'hidden' })

      for (const cancel of [false, true]) {
        await place(a, '50000', '0.01')
        await b.locator('#book [data-act=take]').waitFor()
        // The signed advertisement is still valid while the seller goes away.
        if (cancel) await a.goto('about:blank')
        if (cancel) await b.locator('#book [data-act=take]').click()
        else {
          await b.locator('#ticketBox [data-act=buy]').click()
          await b.fill('#orderPrice', '50001')
          await b.fill('#orderSize', '0.01')
          await b.locator('#postOrder button').click()
        }
        await b
          .locator('#lower .settlement')
          .nth(cancel ? 1 : 0)
          .waitFor()
        if (!cancel) {
          await see(a, ' / 2 confirmations')
          await shot(a, 'Regtest')
        }
        await b
          .locator('#lower')
          .getByText(cancel ? 'PSI refunded' : 'PSI released', { exact: true })
          .last()
          .waitFor({ timeout: 24000 })
        if (cancel) {
          await open(a, '#btc')
          await a
            .locator('#lower')
            .getByText('PSI refunded', { exact: true })
            .waitFor()
        }
      }
      await shot(b, 'BitcoinSettled')
      console.log(
        'Regtest payout and timelocked return both passed from the market UI.',
      )
    }
    for (const route of [
      '#public',
      '#public/26-86',
      '#private/26-86',
      '#btc',
    ]) {
      await open(a, route)
      await a.waitForTimeout(110)
      for (const width of [320, 375, 430, 570, 768, 850, 1024, 1190, 1400]) {
        await a.setViewportSize({ width, height: 805 })
        const bad = await a.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll(
              'main, .workspace,.level,.price,.live-nav,.field,.primary,.grid,.marketbar,.settlement',
            ),
          ]
            .filter((e) => e.scrollWidth > e.clientWidth + 2)
            .map(
              (e) => e.className + ' ' + e.scrollWidth + '/' + e.clientWidth,
            ),
        )
        assert.deepEqual(bad, [], route + ' ' + width + ' ' + bad)
        if (width === 375 && route === '#public') await shot(a, 'MobileLive')
      }
    }
    assert.deepEqual(errors, [])
    console.log('Responsive layout passed including the long issuer label.')
  } catch (e) {
    console.error(e.message)
    for (const [i, p] of pages.entries()) {
      await shot(p, 'Problem' + i)
      console.log((await p.locator('body').innerText()).slice(-610))
    }
    throw e
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
