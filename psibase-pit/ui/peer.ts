import { dock } from '@psibase/common-lib'
type Call = (method: string, args: Record<string, unknown>) => Promise<any>
export function bytes(data: any) {
  if (data instanceof Uint8Array) return data
  if (typeof data === 'string' && /^(?:[0-9a-f]{2})+$/i.test(data))
    return Uint8Array.from(data.match(/../g)!, (x) => parseInt(x, 16))
  throw Error('Expected binary data')
}
export const randomID = () =>
  crypto.getRandomValues(new BigUint64Array(1))[0].toString()
export function floor(
  call: Call,
  received: (name: string, data: Uint8Array) => Promise<void>,
  update: () => void,
  fail: (e: unknown) => void,
) {
  const links = new Map<
    string,
    { pc: RTCPeerConnection; nonce: string; channel?: RTCDataChannel }
  >()
  const requests = new Map<
    string,
    { signal: any; instance: string; expires: number }
  >()
  const recent = new Map<string, number>()
  let closed = false,
    busy = 0
  const open = () =>
    Array.from(links.keys()).filter(
      (k) => links.get(k)?.channel?.readyState === 'open',
    )
  const send = (data: Uint8Array) => {
    let sent = 0
    for (const { channel } of links.values())
      if (channel?.readyState === 'open' && channel.bufferedAmount < 8192) {
        channel.send(data)
        sent++
      }
    return sent
  }
  function drop(user: string) {
    const conn = links.get(user)
    links.delete(user)
    conn?.pc.close()
    requests.delete(user)
    update()
  }
  function attach(user: string, channel: RTCDataChannel) {
    const conn = links.get(user)
    if (!conn || conn.channel || channel.label !== 'pit/v1') {
      channel.close()
      return
    }
    conn.channel = channel
    channel.binaryType = 'arraybuffer'
    channel.onopen = update
    channel.onclose = () => {
      if (links.get(user) === conn) drop(user)
    }
    let last = 0,
      pending = false
    channel.onmessage = async (e) => {
      if (
        closed ||
        links.get(user) !== conn ||
        pending ||
        performance.now() - last < 800 ||
        !(e.data instanceof ArrayBuffer) ||
        e.data.byteLength > 256
      )
        return
      last = performance.now()
      pending = true
      try {
        await received(user, new Uint8Array(e.data))
      } catch (err) {
        fail(err)
      } finally {
        pending = false
      }
    }
  }
  async function connect(user: string) {
    if (closed || links.has(user) || links.size >= 16)
      throw Error('Already connected or peer limit reached')
    const req = requests.get(user)
    requests.delete(user)
    if (req && req.expires < Date.now())
      throw Error('Connection request expired')
    const nonce = req?.signal.nonce ?? randomID()
    const pc = new RTCPeerConnection()
    const conn = { pc, nonce }
    links.set(user, conn)
    update()
    const live = () => !closed && links.get(user) === conn
    const expired = () => {
      if (live() && !open().includes(user)) drop(user)
    }
    window.setTimeout(expired, 45000)
    pc.onconnectionstatechange = () => {
      if (live() && ['closed', 'failed'].includes(pc.connectionState))
        drop(user)
    }
    try {
      const servers = await dock.peer.iceServers()
      if (!live()) return
      pc.setConfiguration({
        iceServers: [
          ...servers.turn,
          ...servers.stun.map((urls) => ({ urls })),
        ],
      })
      if (req) {
        pc.ondatachannel = (e) => {
          if (live()) attach(user, e.channel)
        }
        await pc.setRemoteDescription({ type: 'offer', sdp: req.signal.sdp })
      } else attach(user, pc.createDataChannel('pit/v1'))
      await pc.setLocalDescription(
        req ? await pc.createAnswer() : await pc.createOffer(),
      )
      if (pc.iceGatheringState !== 'complete')
        await new Promise<void>((resolve) => {
          const stop = () => {
            clearTimeout(timer)
            pc.onicegatheringstatechange = null
            resolve()
          }
          const timer = setTimeout(stop, 3200)
          pc.onicegatheringstatechange = () => {
            if (pc.iceGatheringState === 'complete') stop()
          }
        })
      if (!live()) return
      const packet = bytes(
        await call('signal', {
          signal: {
            answer: !!req,
            nonce,
            recipient: user,
            sdp: pc.localDescription!.sdp,
          },
        }),
      )
      if (live()) await dock.peer.send(user, packet, req?.instance)
    } catch (e) {
      if (live()) drop(user)
      throw e
    }
  }
  const stop = dock.peer.onMessage(async ({ from, instance, data }) => {
    if (
      closed ||
      busy >= 3 ||
      data.length > 4096 ||
      requests.size >= 16 ||
      Date.now() - (recent.get(from) ?? 0) < 1500
    )
      return
    if (recent.size >= 128) recent.delete(recent.keys().next().value!)
    recent.set(from, Date.now())
    busy++
    try {
      const s = await call('introduce', { author: from, packet: data })
      if (closed) return
      const current = links.get(from)
      if (s.answer) {
        if (
          current &&
          String(current.nonce) === String(s.nonce) &&
          current.pc.signalingState === 'have-local-offer'
        )
          await current.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp })
      } else if (!current) {
        const r = { signal: s, instance, expires: Date.now() + 40000 }
        requests.set(from, r)
        update()
        setTimeout(() => {
          if (requests.get(from) === r) {
            requests.delete(from)
            update()
          }
        }, 40000)
      }
    } catch (e) {
      fail(e)
    } finally {
      busy--
    }
  })
  // Receiving an introduction requires an active label before our first send.
  dock.peer.present().catch(fail)
  return {
    links,
    requests,
    open,
    connect,
    send,
    drop,
    close() {
      closed = true
      stop()
      dock.peer.absent()
      for (const { pc } of links.values()) pc.close()
      links.clear()
      requests.clear()
    },
  }
}
