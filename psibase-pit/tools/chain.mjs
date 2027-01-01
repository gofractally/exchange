// Run only against the isolated pitnet.localhost fixture with Pit deployed.
// Creates two disposable actors and mints two new, unrelated development assets.
import { spawnSync, execFileSync } from 'node:child_process'
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const socket = process.env.PIT_TEST_SOCKET
assert(
  socket?.startsWith('/'),
  'set PIT_TEST_SOCKET to the development node Unix socket',
)
const path = mkdtempSync(join(tmpdir(), 'pit-test-'))
const api = ['-a', 'http://pitnet.localhost/', '--proxy', 'unix:' + socket]
const get = (p) =>
  execFileSync('curl', [
    '-fsS',
    '--unix-socket',
    socket,
    'http://pit.pitnet.localhost/' + p,
  ])
const key = (a) => join(path, a + '.pem')
const child = (a) => a + '+2'
function push(sender, actions, reason) {
  const input = JSON.stringify(
    actions.map(([service, method, data]) => ({
      sender,
      service,
      method,
      data,
    })),
    (_, n) => (typeof n === 'bigint' ? n.toString() : n),
  )
  const r = spawnSync(
    'psibase',
    ['push', '--trace', 'json', '-s', key(sender), '-', ...api],
    { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 },
  )
  const out = r.stdout + '\n' + r.stderr
  if (reason) {
    assert(r.status !== 0 && reason.test(out), out.slice(-450))
    console.log('refused', reason.source)
    return
  }
  assert.equal(r.status, 0, out.slice(-450))
  const log = JSON.parse(r.stdout.trim().replace(/\s*Ok$/, ''))
  const calls = []
  function walk(item) {
    if (
      item == null ||
      typeof item !== 'object' ||
      (Array.isArray(item) && typeof item[0] === 'number')
    )
      return
    if (item.action && 'retval' in item)
      calls.push({ ...item.action, result: item.retval })
    for (const sub of Object.values(item)) walk(sub)
  }
  walk(log)
  return calls
}
function desk(user, family = 0, end = 0) {
  const b = get('desk/' + child(user) + '/' + family + '/' + end)
  assert.equal(b.length, 55)
  assert.equal(b[0], 54)
  return {
    chain: b.subarray(1, 33).toString('hex'),
    now: b.readUInt32LE(33),
    id: b.readBigUInt64LE(37),
    auth: b.readBigUInt64LE(45),
    mode: b[53],
    used: b[54],
  }
}
const addr = (a) => ({ trustee: a, beneficiary: a, kind: 0, tag: '0' })
const suffix = randomBytes(3).toString('hex')
const a = 'pa' + suffix,
  b = 'pb' + suffix
const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
})
const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('hex')
function create(user) {
  execFileSync('psibase', ['key', 'generate', '-o', key(user)])
  execFileSync('psibase', ['create', user, '-k', key(user), ...api])
  // On the throwaway Psinet fixture the test producer sponsors these newly
  // created actors. A stock no-billing test chain leaves this setting unset.
  if (process.env.PIT_TEST_FUEL) {
    const id = Number(process.env.PIT_TEST_FUEL)
    assert(Number.isInteger(id) && id > 0)
    const data = {
      token_id: id,
      amount: { value: '10000000' },
      from: addr('prod'),
      to: { trustee: 'fuel', beneficiary: user, kind: 31, tag: '0' },
      flags: 0,
      terms: 0,
      data: '',
      memo: 'development test fuel',
    }
    execFileSync('psibase', ['push', '-', ...api], {
      input: JSON.stringify([
        { sender: 'prod', service: 'tokens', method: 'transfer', data },
      ]),
    })
  }
  const calls = push(user, [
    [
      'accounts',
      'newAccount',
      { name: child(user), authService: 'pit', mode: 'requireNew' },
    ],
    ['tokens', 'create', { precision: 4, max_issued: { value: '10000000' } }],
  ])
  const token = calls.find(
    (c) => c.service === 'tokens' && c.method === 'create',
  ).result
  assert(token > 0)
  return token
}
const fund = (user, token_id) => [
  'tokens',
  'transfer',
  {
    token_id,
    amount: { value: '1000000' },
    from: addr(user),
    to: addr(child(user)),
    flags: 0,
    terms: 0,
    data: '',
    memo: '',
  },
]
const configure = (user, assets) => [
  'pit',
  'configure',
  { child: child(user), key: pub, assets },
]
try {
  const sell = create(a),
    buy = create(b)
  for (const [user, token_id] of [
    [a, sell],
    [b, buy],
  ]) {
    push(user, [
      configure(user, [sell, buy]),
      ['tokens', 'mint', { token_id, amount: { value: '3000000' }, memo: '' }],
      fund(user, token_id),
    ])
  }
  const m = desk(a),
    t = desk(b)
  assert.equal(m.mode, 4)
  function order(change = {}) {
    const now = desk(a).now
    const offer = {
      chain: m.chain,
      maker: child(a),
      auth: m.auth,
      taker: child(b),
      family: randomBytes(8).readBigUInt64LE(),
      end: now + 250,
      issued: now - 1,
      until: now + 14,
      sell,
      buy,
      give: 500n,
      want: 751n,
      minimum: 50n,
      ...change,
    }
    // Independent fixed PSSZ reference vector, checked against the Rust verifier.
    const bytes = Buffer.alloc(109)
    bytes[0] = 108
    Buffer.from(offer.chain, 'hex').copy(bytes, 1)
    let index = 33
    for (const n of [m.id, offer.auth, offer.taker ? t.id : 0n, offer.family])
      index = bytes.writeBigUInt64LE(n, index)
    for (const n of [offer.end, offer.issued, offer.until, sell, buy])
      index = bytes.writeUInt32LE(n, index)
    for (const n of [offer.give, offer.want, offer.minimum])
      index = bytes.writeBigUInt64LE(n, index)
    let proof
    do
      proof = sign(
        'sha256',
        Buffer.concat([Buffer.from('psibase/pit/offer/v1\0'), bytes]),
        { key: privateKey, dsaEncoding: 'ieee-p1363' },
      )
    while (proof[32] >= 127)
    return {
      offer,
      child: child(b),
      amount: 250n,
      payment: 376n,
      signature: proof.toString('hex'),
    }
  }
  const fill = (data, reason) => push(b, [['pit', 'fill', data]], reason)
  const start = order()
  fill({ ...start, payment: 375n }, /incorrect price/)
  fill({ ...start, amount: 49n }, /invalid quantity/)
  fill(
    { ...start, offer: { ...start.offer, minimum: 51n } },
    /signature invalid|invalid signature/i,
  )
  fill(order({ taker: '' }), /invalid quantity/)
  fill(order({ chain: '00'.repeat(32) }), /wrong network/)
  fill(order({ issued: m.now - 50, until: m.now - 40 }), /expired/)
  push(
    b,
    [['pit', 'withdraw', { child: child(a), token: sell, amount: 1 }]],
    /parent only/,
  )
  const large = {
    ...order({ give: 2000000n, want: 1000n }),
    amount: 2000000n,
    payment: 1000n,
  }
  fill(large, /insufficient|balance|overdraw|enough|funds/i)
  assert.equal(desk(a, large.offer.family, large.offer.end).used, 0)
  const trace = fill({ ...large, amount: 1000n, payment: 1n })
  const balances = trace
    .filter((c) => c.method === 'getBalance' && c.service === 'tokens')
    .map((c) => Number(c.result.value))
  assert.deepEqual(balances, [1000000, 1000000, 0, 0, 999999, 999000, 1, 1000])
  assert.equal(
    trace.filter((c) => c.service === 'tokens' && c.method === 'transfer')
      .length,
    2,
  )
  assert.equal(
    trace.filter((c) => c.service === 'verify-r1' && c.method === 'verifySys')
      .length,
    1,
  )
  console.log(
    'atomic rollback, same-family retry, 2 exact transfers and signature verified',
  )
  const partial = order()
  fill(partial)
  assert.equal(desk(a, partial.offer.family, partial.offer.end).used, 1)
  fill(partial, /already filled/)
  fill(
    order({ family: partial.offer.family, end: partial.offer.end }),
    /already filled/,
  )
  const full = order({ taker: '', minimum: 500n })
  fill({ ...full, amount: 500n, payment: 751n })
  const stale = order()
  push(a, [['pit', 'revoke', { child: child(a) }]])
  assert.equal(desk(a).auth, m.auth + 1n)
  push(a, [configure(a, [sell, buy])])
  fill(stale, /stale policy/)
  push(a, [['pit', 'withdraw', { child: child(a), token: sell, amount: 3n }]])
  console.log(
    'PASS public, directed, replay protection, revocation and withdrawal',
  )
} finally {
  rmSync(path, { recursive: true, force: true })
}
