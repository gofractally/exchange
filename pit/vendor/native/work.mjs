// Fixed-difficulty, standalone headers from the isolated regtests only.
// An ID and a proof digest are distinct on scrypt networks.
import { createHash, scryptSync } from 'node:crypto'

const sha = (data) => createHash('sha256').update(data).digest()
const display = (data) => Buffer.from(data).reverse().toString('hex')
const bits = 0x207fffff
const target = 0x7fffffn << (8n * (32n - 3n))
export function verifyRegtestWork(coin, header, expectedId) {
  if (!['btc', 'bch', 'ltc', 'doge'].includes(coin))
    throw Error('Unknown work network')
  if (typeof header !== 'string' || !/^[a-f0-9]{160}$/.test(header))
    throw Error('Expected one 80-byte regtest header')
  const raw = Buffer.from(header, 'hex')
  if (coin === 'doge' && raw.readUInt32LE(0) & 0x100)
    throw Error('AuxPoW requires a parent proof')
  if (raw.readUInt32LE(72) !== bits) throw Error('Unexpected regtest target')
  const id = display(sha(sha(raw)))
  if (expectedId !== id) throw Error('Wrong header ID')
  const scrypt = coin === 'ltc' || coin === 'doge'
  const digest = scrypt
    ? display(scryptSync(raw, raw, 32, { N: 1024, r: 1, p: 1 }))
    : id
  if (BigInt('0x' + digest) > target) throw Error('Insufficient proof of work')
  return { algorithm: scrypt ? 'scrypt-1024-1-1' : 'sha256d', digest }
}
