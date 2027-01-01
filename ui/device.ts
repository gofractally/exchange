import { bytes } from './peer'
type Seat = {
  child: string
  auth: string
  mode: number
  chain: Uint8Array
  used: boolean
}
type Call = (m: string, args?: any) => Promise<any>
const alg = { name: 'ECDSA', hash: 'SHA-256' }
const ec = { name: 'ECDSA', namedCurve: 'P-256' }
const empty = new Uint8Array()
function join(...parts: Uint8Array[]) {
  const v = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    v.set(p, at)
    at += p.length
  }
  return v
}
const tag = (s: string) => new TextEncoder().encode(s + '\0')
function store() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('pit-quote-keys', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('seats')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}
function id(s: Seat) {
  return Array.from(s.chain).join('.') + '/' + s.child + '/' + s.auth
}
async function keys(s: Seat, create: boolean) {
  const db = await store()
  try {
    const read = () =>
      new Promise<CryptoKeyPair | undefined>((resolve, reject) => {
        const req = db.transaction('seats').objectStore('seats').get(id(s))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    let pair = await read()
    if (!pair && create) {
      const made = await crypto.subtle.generateKey(ec, false, [
        'sign',
        'verify',
      ])
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('seats', 'readwrite')
        tx.objectStore('seats').add(made, id(s))
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
      })
      pair = await read()
    }
    if (!pair)
      throw Error(
        'This browser does not have this child’s key. Use the original browser or revoke and re-enable.',
      )
    return pair
  } finally {
    db.close()
  }
}
async function published(name: string) {
  if (!/^[a-z][a-z0-9-]{0,23}\+[1-9]\d{0,2}$/.test(name))
    throw Error('Invalid child')
  const res = await fetch('/quote-key/' + name, { cache: 'no-store' })
  if (!res.ok) throw Error('Device key is not registered')
  const b = new Uint8Array(await res.arrayBuffer())
  if (b.length !== 91) throw Error('Invalid public key')
  return b
}
async function local(s: Seat, user: string) {
  const pair = await keys(s, false)
  const expected = await published(user + '+' + (BigInt(s.child) & 255n))
  const pub = new Uint8Array(
    await crypto.subtle.exportKey('spki', pair.publicKey),
  )
  if (!pub.every((v, i) => expected[i] === v))
    throw Error('Device key changed. Check the account.')
  return pair.privateKey
}
async function sign(key: CryptoKey, data: Uint8Array) {
  for (let i = 0; i < 32; i++) {
    const p = new Uint8Array(await crypto.subtle.sign(alg, key, data))
    // The chain requires low-S. Resample randomized WebCrypto signatures
    // until the first byte guarantees the scalar is in the accepted half.
    if (p.length === 64 && p[32] < 127) return p
  }
  throw Error('Could not obtain a canonical device signature')
}
async function verify(author: string, proof: Uint8Array, body: Uint8Array) {
  const pub = await crypto.subtle.importKey(
    'spki',
    await published(author),
    ec,
    false,
    ['verify'],
  )
  if (!(await crypto.subtle.verify(alg, pub, proof, body)))
    throw Error('Device signature did not verify')
}
export function signedCalls(
  raw: Call,
  seat: () => Seat | undefined,
  user: string,
  read: (n: string, family?: string, end?: number) => Promise<Seat>,
): Call {
  const issue = async (offer: any) =>
    join(
      tag('psibase/pit/offer/v1'),
      bytes(await raw('offer_payload', { offer })),
    )
  async function inspect(args: any) {
    const { offer, proof } = await raw('inspect', {
      author: args.author,
      packet: args.packet,
    })
    const receipt = bytes(proof)
    const name = args.author + '+' + (BigInt(offer.maker) & 255n)
    const remote = await read(name, String(offer.family), offer.end)
    if (remote.used) throw Error('Offer already filled')
    if (
      String(offer.auth) !== remote.auth ||
      String(offer.maker) !== remote.child
    )
      throw Error('Stale maker authorization')
    if (receipt.length === 64 && remote.mode === 4)
      await verify(name, receipt, await issue(offer))
    else if (receipt.length !== 68 || remote.mode !== 3)
      throw Error('Wrong signature type for account')
    return offer
  }
  return async (m, args = {}) => {
    const s = seat()
    if (m === 'enable' && s) {
      const useDevice = s.mode === 4 || (s.mode !== 3 && args.device)
      const { device, ...rest } = args
      const key = useDevice
        ? new Uint8Array(
            await crypto.subtle.exportKey(
              'spki',
              (await keys(s, s.mode !== 4)).publicKey,
            ),
          )
        : empty
      return raw(m, { ...rest, key })
    }
    if (m === 'quote') {
      if (!s || ![3, 4].includes(s.mode))
        throw Error('Enable trading to publish offers.')
      const proof =
        s.mode === 4
          ? await sign(await local(s, user), await issue(args.offer))
          : empty
      return raw(m, { ...args, proof })
    }
    if (m === 'inspect') return inspect(args)
    if (m === 'fill') {
      const { beforeSubmit, ...payload } = args
      const offer = await inspect(payload)
      if (beforeSubmit && !beforeSubmit(offer)) return
      return raw(m, payload)
    }
    return raw(m, args)
  }
}
