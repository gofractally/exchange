// Local full-node regtests. Only these pinned daemon binaries enter the container.
// The driver uses stdin/stdout. No ports, external peers, datadirs or wallets.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const binaries = {
  dogecoind: '085ea3900e7e6f494bbf0e7aeafb7f2de8842cd4d6f91936845268cf6b63b1e9',
  litecoind: 'b590aad5391fe6f8737588cd6b8a9c60302caa00a2d15d06a5353237c8e3de63',
  bitcoind: '2b3b5ff7fe46b57ff8ab3c6519e1625cb91fa081fb6ee00ff353e9ea8721f27c',
}
export const genesis = {
  doge: '3d2160a3b5dc4a9d62e7e66a295f70313ac808440ef7400d6c0772171ce973a5',
  ltc: '530827f38f93b43ed12af0b3ad25a288dc02ed74d6d7857862df51fc56c416f9',
  bch: '0f9188f13cb7b2c71f2a335e3a4fc328bf5beb436012afca590b1a11466e2206',
}
export async function isolatedNodes(dir) {
  dir = resolve(dir)
  for (const [bin, digest] of Object.entries(binaries)) {
    if (
      createHash('sha256')
        .update(await readFile(resolve(dir, bin)))
        .digest('hex') !== digest
    )
      throw Error('Unexpected regtest binary ' + bin)
  }
  const driver = fileURLToPath(new URL('./driver.py', import.meta.url))
  const child = spawn(
    'docker',
    [
      'run',
      '--platform',
      'linux/arm64',
      '--pull',
      'never',
      '--rm',
      '-i',
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--tmpfs',
      '/tmp:rw,nosuid,nodev,size=512m',
      '--mount',
      'type=bind,src=' + dir + ',dst=/coins,readonly',
      '--mount',
      'type=bind,src=' + driver + ',dst=/driver.py,readonly',
      'pit-coins:1',
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  const queue = []
  let done = false
  function stop() {
    done = true
    for (const item of queue.splice(0)) item.reject(Error('Regtest offline'))
  }
  const ended = new Promise((resolve) => {
    child.once('close', () => {
      stop()
      resolve()
    })
  })
  child.once('error', stop)
  child.stdin.on('error', stop)
  createInterface({ input: child.stdout }).on('line', (line) => {
    const q = queue.shift()
    if (!q) return
    try {
      const reply = JSON.parse(line)
      if (reply.error) throw Error(reply.error)
      q.resolve(reply.ready || reply.result)
    } catch (e) {
      q.reject(e)
    }
  })
  function rpc(coin, method, ...args) {
    return new Promise((resolve, reject) => {
      if (done || queue.length >= 200) throw Error('Regtest busy or offline')
      queue.push({ resolve, reject })
      if (coin) child.stdin.write(JSON.stringify({ coin, method, args }) + '\n')
    })
  }
  async function close() {
    child.stdin.end()
    await ended
  }
  try {
    await rpc()
    for (const [coin, hash] of Object.entries(genesis)) {
      if ((await rpc(coin, 'getblockhash', 0)) !== hash)
        throw Error('Unexpected genesis')
      if (coin === 'ltc') await rpc(coin, 'createwallet', 'test')
      const miner = await rpc(coin, 'getnewaddress')
      await rpc(coin, 'generatetoaddress', coin === 'doge' ? 260 : 110, miner)
    }
    return { rpc, close }
  } catch (e) {
    await close()
    throw e
  }
}
