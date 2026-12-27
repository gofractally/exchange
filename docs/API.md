# Exchange service API

The authoritative interface is the schema embedded in the compiled service. The SDK checks the action annotations against that schema and binds the documentation to the exact schema bytes by SHA-256.

| Service | Action reference | Generated files under `schema/` |
| --- | --- | --- |
| @ex | [ex.rs](ex.rs) | `ex.json` and `ex.docs.json` |
| @ex+2 | [ex+2.rs](ex+2.rs) | `ex+2.json` and `ex+2.docs.json` |
| @ex+1 | [ex-rpc.rs](ex-rpc.rs) | `ex-rpc.json` and `ex-rpc.docs.json` |

## Market operations

`createMarket` accepts optional short names after its original five arguments. Addresses and numeric identifiers remain authoritative. Names use up to eight uppercase ASCII letters or digits.

The service starts with spot open. Only @ex can enable the pool price protections with `setOpen(2)` or enable both protection and margin with `setOpen(3)`. Opening either feature is irreversible. Margin borrows from the pool. Separate lending orders, gradual pool exits and margin stop orders remain unavailable on a network. See [the package guide](../platform/README.md#opening-margin-on-a-network).

For trades and other actions returning `Outcome`, check the variant before updating a balance or reporting success. `Done` contains the requested action’s result. `Collected(n)` settles n covered positions without executing the requested operation. Read the updated state before deciding whether to resubmit. A rejected transaction rolls back its changes.

## Queries

* [r-ex](../rust/r-ex/query.graphql)

On this app’s host, `GET /graphql` returns the schema. Send a query to `POST /graphql` as `application/graphql` text or as an `application/json` object with a `query` field. Check the JSON response for `errors` even on HTTP 200.

@ex+1 serves the [exchange schema](../rust/r-ex/query.graphql). Read market data under `public`. Select `me(user: …)` for account data. The requested account must match the signed-in user on the exchange’s own host. A request forwarded through another app cannot read those fields.

## Development network

The [package](../network.json) includes @ex for transactions, @ex+1 for queries and @ex+2 for indexing. Check the index against the current block on a disposable chain before testing orders with test balances.

Check the SDK runtime for the block timestamp in `Update.time` and typed action results in `Applied.answer`. Use a fresh test chain for this version. Existing markets need a separate upgrade review because their rows may predate the required market clocks. This project supplies no automatic state conversion.

## Changing the interface

Update the Rust implementation and the matching action annotations. Document who may call each action, each argument and the result. Regenerate affected client queries and update their tests. Check service schemas and imported dependencies before publishing a new revision.
