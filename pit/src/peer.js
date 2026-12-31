import { createHost } from '../vendor/chat/host.mjs'
import { carrier } from '../vendor/chat/webrtc.mjs'
import { pack, unpack } from './wire.js'
import { bytes } from '../vendor/chat/codec.mjs'
import { requireThat as check } from './protocol.js'

const protocol = (protocolName) => ({
  room: 'pit-test',
  protocolOwner: protocolName === 'conversation' ? 'chat' : 'pit',
  protocolName,
  major: 2,
})
const policies = {
  conversation: {
    work: 2,
    ttl: 3600,
    keep: 300,
    every: 350,
    perSecond: 40,
    maxBytes: 950,
  },
  listings: {
    work: 3,
    ttl: 20,
    keep: 1600,
    every: 1000,
    perSecond: 100,
    maxBytes: 950,
  },
  presence: {
    work: 1,
    ttl: 30,
    keep: 800,
    every: 1500,
    perSecond: 50,
    maxBytes: 180,
  },
}
export async function peerNetwork({
  chain,
  actor,
  api,
  onData,
  onChange,
  onError,
}) {
  const module = await WebAssembly.compileStreaming(
    fetch('/vendor/chat/judge.wasm'),
  )
  const peers = new Map(),
    routes = carrier(),
    roster = new Map()
  let done = false
  let anchors = []
  const start = (block) =>
    block === undefined ? anchors[0] : anchors.find((a) => a.block === block)
  const host = await createHost({
    module,
    chain,
    actor,
    member: (id) => roster.get(id),
    grant: (app, ref) =>
      app === 'pit' &&
      ref.room === 'pit-test' &&
      ref.protocolOwner === protocol(ref.protocolName).protocolOwner,
    policy: (ref) =>
      Object.hasOwn(policies, ref.protocolName)
        ? { revision: 2, start, ...policies[ref.protocolName] }
        : null,
    send: routes.send,
  })
  const identity = await api('connect', { key: host.key })
  roster.set(actor, identity)
  const streams = {},
    snapshots = {}
  for (const k of Object.keys(policies)) {
    const stream = await host.forApp('pit').open(protocol(k), 'publish')
    streams[k] = stream
    snapshots[k] = []
    stream.subscribe(async (reason) => {
      if (done || reason === 'closed') return
      try {
        const snap = await stream.snapshot()
        const events = []
        for (const {
          id,
          author,
          logicalClock,
          expiresAtMs,
          bytes,
        } of snap.events) {
          try {
            events.push({
              id,
              author,
              expires: expiresAtMs,
              time: Number(logicalClock >> 16n),
              data: unpack(k, bytes),
            })
          } catch {}
        }
        snapshots[k] = events
        onChange(k)
      } catch (e) {
        if (!done) onError(e.message)
      }
    })
  }
  function connected(id) {
    return peers.get(id)?.direct?.readyState === 'open'
  }
  function remove(id) {
    const p = peers.get(id)
    if (!p) return
    peers.delete(id)
    routes.detach(id)
    p.pc.close()
  }
  function attach(id) {
    if (peers.has(id)) return peers.get(id)
    check(peers.size < 12 && roster.has(id), 'Room connection limit')
    const pc = new RTCPeerConnection({ iceServers: [] })
    const initiate = BigInt(actor) < BigInt(id)
    const link = {
      pc,
      direct: null,
      queue: [],
      version: roster.get(id).version,
      created: Date.now(),
    }
    peers.set(id, link)
    link.signal = (msg) => api('signal', { to: id, version: link.version, msg })
    function direct(ch) {
      if (ch.label !== 'pit-private-2') return
      if (link.direct) {
        ch.close()
        return
      }
      link.direct = ch
      ch.binaryType = 'arraybuffer'
      ch.onopen = () => {
        onChange('peers')
      }
      ch.onclose = () => onChange('peers')
      let at = 0,
        busy = 0
      ch.onmessage = async ({ data }) => {
        if (
          !roster.has(id) ||
          peers.get(id) !== link ||
          !(data instanceof ArrayBuffer) ||
          data.byteLength > 15000 ||
          busy >= 3
        )
          return
        const time = performance.now()
        if (at > time + 1500) return
        at = Math.max(at, time) + 250
        busy++
        try {
          await onData(id, unpack('direct', data))
        } catch (e) {
          onError(e.message)
        } finally {
          busy--
        }
      }
    }
    pc.ondatachannel = ({ channel }) => {
      if (!initiate) direct(channel)
    }
    pc.onicecandidate = ({ candidate }) => {
      if (candidate)
        link
          .signal({ type: 'ice', candidate: candidate.toJSON() })
          .catch(() => {})
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && peers.get(id) === link) remove(id)
    }
    routes.attach(host, id, pc, initiate)
    if (initiate)
      direct(pc.createDataChannel('pit-private-2', { ordered: true }))
    return link
  }
  async function dial(id) {
    const link = attach(id)
    const pc = link.pc
    await pc.setLocalDescription(await pc.createOffer())
    await link.signal(pc.localDescription.toJSON())
  }
  async function receive({ peer: id, version, msg }) {
    if (!roster.has(id) || roster.get(id).version !== version || id === actor)
      return
    const initiator = BigInt(actor) < BigInt(id)
    if (
      msg.type === 'offer' &&
      !initiator &&
      peers.get(id)?.pc.remoteDescription
    )
      remove(id)
    if (initiator && !peers.has(id)) return
    const link = attach(id),
      pc = link.pc
    if (msg.type === 'ice') {
      if (pc.remoteDescription) await pc.addIceCandidate(msg.candidate)
      else if (link.queue.length < 24) link.queue.push(msg.candidate)
      return
    }
    if (msg.type !== (initiator ? 'answer' : 'offer')) return
    await pc.setRemoteDescription(msg)
    for (const item of link.queue.splice(0)) await pc.addIceCandidate(item)
    if (!initiator) {
      await pc.setLocalDescription(await pc.createAnswer())
      await link.signal(pc.localDescription.toJSON())
    }
  }
  async function update(state) {
    anchors = state.workStarts.map((a) => ({ ...a, id: bytes(a.id) }))
    roster.clear()
    if (state.me.version !== identity.version || state.me.banned) {
      close()
      throw Error('This session was replaced or removed')
    }
    for (const user of state.roster) roster.set(user.id, user)
    for (const [id, p] of peers)
      if (
        roster.get(id)?.version !== p.version ||
        (!connected(id) && Date.now() - p.created > 12000)
      )
        remove(id)
    host.sweep()
    for (const signal of state.signals) {
      try {
        await receive(signal)
      } catch {
        remove(signal.peer)
      }
    }
    for (const id of roster.keys())
      if (BigInt(actor) < BigInt(id) && !peers.has(id) && peers.size < 12) {
        try {
          await dial(id)
        } catch {
          remove(id)
        }
      }
  }
  function close() {
    if (done) return
    done = true
    host.close()
    routes.close()
    for (const id of peers.keys()) remove(id)
  }
  return {
    roster,
    snapshots,
    update,
    connected,
    close,
    live: () => [...peers.keys()].filter(connected),
    publish: (key, value, lifetime) =>
      streams[key].publish(pack(key, value), lifetime),
    direct: (id, packet) => {
      const data = pack('direct', packet)
      const ch = peers.get(id)?.direct
      check(
        connected(id) && data.length <= 15000 && ch.bufferedAmount < 65536,
        'Private connection unavailable',
      )
      ch.send(data)
    },
  }
}
