import { markets, digits } from './ledger.js'

export const slug = (m) => (m ? 'pit-' + m.id : 'pit-lobby')
export const frameSize = 177
const magic = 0x50495402
const encoder = new TextEncoder()
const digest = async (bytes) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
const domain = 'pit/sandbox/v2/'
const seed = () => digest(encoder.encode(domain + 'work'))
const scheme = { name: 'ECDSA', hash: 'SHA-256' }
const curve = { name: 'ECDSA', namedCurve: 'P-256' }
const positive = (n) => n > 0 && Number.isSafeInteger(n)

export function decode(buf, now) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength !== frameSize) return
  const v = new DataView(buf)
  const wireId = v.getUint32(4),
    rev = v.getUint32(8),
    until = Number(v.getBigUint64(12))
  const side = v.getUint8(20),
    flip = v.getUint8(21)
  const amount = Number(v.getBigUint64(24)),
    raw = Number(v.getBigUint64(32))
  const m = markets.find((m) => m.wireId === wireId)
  if (
    !m ||
    v.getUint32(0) !== magic ||
    !rev ||
    until <= now ||
    until > now + 15000 ||
    side > 2 ||
    flip > 1 ||
    v.getUint16(22) !== 0
  )
    return
  if (side ? !positive(amount) || !positive(raw) : raw || amount) return
  return {
    id: m.id,
    rev,
    until,
    side: ['cancel', 'buy', 'sell'][side],
    flip: !!flip,
    amount,
    price: raw / 10 ** digits(m, flip),
  }
}
async function ticket(bytes, effort, marketId) {
  const scope = await digest(encoder.encode(domain + marketId))
  const challenge = await digest(bytes.slice(0, 105))
  const owner =
    new DataView((await digest(bytes.slice(40, 105))).buffer).getBigUint64(0) ||
    1n
  return {
    scope,
    challenge,
    owner,
    program: new Uint8Array(),
    seed: await seed(),
    difficulty: 8,
    effort,
  }
}
export async function signer() {
  const key = await crypto.subtle.generateKey(curve, false, ['sign', 'verify'])
  const raw = new Uint8Array(
    await crypto.subtle.exportKey('raw', key.publicKey),
  )
  return {
    raw,
    async pack(order, work, effort = 64) {
      const bytes = new Uint8Array(frameSize),
        v = new DataView(bytes.buffer)
      const m = markets.find((m) => m.id === order.id)
      v.setUint32(0, magic)
      v.setUint32(4, m.wireId)
      v.setUint32(8, order.rev)
      v.setBigUint64(12, BigInt(order.until))
      v.setUint8(20, ['cancel', 'buy', 'sell'].indexOf(order.side))
      v.setUint8(21, +order.flip)
      v.setBigUint64(24, BigInt(order.amount))
      v.setBigUint64(
        32,
        BigInt(Math.round(order.price * 10 ** digits(m, order.flip))),
      )
      bytes.set(raw, 40)
      if (!decode(bytes.buffer, Date.now()))
        throw Error('Expired or invalid advertisement.')
      const proof = await work(await ticket(bytes, effort, m.id))
      v.setBigUint64(105, proof.nonce)
      bytes.set(
        new Uint8Array(
          await crypto.subtle.sign(scheme, key.privateKey, bytes.slice(0, 113)),
        ),
        113,
      )
      return bytes.buffer
    },
  }
}
export async function verify(buf, work, effort = 64, now = Date.now()) {
  const item = decode(buf, now)
  if (!item) return
  const bytes = new Uint8Array(buf)
  const proof = await work(
    await ticket(bytes, effort, item.id),
    new DataView(buf).getBigUint64(105),
  )
  if (!proof) return
  const key = await crypto.subtle.importKey(
    'raw',
    bytes.slice(40, 105),
    curve,
    false,
    ['verify'],
  )
  if (
    !(await crypto.subtle.verify(
      scheme,
      key,
      bytes.slice(113),
      bytes.slice(0, 113),
    ))
  )
    return
  return {
    ...item,
    who: Array.from((await digest(bytes.slice(40, 105))).slice(0, 16), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join(''),
  }
}

// Times are monotone milliseconds except for wire expiry (chain time in a live deployment).
export class Scheduler {
  authors = new Map()
  ready = new Map()
  next = 0
  effort(who, now) {
    const a = this.authors.get(who)
    return (
      64 *
      2 ** (a ? Math.max(0, a.penalty - Math.floor((now - a.last) / 1000)) : 0)
    )
  }
  clean(now) {
    for (const [id, a] of this.authors)
      if (a.last + 30000 <= now) {
        this.authors.delete(id)
        this.ready.delete(id)
      }
  }
  push(item, now) {
    const { who, id, rev } = item
    let a = this.authors.get(who)
    if (!a) {
      if (this.authors.size >= 1024) return false
      a = {
        seq: new Map(),
        pending: new Map(),
        next: 0,
        last: now - 1000,
        penalty: 0,
      }
      this.authors.set(who, a)
    }
    if (rev <= (a.seq.get(id) || 0)) return false
    a.penalty = Math.min(
      6,
      Math.log2(this.effort(who, now) / 64) + (now - a.last < 1000 ? 1 : 0),
    )
    a.last = now
    a.seq.set(id, rev)
    a.pending.set(id, item)
    this.ready.set(who, a)
    return true
  }
  take(now, wall) {
    if (now < this.next) return
    for (const [who, a] of this.ready) {
      if (a.next > now) continue
      this.ready.delete(who)
      for (const [id, item] of a.pending) {
        a.pending.delete(id)
        if (item.until <= wall) continue
        if (a.pending.size) this.ready.set(who, a)
        a.next = now + 1000
        this.next = now + 10
        return item
      }
    }
  }
}

export function miner() {
  let worker,
    seq = 0
  const pending = new Map()
  function close() {
    worker?.terminate()
    worker = null
    for (const p of [...pending.values()])
      p({ error: 'Room worker unavailable.' })
  }
  function run(quote, nonce) {
    if (!worker) {
      worker = new Worker('/room-miner.js', { type: 'module' })
      worker.onmessage = ({ data }) => pending.get(data.id)?.(data)
      worker.onerror = close
    }
    const id = ++seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        worker?.postMessage({ id, cancel: true })
        pending.get(id)?.({ error: 'Work expired.' })
      }, 4000)
      pending.set(id, ({ error, proof }) => {
        clearTimeout(timer)
        pending.delete(id)
        if (error) reject(Error(error))
        else resolve(proof)
      })
      worker.postMessage({ id, quote, nonce })
    })
  }
  return { run, close }
}
