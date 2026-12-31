import { markets } from './ledger.js'
import { historyLink } from './history-link.js'
import { slug, signer, miner, Scheduler, verify, decode } from './channel.js'

const rooms = new Set([slug(), ...markets.map(slug)])

// Accept a Chat-owned RoomController. Its host owns admission, signatures, work and history.
export function chatRoom(controller, market, receive) {
  const name = slug(market)
  let live = true,
    current
  const close = controller.open(name, (view) => {
    if (!live) return
    current = view
    receive({
      ...view,
      lines: view.posts
        .filter((p) => !p.pending && !p.reaction)
        .map((p) => ({
          id: p.id,
          author: p.author,
          time: Number(p.at_ms),
          text: p.text,
        })),
    })
  })
  return {
    post(text) {
      if (
        !live ||
        !current ||
        current.loading ||
        current.detached ||
        current.error
      )
        throw Error('Chat is unavailable.')
      if (current.work?.target && current.work.state !== 'ready')
        throw Error('Prepare work in Chat first.')
      return controller.post(text)
    },
    prepare: (on = true) => controller.prepare(on),
    close() {
      live = false
      close()
    },
  }
}

// Only tabs in this origin's sandbox can rendezvous. No relay or public signaling service.
export function localPeers({ onText, onOrder, onCount, onError, archive }) {
  const signal = new BroadcastChannel(
    archive ? 'pit-history-lab-v1' : 'pit-sandbox-v2',
  )
  const me = crypto.randomUUID(),
    links = new Map(),
    pool = new Scheduler()
  const worker = miner(),
    key = signer()
  const now = () => performance.now()
  let sent = 0,
    closed = false
  function send(to, body) {
    signal.postMessage({ from: me, to, ...body })
  }
  function count() {
    onCount(
      [...links.values()].filter((l) => l.ads?.readyState === 'open').length,
    )
  }
  function drop(id) {
    const link = links.get(id)
    if (link) {
      links.delete(id)
      link.pc.close()
      count()
    }
  }
  async function read(link, buf) {
    if (link.busy || now() < link.next || !decode(buf, Date.now())) return
    link.next = now() + 100
    link.busy = true
    try {
      const item = await verify(buf, worker.run, pool.effort(link.who, now()))
      if (!item || (link.who && link.who !== item.who)) return
      link.who = item.who
      pool.push(item, now())
    } catch {
    } finally {
      link.busy = false
    }
  }
  function attach(link, ch) {
    ch.binaryType = 'arraybuffer'
    ch.onopen = count
    ch.onclose = count
    if (ch.label === 'pit-history-v1' && archive && !link.history) {
      link.history = historyLink(ch, archive)
    } else if (ch.label === 'pit-ads') {
      link.ads = ch
      ch.onmessage = (e) => read(link, e.data)
    } else if (ch.label === 'pit-text') {
      link.text = ch
      ch.onmessage = (e) => {
        if (
          typeof e.data !== 'string' ||
          e.data.length > 330 ||
          now() < link.nextText
        )
          return
        link.nextText = now() + 950
        try {
          const [room, text] = JSON.parse(e.data)
          if (rooms.has(room) && typeof text === 'string' && text.length <= 240)
            onText(room, {
              text,
              author: 'peer-' + link.id.slice(0, 4),
              time: Date.now(),
            })
        } catch {}
      }
    } else ch.close()
  }
  function connect(id) {
    const pc = new RTCPeerConnection({ iceServers: [] })
    const link = { pc, id, next: 0, nextText: 0, queued: [] }
    links.set(id, link)
    pc.onicecandidate = (e) => {
      if (e.candidate) send(id, { ice: e.candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState))
        drop(id)
    }
    pc.ondatachannel = (e) => attach(link, e.channel)
    if (me < id) {
      if (archive) attach(link, pc.createDataChannel('pit-history-v1'))
      attach(link, pc.createDataChannel('pit-text'))
      attach(
        link,
        pc.createDataChannel('pit-ads', { ordered: false, maxRetransmits: 0 }),
      )
      pc.onnegotiationneeded = async () => {
        await pc.setLocalDescription()
        send(id, { sdp: pc.localDescription.toJSON() })
      }
    }
    return link
  }
  signal.onmessage = async ({ data: m }) => {
    const id = m.from
    if (id === me || (m.to && m.to !== me)) return
    if (m.bye) return drop(id)
    if (!links.has(id) && links.size >= 8) return
    try {
      const l = links.get(id) || connect(id)
      if (m.hello) send(id, { ack: true })
      if (m.sdp) {
        await l.pc.setRemoteDescription(m.sdp)
        for (const ice of l.queued.splice(0)) await l.pc.addIceCandidate(ice)
        if (m.sdp.type === 'offer') {
          await l.pc.setLocalDescription()
          send(id, { sdp: l.pc.localDescription.toJSON() })
        }
      }
      if (m.ice) {
        if (l.pc.remoteDescription) await l.pc.addIceCandidate(m.ice)
        else if (l.queued.length < 32) l.queued.push(m.ice)
      }
    } catch {
      drop(id)
    }
  }
  send(null, { hello: true })
  const timer = setInterval(() => {
    const ad = pool.take(now(), Date.now())
    if (ad) onOrder(ad)
  }, 10)
  const cleanup = setInterval(() => pool.clean(now()), 5000)
  function broadcast(kind, body) {
    for (const l of links.values()) {
      const ch = l[kind]
      if (ch?.readyState === 'open' && ch.bufferedAmount < 8192) ch.send(body)
    }
  }
  return {
    sources: () =>
      [...links.values()].map((x) => x.history).filter((x) => x?.ready()),
    text: (room, text) => broadcast('text', JSON.stringify([room, text])),
    async ad(order) {
      const turn = (sent = Math.max(sent, Date.now()))
      sent += 1050
      if (turn > Date.now())
        await new Promise((resolve) => setTimeout(resolve, turn - Date.now()))
      if (closed || order.until <= Date.now()) return
      try {
        broadcast('ads', await (await key).pack(order, worker.run))
      } catch (e) {
        onError(e.message)
      }
    },
    close() {
      closed = true
      clearInterval(timer)
      clearInterval(cleanup)
      send(null, { bye: true })
      signal.close()
      for (const id of links.keys()) drop(id)
      worker.close()
    },
  }
}
