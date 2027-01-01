// Generic Chat public-room side channel. poll exchanges a typed Poll/Roster
// using the embedding app's authenticated, same-origin service. No account
// credentials, orders, room lines or conversations go through that endpoint.
import { bytes, hex, judge, rand } from './codec'
import { createHost } from './host'
import { carrier } from './webrtc'

export function neighbors(ids, me) {
  const all = [...new Set(ids)].sort()
  const pos = all.indexOf(me)
  if (pos < 0) return []
  // A ring with short and long chords. Both ends choose the same edge
  // and just one end creates an offer, including in a room of two.
  const result = new Set()
  for (const step of [1, 3, 13, 53])
    for (const direction of [-1, 1])
      result.add(
        all[(pos + all.length + direction * (step % all.length)) % all.length],
      )
  result.delete(me)
  return [...result]
}
const fresh = () =>
  new DataView(rand(8).buffer).getBigUint64(0, true).toString()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function gather(pc, answer) {
  await pc.setLocalDescription(
    answer ? await pc.createAnswer() : await pc.createOffer(),
  )
  for (
    let n = 0;
    pc.iceGatheringState !== 'complete' &&
    n < 80 &&
    pc.signalingState !== 'closed';
    n++
  )
    await wait(40)
  const sdp = pc.localDescription?.sdp
  if (!sdp || sdp.length > 3800) throw Error('No usable WebRTC description')
  return sdp
}
export function publicRoom({
  module,
  chain,
  ref,
  policy,
  poll,
  ice,
  update,
  receive,
  report,
  now,
}) {
  let alive = true,
    joined = false,
    me,
    host,
    stream,
    identity,
    timer,
    running = false,
    again = false
  let members = new Map(),
    iceServers = [],
    queue = [],
    draining = false,
    dirty = false
  const processed = new Map(),
    links = new Map(),
    session = rand(32)
  const routes = carrier(refresh)
  function refresh() {
    if (alive)
      update({ joined, peers: routes.connected().length, size: members.size })
  }
  function drop(id) {
    const edge = links.get(id)
    if (edge) {
      links.delete(id)
      routes.detach(id)
      edge.pc.close()
      refresh()
    }
  }
  function schedule(delay) {
    if (!alive) return
    clearTimeout(timer)
    timer = setTimeout(run, delay)
  }
  function send(s) {
    queue = queue.filter((v) => v.peer !== s.peer)
    queue.push(s)
    if (running) again = true
    else schedule(0)
  }
  async function link(id, offer) {
    if (!alive || !host || links.has(id) || links.size >= 8) return
    const pc = new RTCPeerConnection({ iceServers })
    const edge = {
      pc,
      attempt: offer?.attempt ?? fresh(),
      until: Date.now() + 16500,
    }
    links.set(id, edge)
    const current = () => alive && links.get(id) === edge
    pc.onconnectionstatechange = () => {
      if (current() && ['failed', 'closed'].includes(pc.connectionState))
        drop(id)
    }
    try {
      routes.attach(host, id, pc, !offer)
      if (offer)
        await pc.setRemoteDescription({ type: 'offer', sdp: offer.description })
      if (!current()) return
      const description = await gather(pc, !!offer)
      if (current())
        send({ peer: id, attempt: edge.attempt, answer: !!offer, description })
    } catch {
      if (current()) drop(id)
    }
  }
  async function signal(s, allowed) {
    const id = String(s.peer)
    if (!allowed.includes(id) || s.description.length > 3800 || !alive) return
    const edge = links.get(id)
    if (s.answer) {
      if (
        id < me ||
        !edge ||
        edge.attempt !== String(s.attempt) ||
        edge.pc.signalingState !== 'have-local-offer'
      )
        return
      try {
        await edge.pc.setRemoteDescription({
          type: 'answer',
          sdp: s.description,
        })
      } catch {
        if (links.get(id) === edge) drop(id)
      }
    } else if (id < me) {
      if (
        edge &&
        (edge.attempt === s.attempt || routes.connected().includes(id))
      )
        return
      drop(id)
      void link(id, s)
    }
  }
  // Serialize the app's validation calls and skip duplicate repair traffic.
  async function drain() {
    dirty = true
    if (draining || !stream) return
    draining = true
    try {
      while (alive && dirty) {
        dirty = false
        const { events } = await stream.snapshot()
        const retained = new Set(events.map((e) => e.id))
        for (const id of processed.keys())
          if (!retained.has(id)) processed.delete(id)
        for (const e of events) {
          if (!alive) return
          if (e.author === me || processed.has(e.id)) continue
          processed.set(e.id, true)
          try {
            await receive(e.bytes, e.author)
          } catch {
            /* Never grant a failed payload admission. */
          }
        }
      }
    } catch (e) {
      if (alive) report(e)
    } finally {
      draining = false
    }
  }
  function request(leave, send = []) {
    return poll({
      room: ref.room,
      key: bytes(identity.key),
      session,
      leave,
      send,
    })
  }
  function reset() {
    joined = false
    for (const id of [...links.keys()]) drop(id)
    queue = []
    members.clear()
    stream?.close()
    host?.close()
    stream = undefined
    host = undefined
    processed.clear()
    refresh()
  }
  async function run() {
    if (!alive) return
    if (running) {
      again = true
      return
    }
    running = true
    let delay = 1800
    try {
      const result = await request(false, queue.splice(0, 8))
      if (!alive) return
      const id = String(result.id)
      if ((me && id !== me) || result.members.length > 512)
        throw Error('Chat room session changed')
      me = id
      members = new Map(
        result.members.map((m) => [
          String(m.id),
          {
            version: 1,
            key: typeof m.key === 'string' ? m.key.toLowerCase() : hex(m.key),
          },
        ]),
      )
      if (members.get(me)?.key !== identity.key)
        throw Error('Chat room membership has expired')
      if (!host) {
        host = await createHost({
          identity,
          chain,
          actor: me,
          now,
          member: (n, r) => (r === ref.room ? members.get(n) : null),
          policy: () => policy,
          grant: (app, requested) =>
            alive &&
            app === ref.protocolOwner &&
            requested.room === ref.room &&
            requested.protocolName === ref.protocolName &&
            requested.major === ref.major,
          send: routes.send,
        })
        if (!alive) {
          host.close()
          return
        }
        stream = await host.forApp(ref.protocolOwner).open(ref, 'publish')
        stream.subscribe((reason) => {
          if (reason === 'changed' && alive) void drain()
        })
      }
      if (!alive) return
      joined = true
      host.sweep()
      const ids = neighbors(members.keys(), me)
      const open = routes.connected()
      for (const [peer, edge] of links)
        if (
          !ids.includes(peer) ||
          (!open.includes(peer) && edge.until < Date.now())
        )
          drop(peer)
      for (const s of result.inbox) void signal(s, ids)
      for (const peer of ids) if (me < peer && !links.has(peer)) void link(peer)
      refresh()
      delay = ids.length && routes.connected().length < ids.length ? 650 : 3300
    } catch (e) {
      if (alive) {
        reset()
        report(e)
        delay = 4400
      }
    } finally {
      running = false
      schedule(again ? 100 : delay)
      again = false
    }
  }
  async function start() {
    try {
      identity = await judge(await module)
      iceServers = await ice()
      if (alive) await run()
    } catch (e) {
      if (alive) report(e)
    }
  }
  void start()
  return {
    ready: () => alive && joined && !!stream,
    async publish(bytes, life) {
      if (!alive || !joined || !stream) throw Error('Waiting for the Chat room')
      await stream.publish(bytes, life)
      return routes.connected().length
    },
    close() {
      if (!alive) return
      alive = false
      clearTimeout(timer)
      for (const id of [...links.keys()]) drop(id)
      routes.close()
      stream?.close()
      host?.close()
      if (identity) void request(true).catch(() => {})
    },
  }
}
