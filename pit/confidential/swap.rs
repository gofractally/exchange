//! Compatibility experiment. The fixture assumes that the maker has signed the
//! exact pair and both parties checked their incoming notes. No account authority,
//! proof confidentiality, encryption or chain execution is simulated here.
#![cfg(test)]
use commitment_proof::{blind, commit, sub, verify_evidence, Blind, Point};
use sha2::{Digest, Sha256};
use tokens_ct_ledger::{Balance, Debit, Payment, ACCEPT, CANCEL};

#[derive(Clone, Copy)]
struct Terms {
    // Assume authenticated by the existing Pit quote layer.
    min: u64,
    max: u64,
    numerator: u64,
    denominator: u64,
    maker_sells: bool,
}

#[derive(Clone, Copy)]
struct Opening {
    amount: u64,
    blind: Blind,
}

fn check_price(terms: Terms, x: u64, y: u64) -> bool {
    if x == 0
        || y == 0
        || x < terms.min
        || x > terms.max
        || terms.denominator == 0
        || terms.numerator == 0
    {
        return false;
    }
    let product = u128::from(x) * u128::from(terms.numerator);
    let d = u128::from(terms.denominator);
    let expected = product / d + u128::from(terms.maker_sells && product % d != 0);
    expected == u128::from(y)
}

// The claim can name the two exact debit statements, in canonical base/quote
// order. The amount witnesses stay in the proof. These fixtures substitute
// a constant for the chain, quote and authorized-pair context.
fn pair_digest(context: [u8; 32], a: Point, b: Point) -> [u8; 32] {
    Sha256::new()
        .chain_update(b"pit/ct/fixture/v1\0")
        .chain_update(context)
        .chain_update(a)
        .chain_update(b)
        .finalize()
        .into()
}

struct Leg {
    old: Balance,
    change: Debit,
    evidence: Vec<u8>,
    opening: Opening,
}

impl Leg {
    fn statement(&self) -> commitment_proof::Claim {
        self.old.claim(&self.change).unwrap()
    }
    fn submit(&self, id: u64) -> tokens_ct_ledger::Result<(Balance, Option<Payment>)> {
        self.old.debit(self.change.clone(), id, |claim| {
            verify_evidence(&claim.digest(), &self.evidence)
        })
    }
}

// This models both static and live checks in one process. In a real app the
// proof checker verifies the pair once. The dynamic policy derives its
// expected digest from the actual roots, independently of the supplied claims.
fn matches(
    a: &Leg,
    b: &Leg,
    context: [u8; 32],
    expected: [u8; 32],
    price: Terms,
    openings: [Opening; 2],
) -> bool {
    if a.old.token == b.old.token
        || a.change.to != b.old.owner
        || b.change.to != a.old.owner
        || a.change.withdrawal != 0
        || b.change.withdrawal != 0
    {
        return false;
    }
    let Ok(x) = a.old.claim(&a.change) else {
        return false;
    };
    let Ok(y) = b.old.claim(&b.change) else {
        return false;
    };
    pair_digest(context, x.digest(), y.digest()) == expected
        && verify_evidence(&x.digest(), &a.evidence)
        && verify_evidence(&y.digest(), &b.evidence)
        && commit(openings[0].amount, openings[0].blind) == Some(x.payment)
        && commit(openings[1].amount, openings[1].blind) == Some(y.payment)
        && check_price(price, openings[0].amount, openings[1].amount)
}

fn leg(owner: u64, to: u64, token: u32, amount: u64, seed: u8) -> Leg {
    // Fixed inputs and inert envelopes for repeatable ledger tests only.
    let old_blind = blind([seed; 64]);
    let opening = Opening {
        amount,
        blind: blind([seed + 1; 64]),
    };
    let mut old = Balance::register(owner, token, vec![2; 33]).unwrap();
    old.revision = 8;
    old.point = commit(100_000, old_blind).unwrap();
    let payment = commit(amount, opening.blind).unwrap();
    let change = Debit {
        token,
        revision: 8,
        to,
        receive_key: vec![3; 33],
        withdrawal: 0,
        payment,
        new: sub(old.point, payment).unwrap(),
        sealed: vec![4; 64],
        sender_note: vec![5; 64],
        receiver_note: vec![6; 64],
    };
    let claim = old.claim(&change).unwrap();
    let proof = claim
        .prove(100_000, old_blind, amount, opening.blind, [seed + 2; 32])
        .unwrap();
    Leg {
        old,
        change,
        evidence: claim.evidence(&proof),
        opening,
    }
}

const TERMS: Terms = Terms {
    min: 20,
    max: 100,
    numerator: 3,
    denominator: 2,
    maker_sells: true,
};
const CTX: [u8; 32] = [7; 32];
fn digest(a: &Leg, b: &Leg) -> [u8; 32] {
    pair_digest(CTX, a.statement().digest(), b.statement().digest())
}
#[test]
fn valid_pair_and_altered_opening() {
    let a = leg(1, 2, 10, 37, 11);
    let b = leg(2, 1, 20, 56, 21);
    let d = digest(&a, &b);
    assert!(matches(&a, &b, CTX, d, TERMS, [a.opening, b.opening]));
    let mut wrong = a.opening;
    wrong.blind = b.opening.blind;
    assert!(!matches(&a, &b, CTX, d, TERMS, [wrong, b.opening]));
    assert!(!matches(&a, &b, [9; 32], d, TERMS, [a.opening, b.opening]));
    assert!(a.submit(17).is_ok() && b.submit(19).is_ok());
}
#[test]
fn two_valid_debit_proofs_are_insufficient_for_a_swap() {
    let a = leg(1, 2, 10, 37, 31);
    let b = leg(2, 1, 20, 55, 41);
    assert!(a.submit(1).is_ok() && b.submit(1).is_ok());
    let d = digest(&a, &b);
    assert!(!matches(&a, &b, CTX, d, TERMS, [a.opening, b.opening]));
    let mut lie = b.opening;
    lie.amount = 56;
    assert!(!matches(&a, &b, CTX, d, TERMS, [a.opening, lie]));
}
#[test]
fn price_boundaries_and_rounding() {
    let buys = Terms {
        maker_sells: false,
        ..TERMS
    };
    assert!(check_price(buys, 37, 55));
    assert!(!check_price(buys, 37, 56));
    assert!(check_price(TERMS, 20, 30) && check_price(TERMS, 100, 150));
    assert!(!check_price(TERMS, 18, 27) && !check_price(TERMS, 102, 153));
    assert!(!check_price(
        Terms {
            numerator: u64::MAX,
            denominator: 1,
            ..TERMS
        },
        100,
        100
    ));
    assert!(!check_price(
        Terms {
            denominator: 0,
            ..TERMS
        },
        37,
        56
    ));
}
#[test]
fn new_wallet_revision_or_altered_note_invalidates_prepared_debit() {
    let mut a = leg(1, 2, 10, 37, 51);
    a.old.revision += 1;
    assert!(a.submit(1).is_err());
    a.old.revision -= 1;
    a.change.receiver_note[1] ^= 1;
    assert!(a.submit(1).is_err());
}
#[test]
fn debit_creates_a_cancelable_payment_until_accepted() {
    let a = leg(1, 2, 10, 37, 61);
    let (sender, pending) = a.submit(21).unwrap();
    let pending = pending.unwrap();
    assert!(pending.can_settle(1, CANCEL));
    assert!(pending.can_settle(2, ACCEPT));
    let recipient = Balance::register(2, 10, vec![3; 33]).unwrap();
    let credited = recipient.settle(0, &pending, ACCEPT, vec![1; 64]).unwrap();
    assert_eq!(credited.point, a.change.payment);
    // Alternative branch from the SAME pending snapshot, not after acceptance.
    let canceled = sender.settle(9, &pending, CANCEL, vec![2; 64]).unwrap();
    assert_eq!(canceled.point, a.old.point);
}
