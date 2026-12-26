# Exchange service API

The authoritative interface is the schema embedded in the compiled service. The SDK checks the action annotations against that schema and binds the documentation to the exact schema bytes by SHA-256.

| Service | Action reference | Generated files under `schema/` |
| --- | --- | --- |
| @ex | [ex.rs](ex.rs) | `ex.json` and `ex.docs.json` |
| @ex+2 | [ex+2.rs](ex+2.rs) | `ex+2.json` and `ex+2.docs.json` |
| @ex+1 | [ex-rpc.rs](ex-rpc.rs) | `ex-rpc.json` and `ex-rpc.docs.json` |

## Queries

* [r-ex](../rust/r-ex/query.graphql)

On this app’s host, `GET /graphql` returns the schema. Send a query to `POST /graphql` as `application/graphql` text or as an `application/json` object with a `query` field. Check the JSON response for `errors` even on HTTP 200.

@ex+1 serves the [exchange schema](../rust/r-ex/query.graphql). Read market data under `public`. Select `me(user: …)` for account data. The requested account must match the signed-in user on the exchange’s own host. A request forwarded through another app cannot read those fields.

## Development network

The [package](../network.json) includes @ex for transactions, @ex+1 for queries and @ex+2 for indexing. Check the index against the current block on a disposable chain before testing orders with test balances.

## Changing the interface

Update the Rust implementation and the matching action annotations. Document who may call each action, each argument and the result. Regenerate affected client queries and update their tests. Check service schemas and imported dependencies before publishing a new revision.
