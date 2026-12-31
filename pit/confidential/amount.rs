//! Reference adapter for a disclosed payment amount. A wallet alone supplies
//! its secret to the prover. The verifier consumes a fixed 72-byte payload.
use bulletproofs::PedersenGens;
use commitment_proof::{commit, explicit, sub, Blind, Point, ZERO};
use curve25519_dalek::{ristretto::CompressedRistretto, scalar::Scalar};
use lox_zkp::{
    toolbox::{prover::Prover, verifier::Verifier, SchnorrCS},
    CompactProof, Transcript,
};
use zeroize::Zeroizing;

#[derive(Clone, Copy)]
#[repr(u8)]
pub enum Side {
    Base = 0,
    Quote = 1,
}

pub const BYTES: usize = 8 + 32 + 32;
const STATEMENT: &[u8] = b"pit/ct/disclosed-amount/v1";

fn transcript(pair: &[u8; 32], side: Side, payment: Point, amount: u64) -> Transcript {
    let mut t = Transcript::new(b"pit/ct/amount-check/v1");
    t.append_message(b"pair", pair);
    t.append_message(b"side", &[side as u8]);
    t.append_message(b"payment", &payment);
    t.append_u64(b"atoms", amount);
    t
}

fn scalar(bytes: &[u8]) -> Option<Scalar> {
    Scalar::from_canonical_bytes(bytes.try_into().ok()?).into()
}

fn public_point(payment: Point, amount: u64) -> Option<CompressedRistretto> {
    if amount == 0 {
        return None;
    }
    let bytes = sub(payment, explicit(amount))?;
    // Pit accepts only confidential payments with nonzero masks.
    if bytes == ZERO {
        return None;
    }
    Some(CompressedRistretto(bytes))
}

pub fn wallet_prove(
    pair: &[u8; 32],
    side: Side,
    payment: Point,
    amount: u64,
    mask: &Blind,
) -> Option<[u8; BYTES]> {
    if commit(amount, *mask)? != payment {
        return None;
    }
    let public = public_point(payment, amount)?.decompress()?;
    let mut t = transcript(pair, side, payment, amount);
    let mut prover = Prover::new(STATEMENT, &mut t);
    let witness = Zeroizing::new(scalar(mask)?);
    let r = prover.allocate_scalar(b"mask", *witness);
    let (h, _) = prover.allocate_point(b"H", PedersenGens::default().B_blinding);
    let (p, _) = prover.allocate_point(b"residual", public);
    prover.constrain(p, vec![(r, h)]);
    let proof = prover.prove_compact();
    let mut bytes = [0u8; BYTES];
    bytes[..8].copy_from_slice(&amount.to_le_bytes());
    bytes[8..40].copy_from_slice(proof.challenge.as_bytes());
    bytes[40..].copy_from_slice(proof.responses.first()?.as_bytes());
    Some(bytes)
}

pub fn verify_amount(pair: &[u8; 32], side: Side, payment: Point, bytes: &[u8]) -> Option<u64> {
    if bytes.len() != BYTES {
        return None;
    }
    let amount = u64::from_le_bytes(bytes[..8].try_into().ok()?);
    let public = public_point(payment, amount)?;
    let proof = CompactProof {
        challenge: scalar(&bytes[8..40])?,
        responses: vec![scalar(&bytes[40..])?],
    };
    let mut t = transcript(pair, side, payment, amount);
    let mut verifier = Verifier::new(STATEMENT, &mut t);
    let r = verifier.allocate_scalar(b"mask");
    let h = verifier
        .allocate_point(b"H", PedersenGens::default().B_blinding.compress())
        .ok()?;
    let p = verifier.allocate_point(b"residual", public).ok()?;
    verifier.constrain(p, vec![(r, h)]);
    verifier.verify_compact(&proof).ok()?;
    Some(amount)
}
