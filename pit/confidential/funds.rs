//! Off-chain RFQ preflight experiment only. The test independently supplies a
//! trusted row projection to the verifier. Never trust a prover-supplied row.
//! No private wallet snapshot, encrypted notes or debit are sent to a peer.
use commitment_proof::{blind, commit, explicit, sub, Blind, Claim, Point, PROOF_SIZE, ZERO};
use sha2::{Digest, Sha256};

#[derive(Clone, Copy)]
struct Current {
    chain: [u8; 32],
    owner: u64,
    token: u32,
    revision: u64,
    point: Point,
}

#[derive(Clone, Copy)]
struct Request {
    // Authenticated quote binds both token IDs, participants, side, terms and chosen size.
    quote: [u8; 32],
    peer: u64,
    nonce: [u8; 32],
    deadline: u64,
    required: u64, // independently computed outgoing atoms including applicable costs
}

fn statement(row: Current, req: Request) -> Option<Claim> {
    if req.required == 0
        || req.peer == row.owner
        || req.peer == 0
        || row.owner == 0
        || row.token == 0
    {
        return None;
    }
    let context = Sha256::new()
        .chain_update(b"pit/ct/rfq-funds-only/v1\0")
        .chain_update(row.chain)
        .chain_update(row.owner.to_le_bytes())
        .chain_update(row.token.to_le_bytes())
        .chain_update(row.revision.to_le_bytes())
        .chain_update(req.quote)
        .chain_update(req.peer.to_le_bytes())
        .chain_update(req.nonce)
        .chain_update(req.deadline.to_le_bytes())
        .finalize()
        .into();
    let payment = explicit(req.required);
    Some(Claim {
        context,
        old: row.point,
        payment,
        new: sub(row.point, payment)?,
        // Reuse the library's fixed-amount mode. This never constructs a
        // Tokens withdrawal, a signed transaction, or spendable evidence.
        withdrawal: req.required,
    })
}

// In deployment the Vault would check consent, freshness and masking history
// and generate fresh private randomness. All seeds below are test inputs.
fn prepare(
    row: Current,
    req: Request,
    balance: u64,
    mask: Blind,
    entropy: [u8; 32],
) -> Option<Vec<u8>> {
    if mask == ZERO || commit(balance, mask)? != row.point {
        return None;
    }
    statement(row, req)?.prove(balance, mask, req.required, ZERO, entropy)
}

fn check(current: Current, expected: Request, now: u64, proof: &[u8]) -> bool {
    now < expected.deadline && statement(current, expected).is_some_and(|c| c.verify(proof))
}

fn fixture() -> (Current, Request, Blind) {
    let mask = blind([11; 64]);
    let row = Current {
        chain: [7; 32],
        owner: 12,
        token: 42,
        revision: 8,
        point: commit(100_000, mask).unwrap(),
    };
    let req = Request {
        quote: [3; 32],
        peer: 14,
        nonce: [4; 32],
        deadline: 1010,
        required: 37,
    };
    (row, req, mask)
}

#[test]
fn private_quote_checks_only_the_chosen_threshold() {
    let (row, req, mask) = fixture();
    for (i, required) in [1, 37, 100_000].into_iter().enumerate() {
        let requested = Request { required, ..req };
        let proof = prepare(row, requested, 100_000, mask, [20 + i as u8; 32]).unwrap();
        assert_eq!(proof.len(), PROOF_SIZE);
        assert!(check(row, requested, 1001, &proof));
    }
    for required in [0, 100_001] {
        assert!(prepare(row, Request { required, ..req }, 100_000, mask, [23; 32]).is_none());
    }
    let public = Current {
        point: explicit(100_000),
        ..row
    };
    assert!(prepare(public, req, 100_000, ZERO, [24; 32]).is_none());
}

#[test]
fn requires_independent_current_state_and_the_exact_private_request() {
    let (row, req, mask) = fixture();
    let mut proof = prepare(row, req, 100_000, mask, [25; 32]).unwrap();
    for changed in [
        Current {
            chain: [9; 32],
            ..row
        },
        Current { owner: 42, ..row },
        Current { token: 18, ..row },
        Current { revision: 9, ..row },
        Current {
            point: commit(100_001, mask).unwrap(),
            ..row
        },
    ] {
        assert!(!check(changed, req, 1001, &proof));
    }
    for changed in [
        Request {
            quote: [5; 32],
            ..req
        },
        Request { peer: 15, ..req },
        Request {
            nonce: [8; 32],
            ..req
        },
        Request {
            deadline: 1011,
            ..req
        },
        Request {
            required: 36,
            ..req
        },
    ] {
        assert!(!check(row, changed, 1001, &proof));
    }
    assert!(!check(row, req, req.deadline, &proof));
    proof[10] ^= 1;
    assert!(!check(row, req, 1001, &proof));
}

#[test]
fn separate_valid_proofs_do_not_reserve_funds() {
    let (row, req, mask) = fixture();
    for peer in [14, 15] {
        let q = Request {
            peer,
            required: 90_000,
            ..req
        };
        let proof = prepare(row, q, 100_000, mask, [peer as u8; 32]).unwrap();
        assert!(check(row, q, 1001, &proof));
    }
    // Both checks passed against the same 100,000 atoms.
}
