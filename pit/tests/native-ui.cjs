const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const base = process.env.PIT_URL || 'http://127.0.0.1:4180'
fs.mkdirSync('screens', { recursive: true })
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const errors = [],
    pages = []
  async function user() {
    const p = await browser.newPage({ viewport: { width: 1300, height: 900 } })
    p.setDefaultTimeout(6500)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await p.goto(base + '/')
    await p.waitForSelector('.pair')
    pages.push(p)
    return p
  }
  const go = (p, route) => p.goto(base + '/#' + route)
  const act = (p, id) => p.locator('[data-wallet=' + id + ']').click()
  const shot = (p, n) => p.screenshot({ path: 'screens/' + n + '.png' })
  const confirm = async (p, id) => {
    await act(p, id)
    await p
      .locator('#walletStatus')
      .filter({ hasText: 'Confirmed on' })
      .waitFor()
  }
  try {
    const a = await user(),
      b = await user()
    for (const c of ['doge', 'ltc', 'bch']) {
      for (const p of [a, b]) {
        await go(p, 'wallet/' + c)
        await p.waitForSelector('#balance')
      }
      await confirm(a, 'faucet')
      await act(b, 'receive')
      const address = await b.locator('#walletAddress').innerText()
      if (c === 'bch') await shot(b, 'ReceiveBCH')
      await act(a, 'send')
      await a.fill('#recipient', address)
      await a.fill('#sendValue', '0.1')
      await confirm(a, 'submit')
      await act(a, 'deposit')
      await a.fill('#sendValue', '0.5')
      await confirm(a, 'submit')
      await act(a, 'withdraw')
      await a.fill('#sendValue', '0.2')
      await confirm(a, 'submit')
      await shot(a, 'Wallet-' + c)
      await act(a, 'withdraw')
      await act(a, 'all')
      await confirm(a, 'submit')
      if (c === 'ltc') {
        await act(a, 'settings')
        await a.fill('#password', 'disposable-test-only')
        await act(a, 'encrypt')
        await a.waitForFunction(
          () => document.querySelector('#backup')?.value.length > 20,
        )
        await a.fill('#password', 'disposable-test-only')
        await act(a, 'import')
        await a.waitForSelector('#balance')
      }
      await act(b, 'overview')
      await act(b, 'refresh')
      await b
        .locator('#balance')
        .filter({ hasText: '0.1 ' + c.toUpperCase() })
        .waitFor()
      for (const p of [a, b]) {
        await go(p, c)
        await p.waitForSelector('#postOrder')
      }
      if (c === 'doge') {
        await b.getByRole('button', { name: 'Deposit', exact: true }).click()
        await b.check('#read')
        await b.check('#write')
        await b.getByText('Continue', { exact: true }).click()
        await b.selectOption('#fundToken', '1')
        await b.fill('#fundAmount', '1500')
        await b.getByText('Review deposit', { exact: true }).click()
        await b.getByText('Allow once', { exact: true }).click()
        await b.locator('#sheet').waitFor({ state: 'hidden' })
      }
      await a.fill('#orderSize', '0.1')
      await a.locator('#postOrder button').click()
      await b.waitForSelector('[data-act=take]')
      assert.equal(await b.locator('#progress').innerText(), '')
      await shot(b, 'Book-' + c)
      await b.locator('[data-act=take]').click()
      await b
        .locator('#lower .settlement')
        .getByText('PSI released', { exact: true })
        .waitFor({ timeout: 17500 })
      if (c === 'bch') {
        await a.waitForFunction(() =>
          document.querySelector('#lower').innerText.includes('PSI released'),
        )
        await a.fill('#orderSize', '0.05')
        await a.locator('#postOrder button').click()
        await b.waitForSelector('[data-act=take]')
        await b.route('**/api', async (r) => {
          if (r.request().postDataJSON().op === 'fill')
            await a.goto('about:blank')
          await r.continue()
        })
        await b.locator('[data-act=take]').click()
        await b
          .locator('#lower .settlement')
          .getByText('PSI refunded', { exact: true })
          .waitFor({ timeout: 24000 })
        await b.unroute('**/api')
        console.log(
          'Buyer recovered PSI after the BCH wallet disconnected between preparation and lock.',
        )
      }
      await go(b, 'wallet/' + c)
      await b
        .locator('#balance')
        .filter({ hasText: '0.2 ' + c.toUpperCase() })
        .waitFor()
      await act(b, 'relay')
      await shot(b, 'Relay-' + c)
      await b.setViewportSize({ width: 365, height: 844 })
      assert.equal(
        await b.evaluate(
          () =>
            document.documentElement.scrollWidth > innerWidth ||
            document.querySelector('#native-wallet').scrollWidth >
              innerWidth + 1,
        ),
        false,
      )
      await b.setViewportSize({ width: 1300, height: 900 })
      console.log(
        c,
        'two browser wallets, receive, send, deposit, withdrawal, live Pit payment, history and relay passed',
      )
    }
    assert.deepEqual(errors, [])
  } catch (e) {
    console.error(errors.slice(-3))
    for (const [i, p] of pages.entries()) {
      console.log((await p.innerText('body')).slice(0, 770))
      await shot(p, 'NativeProblem' + i)
    }
    throw e
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
