import { bytes } from './peer'
type Seat = { child: string; auth: string; mode: number; chain: Uint8Array }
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
function number(n: string) {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true)
  return b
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
const signalData = (s: Seat, payload: Uint8Array) =>
  join(
    tag('psibase/pit/rtc/v1'),
    s.chain,
    number(s.child),
    number(s.auth),
    payload,
  )
export function signedCalls(
  raw: Call,
  seat: () => Seat | undefined,
  user: string,
  read: (n: string) => Promise<Seat>,
): Call {
  const issue = async (offer: any) =>
    join(
      tag('psibase/pit/offer/v1'),
      bytes(await raw('offer_payload', { offer })),
    )
  const msg = async (signal: any) =>
    bytes(await raw('signal_payload', { signal }))
  async function inspect(args: any) {
    const { offer, proof } = await raw('inspect', {
      author: args.author,
      packet: args.packet,
    })
    const receipt = bytes(proof)
    const name = args.author + '+' + (BigInt(offer.maker) & 255n)
    const remote = await read(name)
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
    if (m === 'quote' || m === 'signal') {
      if (!s || ![3, 4].includes(s.mode))
        throw Error('Enable trading before connecting to peers.')
      let proof = empty
      if (s.mode === 4) {
        const sk = await local(s, user)
        proof =
          m === 'quote'
            ? await sign(sk, await issue(args.offer))
            : join(
                Uint8Array.of(Number(BigInt(s.child) & 255n)),
                await sign(sk, signalData(s, await msg(args.signal))),
              )
      }
      return raw(m, { ...args, proof })
    }
    if (m === 'introduce') {
      const { signal, proof } = await raw(m, args)
      const sig = bytes(proof)
      if (sig.length === 65) {
        const name = args.author + '+' + sig[0],
          remote = await read(name)
        if (!sig[0] || remote.mode !== 4)
          throw Error('Unknown peer signing key')
        await verify(name, sig.slice(1), signalData(remote, await msg(signal)))
      } else if (sig.length !== 68) throw Error('Invalid introduction')
      return signal
    }
    if (m === 'inspect') return inspect(args)
    if (m === 'fill') await inspect(args)
    return raw(m, args)
  }
}
