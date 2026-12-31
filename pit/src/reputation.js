// Local projection over authenticated settlement outcomes supplied by the wallet.
// No packet, remote testimonial or paper trade is an input to this API.
const day = 86_400_000
const key = (x) => JSON.stringify([x.chain, x.maker, x.authSequence, x.family])
const market = (x) =>
  JSON.stringify([x.chain, x.maker, x.authSequence, x.base, x.quote])
export class Experience {
  #observations = new Map()
  // A family can produce at most one result. A later final success supersedes
  // a provisional local failure. The observer is one wallet, never a gossip peer.
  observe(x, now) {
    const elapsed = now - x.at
    if (
      !Number.isSafeInteger(x.at) ||
      elapsed < 0 ||
      elapsed >= 30 * day ||
      !x.chain ||
      !x.maker ||
      !x.family ||
      x.authSequence == null ||
      x.base === x.quote ||
      x.selfTrade ||
      !x.verifiedQuote ||
      !x.localAttempt
    )
      return false
    const id = key(x)
    const prev = this.#observations.get(id)
    if (prev?.filled || (prev && prev.scope !== market(x))) return false
    const filled = x.result === 'settled' && x.final && x.exactSettlement
    const refusal =
      x.result === 'maker-unfunded' &&
      x.privateToWallet &&
      x.establishedCause &&
      x.onTime &&
      x.afterDeadline &&
      x.ownLegValid &&
      x.noCompetingFill
    if (!filled && !refusal) return false
    if (prev && !filled) return false
    this.expire(now)
    if (this.#observations.size >= 4096 && !prev) return false
    this.#observations.set(id, { at: x.at, scope: market(x), filled: !!filled })
    return true
  }
  expire(now) {
    for (const [id, row] of this.#observations)
      if (now - row.at >= 30 * day) this.#observations.delete(id)
  }
  stats(who, now) {
    this.expire(now)
    let settled = 0,
      unfunded = 0
    const scope = market(who)
    for (const row of this.#observations.values()) {
      if (row.scope === scope) {
        if (row.filled) settled++
        else unfunded++
      }
    }
    const known = settled + unfunded
    return { settled, unfunded, known, rate: known ? settled / known : null }
  }
}
