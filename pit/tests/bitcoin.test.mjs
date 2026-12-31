import { bitcoin, verify } from '../node/bitcoin.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
test(
  'Bitcoin Core regtest, delayed refund, exclusive spends and selected-chain evidence',
  { skip: !process.env.PIT_BITCOIND },
  async () => {
    const b = await bitcoin(process.env.PIT_BITCOIND)
    try {
      for (const cancel of [false, true]) {
        const p = await b.prepare({ seller: '1', buyer: '2', amount: 1000000 })
        await assert.rejects(b.broadcast(p, true), /timelocked/)
        await assert.rejects(
          verify({ ...p.checkRefund, value: p.checkRefund.value + 1 }),
        )
        if (cancel) await b.mine(6)
        const id = await b.broadcast(p, cancel)
        await b.mine(1)
        await assert.rejects(b.evidence(p, id), /two regtest/)
        await b.mine(1)
        const { result, proof } = await b.evidence(p, id)
        assert.equal(result, cancel ? 'refunded' : 'paid')
        await assert.rejects(verify({ ...proof, index: 0 }))
        await assert.rejects(
          verify({ ...proof, anchor: '00'.repeat(32) + ':0' }),
        )
        await b.mine(6)
        await assert.rejects(b.broadcast(p, !cancel), /already spent/)
      }
    } finally {
      await b.close()
    }
  },
)
