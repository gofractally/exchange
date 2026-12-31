//! Thin adapter to Tokens' unmodified commitment-proof library. The browser
//! session holds openings for test assets. The verifier sees only evidence.
use commitment_proof::{add, add_blinds, blind, commit, explicit, sub, sub_blinds, Claim, ZERO};
use std::cell::RefCell;
thread_local! {static DATA:RefCell<[u8;2048]>=const{RefCell::new([0;2048])};}
#[no_mangle]
pub extern "C" fn buffer() -> *mut u8 {
    DATA.with(|b| b.borrow_mut().as_mut_ptr())
}
#[no_mangle]
pub extern "C" fn execute(n: usize) -> usize {
    DATA.with(|b| {
        let mut a = b.borrow_mut();
        let answer = a.get(..n).and_then(run);
        a.fill(0);
        if let Some(out) = answer {
            a[..out.len()].copy_from_slice(&out);
            out.len()
        } else {
            0
        }
    })
}
struct Read<'a>(&'a [u8]);
impl Read<'_> {
    fn take<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (left, right) = self.0.split_at_checked(N)?;
        self.0 = right;
        left.try_into().ok()
    }
    fn number(&mut self) -> Option<u64> {
        Some(u64::from_le_bytes(self.take()?))
    }
}
fn run(input: &[u8]) -> Option<Vec<u8>> {
    let mut r = Read(input);
    let op = r.take::<1>()?[0];
    let output = match op {
        0 => explicit(r.number()?).to_vec(),
        1 => commit(r.number()?, r.take()?)?.to_vec(),
        2 => {
            let context = r.take()?;
            let balance = r.number()?;
            let old_blind = r.take()?;
            let amount = r.number()?;
            let mask = blind(r.take()?);
            if mask == ZERO {
                return None;
            }
            let old = commit(balance, old_blind)?;
            let payment = commit(amount, mask)?;
            let claim = Claim {
                context,
                old,
                payment,
                new: sub(old, payment)?,
                withdrawal: 0,
            };
            let proof = claim.prove(balance, old_blind, amount, mask, r.take()?)?;
            let mut out = mask.to_vec();
            out.extend(sub_blinds(old_blind, mask)?);
            out.extend(claim.evidence(&proof));
            out
        }
        3 => {
            let context: [u8; 32] = r.take()?;
            let old: [u8; 32] = r.take()?;
            let c = Claim::decode(&r.take::<136>()?)?;
            if c.context != context
                || c.old != old
                || c.withdrawal != 0
                || c.payment == ZERO
                || !c.verify(&r.take::<736>()?)
            {
                return None;
            }
            [c.new, c.payment].concat()
        }
        4 => add(r.take()?, r.take()?)?.to_vec(),
        5 => add_blinds(r.take()?, r.take()?)?.to_vec(),
        _ => return None,
    };
    if r.0.is_empty() {
        Some(output)
    } else {
        None
    }
}
