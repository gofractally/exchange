# Exchange service API

The authoritative interface is the schema embedded in the compiled service. The SDK checks the action annotations against that schema and binds the documentation to the exact schema bytes by SHA-256.

| Service | Action reference | Generated files under `schema/` |
| --- | --- | --- |
| @ex | [ex.rs](ex.rs) | `ex.json` and `ex.docs.json` |
| @ex+2 | [ex+2.rs](ex+2.rs) | `ex+2.json` and `ex+2.docs.json` |
| @ex+1 | [ex-rpc.rs](ex-rpc.rs) | `ex-rpc.json` and `ex-rpc.docs.json` |

## Queries

* [r-ex](../rust/r-ex/query.graphql)

The client prepares operations against the PQL schema at `/pql-schema` and sends the encoded query to `/pql`. The GraphQL text documents the fields. Use PsiDE’s Dependencies view to compare imported interfaces before an upgrade.

## Changing the interface

Update the Rust implementation and the matching action annotations. Document who may call each action, each argument and the result. Regenerate affected client queries and update their tests. Check service schemas and imported dependencies before publishing a new revision.
