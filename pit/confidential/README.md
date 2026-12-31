# Pit with the confidential Tokens ledger

**Goal.** A participant who sees only application state, ordinary public queries or a proof-stripped block gets no plaintext fill quantities from Pit. A node with the full proof can learn the two traded amounts in the rate-checking variant below. This does not ensure secrecy from validators, relays, submission endpoints, backups or archives. It does not prevent inference from public deposits, withdrawals, prices or matching advertisements.

[Confidential Tokens](https://github.com/gofractally/tokens/tree/1e9867c1daddbf1550935366ef0d0c46b23324a1) already implements committed balances, revision-bound debits, encrypted notes, the Vault and a reusable VerifyRange checker. Use that branch. Its [build notes](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/tools/confidential/README.md) give the tested platform revision. Reconcile the service ABI and signer budget with the target node before integrating.

## Private proof of funds for a quote

Keep discovery public and exchange the selected size and any evidence privately. The seller covers the actual base quantity. The buyer covers the rounded quote cost. Include any fee in the asset charged. A successful check reveals a lower bound to the recipient. The proof contains neither the total nor the balance blinding.

**Default flow.** After selection, both wallets can prepare their exact confidential debits before signing. Verify the ordinary debit proofs, verify the incoming encrypted notes against the agreed quantities inside the wallets, and check the source commitments against current state. Both sides authorize the exact atomic exchange only after these checks pass. A valid range proof alone says nothing about the agreed price.

**Optional early check.** [The isolated test](funds.rs) reuses the existing [fixed-amount mode of VerifyRange](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/tools/confidential/verify-range/proof/src/lib.rs#L123-L214). For a required amount `q > 0`, both parties reconstruct a synthetic statement against the same current balance commitment `C`. The payment point is `explicit(q)` and the remaining commitment is `C − explicit(q)`. The library checks that the remainder is in range. The fixture uses the library's `withdrawal` field solely to fix the threshold. Its context is distinct from every Tokens debit. No action, withdrawal or submission is created. With the statement already known at both ends, only the 736-byte proof needs to cross the private link in addition to quote and state metadata.

**State dependency.** The test assumes an independent authenticated projection of chain, owner, token ID, balance revision and commitment. A maker can invent a well-funded row. [The current snapshot is owner-only](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/tools/confidential/SERVICES.md#L65-L72). For an early check, one option is an owner-authorized, short-lived read of just that projection by a named peer against its own trusted node. Never forward a wallet snapshot. A node or state proof must authenticate the projected row independently of the trader. Without that check, leave the status unverified. Node access, authorization, quote authentication and Vault integration are outside the fixture.

**Disclosure limits.** Use a single wallet-approved threshold for one authenticated quote, recipient, fresh challenge and short deadline. Consume challenges locally. Do not answer arbitrary amount probes or disclose a reason for declining. Keep statements and proofs out of public chat, ads, on-chain state and telemetry. A recipient can still relay evidence. Public funding and timing can identify amounts. A public-only deposit starts with [an explicitly valued commitment](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/rust/confidential/ledger/src/lib.rs#L72-L82). The test wallet refuses zero balance blinding. This check alone cannot establish that a nonzero blinding remains secret.

**Status.** Show “Funds checked” with the time and expire the indicator on a known revision change or deadline. Two checks for 90,000 can both pass against 100,000. They reserve nothing. Only atomic settlement enforces current funds and authority. A stale check or a missing response alone is insufficient evidence of default.

## Two ways to authorize one exact fill

**Bilateral consent.** The wallets agree on a quantity privately. Each checks the actual outgoing debit, opens and checks its incoming payment note, verifies the agreed exchange rate and prepares its own sealed final balances. Both authorize the exact ordered plan including both acceptances. An independently authenticated, non-substitutable approval of that particular exchange can enforce the parties' consent without making the numerical ratio a consensus predicate. This requires an extra interaction when the maker did not yet know the selected quantity or recipient. A conditional signature over the exact plan can replace signing the complete transaction provided the policy fully enforces the plan. The public tape cannot claim to have independently proved a price with this method.

**Validator-checked rate.** Add a static Pit checker for those who want an objectively verified price. Reuse both confidential debit proofs. The static checker can learn the two individual payment amounts from its separate proof bytes, check the payment commitments and perform ordinary checked integer price arithmetic. The dynamic policy checks the statement matches actual actions and current authority. No amount belongs in action data, cleartext memo, a persistent claim, dedup key, return value, diagnostic or public index request.

These profiles can use the same market discovery and private quote transport. They have different disclosure and evidence requirements. Terms and profile must be bound into the authorization.

## Who checks what

| Component | Responsibility |
|---|---|
| Two [VerifyRange claims](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/tools/confidential/verify-range/proof/src/lib.rs#L72-L147) | For each asset separately, establish the old balance less payment equals the new balance, the payment is positive and the remainder is in range. |
| Static Pit verifier | Verify the signed quote and policy domain. Verify two independent proofs that the stated amounts match the payment commitments in the exact pair. Check amount bounds, direction, rate, rounding and expiry constraints that are static. |
| Dynamic maker policy | Require the approved checker code identities and derive the expected claim from the actual transaction. Require current authority, matching token IDs, participants, payment points, exact routes, acceptance bindings, revisions, live expiry and a one-use quote family. Consume once in the committing path. |
| [Tokens and tokens-ct](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/rust/confidential/service/src/lib.rs#L602-L673) | Authenticate the sender, reconstruct the debit statement using the actual wallet, check receive key, revision and matching range claim, update balance and create the payment. The recipient must accept it. |
| Public market index | Emit once per successful pair, on commit only. Publish canonical pair, side, approved public price tick and count. Include identities only under an explicit public profile. Omit quantities, volume, exact private bounds and unsalted hashes of small numerical values. |

A price **limit** is not necessarily an execution price. If a public tick is desired, the proof must demonstrate that the fill belongs to that tick under a specified rounding rule. Publishing the exact reduced fraction of two atom amounts can reveal the smallest possible lot. If reporting a fixed signed rate, label it as such.

### Evidence layout for the rate-checking experiment

- Use an application-specific checker. The [verifier entry point](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/tools/confidential/verify-range/verify/src/lib.rs#L8-L15) takes a transaction hash, a claim and proof bytes. It cannot decode actions from their hash. Pass any necessary static material in the proof and recompute its binding against the transaction in live authorization.
- The claim contains the policy inputs needed at execution, including a binding to both actual transfers and an authenticated price tick if one is published. Use a versioned domain and bind chain, accounts, auth sequence, family, deadline, both token IDs, side, both payment points and exact authorized actions. Retain the existing signed quote as evidence with private size bounds in the proof. Never store a predictable amount digest that can be enumerated. The fixture uses a placeholder context and ordered debit digests. Production must explicitly bind those digests to the actual debit actions. Two arbitrary valid claims in the same transaction are insufficient.
- Each wallet produces a disclosed amount and a compact Schnorr proof. The verifier sees the amount, the commitment and a proof that they match. It never receives a payment blinding, balance blinding, signing key or wallet seed. Reject the old 80-byte pair format.
- For one selected amount per quote, check the signed minimum and maximum. For a maker selling base use ceil(baseAtoms × numerator / denominator) and for a maker buying base use floor. Compare actual quote atoms to this exact rounded amount. Reject zero, invalid denominators and out-of-range results. The fixture uses u128 products with quotient and remainder. A better-price policy would separately need its own inequality and reporting rule.

### Disclosed amount without a disclosed blinding

A normal confidential payment uses the [Tokens wallet's fresh random payment blinding](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/rust/confidential/vault/src/lib.rs#L82-L111). Learning the amount does not reveal that scalar. For a commitment `C = amount·G + r·H`, the verifier computes the group point `C − amount·G`. The wallet proves knowledge of its representation `r·H` using [a Schnorr proof of knowledge](https://www.rfc-editor.org/rfc/rfc8235.html) with the [same blinding generator as Tokens](https://docs.rs/bulletproofs/5.0.0/bulletproofs/struct.PedersenGens.html). The scalar stays out of the proof. A successful proof certifies the numerical value of this commitment under the usual commitment assumptions. Authorization and the validity of the wallet transition remain separate checks.

[The Rust adapter](amount.rs) uses [lox-zkp 0.8.4](https://crates.io/crates/lox-zkp/0.8.4). It binds each proof to a domain, the ordered pair digest, the leg, the payment point and the disclosed atom amount. Both wallets must have agreed on the pair digest before creating their proofs. Each proves its own leg independently. The verifier rejects zero amounts, zero masks, wrong lengths, invalid points and noncanonical proof scalars. The two plaintext amounts are in optional evidence only.

| Per leg | Bytes |
|---|---:|
| Amount in atoms, little-endian u64 | 8 |
| Compact proof challenge | 32 |
| Compact proof response | 32 |
| Total per leg | 72 |
| Total for the two legs | 144 |

This is incremental to the quote, signatures and existing debit evidence. Proof holders can still retain or publish the amounts. The existing encrypted payment notes continue to let the intended recipient recover the payment opening for credit. The new verification path does not expose that opening to block verifiers. There is no change to Tokens' encrypted notes or its public conversion path.

The experiment is native Rust. The wallet entropy source, WASM compatibility, proof cost and independent review of protocol composition are open integration items. Never reuse the fixture's deterministic secrets or test envelopes for real payments.

## Atomic settlement remains an integration requirement

[The ledger](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/rust/confidential/ledger/src/lib.rs#L121-L190) creates a cancelable payment. Two debits alone can leave either party exposed. In the first live prototype require both private sends and both recipient acceptances in the same transaction. Use an exact link to each payment created by the corresponding prior send. Today's [ctSettle](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/rust/tokens/src/lib.rs#L368-L396) takes a numeric ID allocated by a per-token counter at runtime. Do not predict an ID or accept an unrelated pending payment. A generic reference to a prior send or an equivalent checked local binding needs integration work. Both recipients must have checked their encrypted notes and prepared recoverable sealed credit state. The service checks envelope shape. Wallet recovery requires more than a valid point.

A pre-signed min/max quote can remain useful for discovery and selection. An actual debit commits to the exact payment, encrypted notes, recipient key, old balance and revision. The taker cannot independently resize an already constructed debit proof. A maker can go offline after preparing an exact authorization and the required credit material. Any relevant wallet update may make it stale. For a fresh arbitrary size, have the maker wallet finish the exact plan after the taker selects it.

## Disclosure boundary

[Psibase's proof section](https://github.com/gofractally/psibase/blob/2a384709f0e3a5e78e26756a0abf499eed9758c0/rust/psibase/src/block.rs#L1092-L1129) can be omitted while retaining the block ID. The transaction and claims remain. [Explorer](https://github.com/gofractally/psibase/blob/2a384709f0e3a5e78e26756a0abf499eed9758c0/packages/user/Explorer/src/Explorer.cpp#L23-L35) exposes headers and row sizes. [Peer negotiation](https://github.com/gofractally/psibase/blob/2a384709f0e3a5e78e26756a0abf499eed9758c0/doc/consensus/block-sections.md#L364-L391) allows proof-bearing peers, including nonsigning nodes. The documented Rust default is keep. Limiting who can request full blocks would be an additional network policy.

Tokens stores commitments, sealed balances, encrypted notes, parties and status. The [existing deposit and withdrawal path](https://github.com/gofractally/tokens/blob/1e9867c1daddbf1550935366ef0d0c46b23324a1/tools/confidential/SERVICES.md#L74-L99) exposes public conversion amounts. A fresh deposit immediately followed by one exact-size trade can compromise practical privacy. The original public-volume tape and history experiment are separate profiles. Neither is suitable for this privacy target. Test actual retained rows and state deltas, query responses, failed events, traces, logs, broker persistence and proof-stripped blocks before claiming deployment privacy.

## Reproduce the seven checks

Use the pinned Tokens checkout above and [PSIO c950403](https://github.com/gofractally/psio/tree/c9504032f069cdb49c6d6b7f6cf6a7add4a0413d). The script stages their tracked sources in a temporary Cargo workspace. Tested with Rust 1.100.

```sh
TOKENS=/path/to/tokens PSIO=/path/to/psio sh test.sh --locked
```

The tests exercise the real commitment-proof and tokens-ct-ledger crates with synthetic balances, deterministic debit fixtures, randomly generated Schnorr proofs and inert envelopes. They cover the wrong rate despite two valid proofs, tampering, rounding, invalidation and cancelability. They do not test signature authorization, encrypted-note recovery, WASM metering, four-action atomic delivery, pruning, or a deployed node.
