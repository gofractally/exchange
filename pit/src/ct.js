// The shared verifier needs only commitments, public context and range evidence.
// An opening is encrypted solely for the receiving session's wallet.
import { join, rand, bytes, hex, u64 } from '../vendor/chat/codec.mjs'
import { encode, fields, requireThat, route, maxPrivate } from './protocol.js'
export const zero = '00'.repeat(32)
const digest = async (x) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', encode(x)))
export async function confidential(wasm) {
  const {
    instance: { exports: vm },
  } = await WebAssembly.instantiate(wasm, {})
  function call(op, ...args) {
    const a = join([op], ...args)
    if (a.length > 2048) throw Error('Invalid commitment input')
    const p = vm.buffer()
    new Uint8Array(vm.memory.buffer, p, a.length).set(a)
    const length = vm.execute(a.length)
    a.fill(0)
    if (!length) throw Error('Insufficient funds or invalid confidential proof')
    const result = new Uint8Array(vm.memory.buffer, p, length)
    const copy = result.slice()
    result.fill(0)
    return copy
  }
  const point = (o) => hex(call(1, u64(o.n), bytes(o.mask)))
  const add = (a, b) => hex(call(4, bytes(a), bytes(b)))
  const combine = (a, b) => ({
    n: a.n + b.n,
    mask: hex(call(5, bytes(a.mask), bytes(b.mask))),
  })
  async function debit(ctx, old, n) {
    const out = call(
      2,
      await digest(ctx),
      u64(old.n),
      bytes(old.mask),
      u64(n),
      rand(64),
      rand(32),
    )
    const leg = {
      next: { n: old.n - n, mask: hex(out.slice(32, 64)) },
      payment: { n, mask: hex(out.slice(0, 32)) },
      proof: hex(out.slice(64)),
    }
    out.fill(0)
    return leg
  }
  async function verify(ctx, old, evidence) {
    requireThat(
      typeof evidence === 'string' &&
        evidence.length === 1744 &&
        old.length === 64,
      'Invalid proof size',
    )
    const result = call(3, await digest(ctx), bytes(old), bytes(evidence))
    return { next: hex(result.slice(0, 32)), payment: hex(result.slice(32)) }
  }
  const mint = (chain, owner, token) => route(chain, 'test-grant', owner, token)
  return {
    point,
    add,
    combine,
    debit,
    verify,
    async grant(chain, owner, token) {
      const cap = maxPrivate(token)
      const part = await debit(
        mint(chain, owner, token),
        { n: cap, mask: zero },
        Math.max(1, Math.floor(cap * (0.4 + rand(1)[0] / 1280))),
      )
      return { opening: part.payment, proof: part.proof }
    },
    async verifyGrant(chain, owner, token, proof) {
      const old = hex(call(0, u64(maxPrivate(token))))
      return (await verify(mint(chain, owner, token), old, proof)).payment
    },
  }
}

const enc = { name: 'RSA-OAEP', hash: 'SHA-256' }
const signing = { name: 'ECDSA', namedCurve: 'P-256' }
const algorithm = { name: 'ECDSA', hash: 'SHA-256' }
export async function walletKeys(saved) {
  const key =
    saved?.key ??
    (await crypto.subtle.generateKey(signing, false, ['sign', 'verify']))
  const receive =
    saved?.receive ??
    (await crypto.subtle.generateKey(
      { ...enc, modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) },
      false,
      ['encrypt', 'decrypt'],
    ))
  const exportKey = async (k) =>
    hex(new Uint8Array(await crypto.subtle.exportKey('spki', k)))
  return {
    storage: { key, receive },
    signKey: await exportKey(key.publicKey),
    receiveKey: await exportKey(receive.publicKey),
    async sign(msg) {
      return hex(
        new Uint8Array(
          await crypto.subtle.sign(algorithm, key.privateKey, encode(msg)),
        ),
      )
    },
    async open(ctx, note) {
      const raw = await crypto.subtle.decrypt(
        { name: enc.name, label: await digest(ctx) },
        receive.privateKey,
        bytes(note),
      )
      requireThat(raw.byteLength === 40)
      const n = Number(new DataView(raw).getBigUint64(0, true))
      requireThat(Number.isSafeInteger(n) && n > 0)
      return { n, mask: hex(new Uint8Array(raw, 8)) }
    },
  }
}
export async function seal(ctx, who, opening) {
  const pub = await crypto.subtle.importKey(
    'spki',
    bytes(who.receiveKey),
    enc,
    false,
    ['encrypt'],
  )
  const raw = join(u64(opening.n), bytes(opening.mask))
  const cipher = await crypto.subtle.encrypt(
    { name: enc.name, label: await digest(ctx) },
    pub,
    raw,
  )
  raw.fill(0)
  return hex(new Uint8Array(cipher))
}
export async function verifySigner(who, msg, sig) {
  requireThat(
    who && typeof sig === 'string' && sig.length === 128,
    'Missing authorization',
  )
  const pub = await crypto.subtle.importKey(
    'spki',
    bytes(who.signKey),
    signing,
    false,
    ['verify'],
  )
  requireThat(
    await crypto.subtle.verify(algorithm, pub, bytes(sig), encode(msg)),
    'Wallet signature refused',
  )
}
export const legContext = (chain, plan, who) =>
  route(chain, 'private-leg', plan, who)
export async function makeLeg(ct, chain, plan, me, peer, old, n) {
  const ctx = legContext(chain, plan, me)
  const { proof, next, payment } = await ct.debit(ctx, old, n)
  return { next, leg: { proof, note: await seal(ctx, peer, payment) } }
}
export async function verifyLeg(ct, chain, plan, from, oldPoint, leg) {
  fields(leg, 'proof note')
  requireThat(typeof leg.note === 'string' && /^[a-f0-9]{512}$/.test(leg.note))
  return ct.verify(legContext(chain, plan, from), oldPoint, leg.proof)
}
export async function receiveLeg(
  ct,
  keys,
  chain,
  plan,
  from,
  oldPoint,
  leg,
  expected,
) {
  const { payment } = await verifyLeg(ct, chain, plan, from, oldPoint, leg)
  const opening = await keys.open(legContext(chain, plan, from), leg.note)
  requireThat(
    opening.n === expected && ct.point(opening) === payment,
    'The incoming amount does not match the quote',
  )
  return opening
}
