// Accept two disposable Playwright Pages from the local Psinet fixture.
// Each must have enabled a child and explicitly permitted the other account
// in Home. The test spends 100 and 175 atoms respectively on the test chain.
import assert from 'node:assert/strict'

const origin = 'https://home.pitnet.localhost:9173'
const pit = 'https://pit.pitnet.localhost:9173'

async function open(page) {
  assert.equal(new URL(page.url()).origin, origin)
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

export async function checkTrade(seller, buyer) {
  assert.notEqual(seller.context(), buyer.context())
  const [s, b] = await Promise.all([open(seller), open(buyer)])
  assert.notEqual(s.account, b.account)
  const within = { timeout: 15000 }
  const a = s.field,
    z = b.field
  await a('person').fill(b.account)
  await a('join').getByRole('button').click()
  await z('peers')
    .getByRole('button', { name: 'Connect with ' + s.account, exact: true })
    .click(within)
  for (const f of [a, z])
    await f('count').filter({ hasText: '1 peer' }).waitFor(within)

  try {
    await a('sell').click()
    await a('buys').click()
    await a('qty').fill('100')
    await a('limit').fill('174')
    await a('start').click()
    await z('mode').selectOption('make')
    await z('qty').fill('100')
    await z('limit').fill('173')
    await z('start').click()
    await a('rows').filter({ hasText: '1.73' }).waitFor(within)
    assert.match(
      await a('progress').innerText(),
      /Waiting for a matching price/,
    )
    await z('cancel').click()
    await z('limit').fill('175')
    await z('start').click()
    await a('progress')
      .filter({ hasText: 'Submitted' })
      .waitFor({ timeout: 25000 })
    await z('progress')
      .filter({ hasText: 'Offer filled on chain.' })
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
