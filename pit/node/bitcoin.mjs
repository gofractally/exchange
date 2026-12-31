import { verifyRegtestWork } from '../vendor/native/work.mjs'
// No external RPC endpoint, existing wallet, mainnet mode or real funds.
import { mkdtemp, rm, readFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn, execFile } from 'node:child_process'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
const binary = fileURLToPath(new URL('../engines/pit-proof', import.meta.url))
const fee = 1500
const sats = (x) => Math.round(x * 1e8)
const btc = (x) => Number((x / 1e8).toFixed(8))
function check(ok, message) {
  if (!ok) throw Error(message)
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port
      s.close(() => resolve(p))
    })
  })
}
export async function verify(arg) {
  return new Promise((resolve, reject) => {
    const p = execFile(binary, [], { timeout: 5000 }, (err, out) =>
      err ? reject(Error('Bitcoin proof refused')) : resolve(out.trim()),
    )
    p.stdin.on('error', () => {})
    p.stdin.end(JSON.stringify(arg))
  })
}
const sha = (b) => createHash('sha256').update(b).digest()
function pathFor(txids, index) {
  let ids = txids.map((x) => Buffer.from(x, 'hex').reverse()),
    branch = []
  while (ids.length > 1) {
    if (ids.length % 2 === 1) ids.push(ids.at(-1))
    branch.push(
      Buffer.from(ids[index ^ 1])
        .reverse()
        .toString('hex'),
    )
    const next = []
    for (let i = 0; i < ids.length; i += 2)
      next.push(sha(sha(Buffer.concat([ids[i], ids[i + 1]]))))
    ids = next
    index = Math.floor(index / 2)
  }
  return branch
}
export async function bitcoin(executable) {
  await access(binary)
  const port = await freePort(),
    dir = await mkdtemp(join(tmpdir(), 'pit-btc-regtest-'))
  const daemon = spawn(
    executable,
    [
      '-regtest',
      '-datadir=' + dir,
      '-server=1',
      '-listen=0',
      '-connect=0',
      '-dnsseed=0',
      '-discover=0',
      '-rpcport=' + port,
      '-rpcbind=127.0.0.1',
      '-rpcallowip=127.0.0.1',
      '-acceptnonstdtxn=0',
      '-txindex=1',
      '-fallbackfee=0.0002',
      '-printtoconsole=0',
    ],
    { stdio: 'ignore' },
  )
  const stopped = new Promise((resolve) => {
    daemon.on('exit', resolve)
    daemon.on('error', resolve)
  })
  let auth,
    closed = false
  async function rpc(wallet, method, ...params) {
    const url =
      'http://127.0.0.1:' +
      port +
      (wallet ? '/wallet/' + encodeURIComponent(wallet) : '/')
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: auth, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(12000),
    })
    const out = await res.json()
    if (out.error) throw Error(method + ': ' + out.error.message)
    return out.result
  }
  const call = (...args) => rpc(null, ...args)
  async function close() {
    if (closed) return
    closed = true
    daemon.kill('SIGTERM')
    await stopped
    await rm(dir, { recursive: true, force: true })
  }
  try {
    let network
    for (let i = 0; i < 150; i++) {
      try {
        const cookie = await readFile(join(dir, 'regtest', '.cookie'), 'utf8')
        auth = 'Basic ' + Buffer.from(cookie.trim()).toString('base64')
        network = await call('getblockchaininfo')
        if (network) break
      } catch {
        if (daemon.exitCode !== null) break
        await sleep(100)
      }
    }
    check(network?.chain === 'regtest', 'Could not start isolated regtest')
    await call('createwallet', 'miner')
    const address = (wallet) => rpc(wallet, 'getnewaddress', '', 'bech32')
    const reward = await address('miner')
    const mine = (n) => call('generatetoaddress', n, reward)
    await mine(105)
    const wallets = new Set()
    async function account(who) {
      const name = 'trader-' + who
      if (!wallets.has(name)) {
        await call('createwallet', name)
        wallets.add(name)
      }
      return name
    }
    const sign = async (wallet, raw) => {
      const tx = await rpc(wallet, 'signrawtransactionwithwallet', raw)
      check(tx.complete, 'Bitcoin signature missing')
      return tx.hex
    }
    const height = () => call('getblockcount')
    async function prepare({ seller, buyer, amount }) {
      check(
        Number.isSafeInteger(amount) &&
          amount >= 10000 &&
          amount <= 100000000 &&
          seller !== buyer,
        'Regtest range is 0.0001 to 1 BTC',
      )
      const from = await account(seller),
        to = await account(buyer)
      // Faucet creates a dedicated seller UTXO. Each new trade gets a fresh output.
      const source = await address(from),
        refundAddress = await address(from),
        destination = await address(to)
      const value = amount + fee
      const txid = await rpc('miner', 'sendtoaddress', source, btc(value))
      await mine(1)
      const funding = await call('getrawtransaction', txid, true)
      const vout = funding.vout.find(
        (v) => v.scriptPubKey.address === source && sats(v.value) === value,
      )?.n
      check(vout != null, 'Missing test output')
      const anchor = txid + ':' + vout
      const prev = await call('gettxout', txid, vout)
      const unsigned = await call(
        'createrawtransaction',
        [{ txid, vout, sequence: 4294967295 }],
        { [destination]: btc(amount) },
        0,
        false,
      )
      const paymentTx = await call('decoderawtransaction', unsigned)
      const payment = paymentTx.txid
      check(
        paymentTx.vout.length === 1 &&
          paymentTx.vout[0].scriptPubKey.address === destination &&
          sats(paymentTx.vout[0].value) === amount,
        'Wrong buyer output',
      )
      const locktime = (await height()) + 6
      const raw = await sign(
        from,
        await call(
          'createrawtransaction',
          [{ txid, vout, sequence: 4294967294 }],
          { [refundAddress]: btc(amount) },
          locktime,
          false,
        ),
      )
      const checkRefund = {
        op: 'refund',
        raw,
        anchor,
        value,
        script: prev.scriptPubKey.hex,
        refund: (await call('validateaddress', refundAddress)).scriptPubKey,
        height: locktime,
        fee,
      }
      check(
        (await verify(checkRefund)) === 'valid',
        'Invalid pre-signed refund',
      )
      const early = (await call('testmempoolaccept', [raw]))[0]
      check(
        !early.allowed && early['reject-reason'] === 'non-final',
        'Expected delayed cancellation: ' + JSON.stringify(early),
      )
      return {
        anchor,
        payment,
        destination,
        locktime,
        fee,
        amount,
        refund: raw,
        checkRefund,
        unsigned,
        from,
        seller,
        buyer,
      }
    }
    async function ready(plan) {
      const utxo = await call('gettxout', ...split(plan.anchor))
      check(
        utxo &&
          sats(utxo.value) === plan.amount + fee &&
          utxo.scriptPubKey.hex === plan.checkRefund.script &&
          utxo.confirmations > 0 &&
          (await height()) + 4 <= plan.locktime,
        'Recovery window or funding changed. No PSI locked.',
      )
    }
    async function broadcast(plan, cancel) {
      if (cancel)
        check(
          (await height()) >= plan.locktime,
          'Cancellation is still timelocked',
        )
      const id = cancel
        ? (await call('decoderawtransaction', plan.refund)).txid
        : plan.payment
      if (!(await call('gettxout', ...split(plan.anchor)))) {
        const known = await call('getrawtransaction', id, true).catch(
          () => null,
        )
        check(known?.txid === id, 'Bitcoin input already spent')
      } else {
        const raw = cancel ? plan.refund : await sign(plan.from, plan.unsigned)
        check(
          (await call('decoderawtransaction', raw)).txid === id,
          'Payment transaction changed',
        )
        await call('sendrawtransaction', raw)
      }
      return id
    }
    function split(anchor) {
      const [id, n] = anchor.split(':')
      return [id, Number(n)]
    }
    async function evidence(plan, id) {
      const info = await call('getrawtransaction', id, true)
      check(info.confirmations >= 2, 'Waiting for two regtest confirmations')
      const block = await call('getblock', info.blockhash, 1)
      check(
        block.confirmations >= 2 &&
          block.hash === (await call('getblockhash', block.height)),
        'Block outside selected chain',
      )
      const index = block.tx.indexOf(id)
      check(index >= 0, 'Transaction missing from block')
      const proof = {
        op: 'prove',
        anchor: plan.anchor,
        payment: plan.payment,
        raw: info.hex,
        block: block.hash,
        header: await call('getblockheader', block.hash, false),
        path: pathFor(block.tx, index),
        index,
      }
      verifyRegtestWork('btc', proof.header, proof.block)
      const childId = await call('getblockhash', block.height + 1)
      const child = await call('getblockheader', childId, false)
      verifyRegtestWork('btc', child, childId)
      check(
        Buffer.from(child, 'hex').subarray(4, 36).reverse().toString('hex') ===
          block.hash,
        'Wrong Bitcoin successor',
      )
      const result = await verify(proof)
      check(
        block.hash === (await call('getblockhash', block.height)),
        'Bitcoin chain changed',
      )
      return { result, proof }
    }
    return { prepare, ready, broadcast, evidence, height, mine, close }
  } catch (e) {
    await close()
    throw e
  }
}
