//! Regtest only. The isolated Bitcoin Core instance selects and validates
//! headers in this harness. A deployment must get them from btcrelay.check.
use bitcoin::{
    hashes::Hash,
    secp256k1::{Message, Secp256k1},
    sighash::{EcdsaSighashType, SighashCache},
    Amount, CompressedPublicKey, OutPoint, ScriptBuf, Transaction,
};
use btcbridge_core::{bitcoin, decode, header, prove_transaction};
use serde::Deserialize;
use std::io;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Request {
    Refund {
        raw: String,
        anchor: String,
        value: u64,
        script: String,
        refund: String,
        height: u32,
        fee: u64,
    },
    Prove {
        raw: String,
        anchor: String,
        payment: String,
        block: String,
        header: String,
        path: Vec<String>,
        index: u32,
    },
}
fn run(q: Request) -> Option<&'static str> {
    match q {
        Request::Refund {
            raw,
            anchor,
            value,
            script,
            refund,
            height,
            fee,
        } => {
            let tx: Transaction = decode(&raw, 4096).ok()?;
            let prev = ScriptBuf::from_hex(&script).ok()?;
            let i = tx.input.first()?;
            if tx.input.len() != 1
                || tx.output.len() != 1
                || i.previous_output != anchor.parse::<OutPoint>().ok()?
                || !i.script_sig.is_empty()
                || i.witness.len() != 2
                || i.sequence.to_consensus_u32() != 0xfffffffe
                || tx.lock_time.to_consensus_u32() != height
                || height >= 500_000_000
                || tx.output[0].value.to_sat() != value.checked_sub(fee)?
                || tx.output[0].script_pubkey != ScriptBuf::from_hex(&refund).ok()?
            {
                return None;
            }
            let key = CompressedPublicKey::from_slice(&i.witness[1]).ok()?;
            if ScriptBuf::new_p2wpkh(&key.wpubkey_hash()) != prev {
                return None;
            }
            let sig = bitcoin::ecdsa::Signature::from_slice(&i.witness[0]).ok()?;
            if sig.sighash_type != EcdsaSighashType::All {
                return None;
            }
            let hash = SighashCache::new(&tx)
                .p2wpkh_signature_hash(0, &prev, Amount::from_sat(value), sig.sighash_type)
                .ok()?;
            Secp256k1::verification_only()
                .verify_ecdsa(
                    &Message::from_digest(hash.to_byte_array()),
                    &sig.signature,
                    &key.0,
                )
                .ok()?;
            Some("valid")
        }
        Request::Prove {
            raw,
            anchor,
            payment,
            block,
            header: bytes,
            path,
            index,
        } => {
            let h = header(&bytes).ok()?;
            if h.block_hash().to_string() != block {
                return None;
            }
            let tx = prove_transaction(&raw, &h, &path, index).ok()?;
            let point = anchor.parse::<OutPoint>().ok()?;
            if !tx.input.iter().any(|i| i.previous_output == point) {
                return None;
            }
            Some(if tx.compute_txid().to_string() == payment {
                "paid"
            } else {
                "refunded"
            })
        }
    }
}
fn main() {
    let request = serde_json::from_reader(io::stdin().lock()).expect("invalid regtest request");
    println!("{}", run(request).expect("regtest evidence rejected"));
}
