//! Compatibility experiment. The fixture assumes that the maker has signed the
//! exact pair and both parties checked their incoming notes. No account authority,
//! proof confidentiality, encryption or chain execution is simulated here.
#![cfg(test)]
mod amount;
mod funds;
use amount::{verify_amount, wallet_prove, Side, BYTES};
use commitment_proof::{blind, commit, sub, verify_evidence, Point};
use sha2::{Digest, Sha256};
use tokens_ct_ledger::{Balance, Debit, Payment, ACCEPT, CANCEL};
use zeroize::Zeroizing;

#[derive(Clone, Copy)]
struct Terms {
    // Assume authenticated by the existing Pit quote layer.
    min: u64,
    max: u64,
    numerator: u64,
    denominator: u64,
    maker_sells: bool,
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
    disclosure: &[u8],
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
    if disclosure.len() != 2 * BYTES {
        return false;
    }
    let (left, right) = disclosure.split_at(BYTES);
    let Some(base) = verify_amount(&expected, Side::Base, x.payment, left) else {
        return false;
    };
    let Some(quote) = verify_amount(&expected, Side::Quote, y.payment, right) else {
        return false;
    };
    pair_digest(context, x.digest(), y.digest()) == expected
        && verify_evidence(&x.digest(), &a.evidence)
        && verify_evidence(&y.digest(), &b.evidence)
        && check_price(price, base, quote)
}

// Test-wallet state is separate from the public Leg and never sent to matches().
struct WalletLeg {
    leg: Leg,
    amount: u64,
    mask: Zeroizing<[u8; 32]>,
}

impl WalletLeg {
    fn disclose(&self, pair: &[u8; 32], side: Side) -> [u8; BYTES] {
        wallet_prove(pair, side, self.leg.change.payment, self.amount, &self.mask).unwrap()
    }
}
fn disclosure(a: &WalletLeg, b: &WalletLeg, d: &[u8; 32]) -> Vec<u8> {
    // Independent wallet calls. Each receives only its own opening and a
    // binding to both legs, and the assembler receives only the two proofs.
    [a.disclose(d, Side::Base), b.disclose(d, Side::Quote)].concat()
}

fn leg(owner: u64, to: u64, token: u32, amount: u64, seed: u8) -> WalletLeg {
    // Fixed inputs and inert envelopes for repeatable ledger tests only.
    let old_blind = blind([seed; 64]);
    let mask = Zeroizing::new(blind([seed + 1; 64]));
    let mut old = Balance::register(owner, token, vec![2; 33]).unwrap();
    old.revision = 8;
    old.point = commit(100_000, old_blind).unwrap();
    let payment = commit(amount, *mask).unwrap();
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
        .prove(100_000, old_blind, amount, *mask, [seed + 2; 32])
        .unwrap();
    WalletLeg {
        leg: Leg {
            old,
            change,
            evidence: claim.evidence(&proof),
        },
        amount,
        mask,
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
fn independently_proved_amounts_bind_both_legs() {
    let a = leg(1, 2, 10, 37, 11);
    let b = leg(2, 1, 20, 56, 21);
    let d = digest(&a.leg, &b.leg);
    let data = disclosure(&a, &b, &d);
    assert_eq!(data.len(), 144);
    assert_eq!(
        verify_amount(&d, Side::Base, a.leg.change.payment, &data[..BYTES]),
        Some(37)
    );
    assert_eq!(
        verify_amount(&d, Side::Quote, b.leg.change.payment, &data[BYTES..]),
        Some(56)
    );
    assert!(matches(&a.leg, &b.leg, CTX, d, TERMS, &data));
    assert!(a.leg.submit(17).is_ok() && b.leg.submit(19).is_ok());
}
#[test]
fn two_valid_debit_proofs_are_insufficient_for_a_swap() {
    let a = leg(1, 2, 10, 37, 31);
    let b = leg(2, 1, 20, 55, 41);
    assert!(a.leg.submit(1).is_ok() && b.leg.submit(1).is_ok());
    let d = digest(&a.leg, &b.leg);
    let mut data = disclosure(&a, &b, &d);
    assert!(!matches(&a.leg, &b.leg, CTX, d, TERMS, &data));
    data[BYTES..BYTES + 8].copy_from_slice(&56u64.to_le_bytes());
    assert!(!matches(&a.leg, &b.leg, CTX, d, TERMS, &data));
}
#[test]
fn refuses_changed_amount_payment_side_or_pair() {
    let a = leg(1, 2, 10, 37, 17);
    let b = leg(2, 1, 20, 56, 27);
    let d = digest(&a.leg, &b.leg);
    let p = a.leg.change.payment;
    let bytes = a.disclose(&d, Side::Base);
    assert!(verify_amount(&d, Side::Quote, p, &bytes).is_none());
    assert!(verify_amount(&d, Side::Base, b.leg.change.payment, &bytes).is_none());
    let other = digest(&a.leg, &leg(2, 1, 20, 56, 39).leg);
    assert!(verify_amount(&other, Side::Base, p, &bytes).is_none());
    assert!(wallet_prove(&d, Side::Base, p, 38, &a.mask).is_none());
    assert!(wallet_prove(&d, Side::Base, p, 37, &b.mask).is_none());
    for pos in [0, 7, 8, 39, 40, 71] {
        let mut altered = bytes;
        altered[pos] ^= 1;
        assert!(verify_amount(&d, Side::Base, p, &altered).is_none());
    }
}
#[test]
fn fail_closed_on_degenerate_input_and_wrong_encodings() {
    let a = leg(1, 2, 10, 37, 65);
    let b = leg(2, 1, 20, 56, 72);
    let d = digest(&a.leg, &b.leg);
    let bytes = a.disclose(&d, Side::Base);
    let p = a.leg.change.payment;
    assert!(verify_amount(&d, Side::Base, p, &bytes[..BYTES - 1]).is_none());
    assert!(verify_amount(&d, Side::Base, p, &[0; BYTES + 1]).is_none());
    assert!(verify_amount(&d, Side::Base, p, &[255; BYTES]).is_none());
    assert!(verify_amount(&d, Side::Base, [255; 32], &bytes).is_none());
    assert!(wallet_prove(&d, Side::Base, commit(0, *a.mask).unwrap(), 0, &a.mask).is_none());
    assert!(wallet_prove(&d, Side::Base, commit(37, [0; 32]).unwrap(), 37, &[0; 32]).is_none());
    let legacy = [0; 80];
    assert!(!matches(&a.leg, &b.leg, CTX, d, TERMS, &legacy));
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
    let mut a = leg(1, 2, 10, 37, 51).leg;
    a.old.revision += 1;
    assert!(a.submit(1).is_err());
    a.old.revision -= 1;
    a.change.receiver_note[1] ^= 1;
    assert!(a.submit(1).is_err());
}
#[test]
fn debit_creates_a_cancelable_payment_until_accepted() {
    let a = leg(1, 2, 10, 37, 61).leg;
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
