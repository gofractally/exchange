//! Verify host::app_sign statements via the public Contacts service.
//! The content serializer and expected origin belong to the application.
//! Treat only CURRENT as authorization to accept a new message. An archive
//! may also recognize HISTORICAL, which gives no evidence of signing time.

use psibase::{account, get_service, native, sha256, AccountNumber, MethodNumber};

pub const INVALID: u8 = 0;
pub const CURRENT: u8 = 1;
pub const HISTORICAL: u8 = 2;

/// The proof is u32 little-endian root version followed by a K1 signature.
/// The inner hash authenticates the root version as well as the entire PSSZ
/// payload. The vault binds the chain, signer, source app and typed context.
pub fn verify_at(
    author: AccountNumber,
    app: AccountNumber,
    context: &[u8],
    payload: &[u8],
    proof: &[u8],
) -> u8 {
    if proof.len() != 68 || context.is_empty() || context.len() > 256 {
        return INVALID;
    }
    let version = u32::from_le_bytes(proof[..4].try_into().unwrap());
    if version == 0 || author.value == 0 || app.value == 0 {
        return INVALID;
    }
    let digest = sha256(&psio::to_pssz(&(version, payload.to_vec())));
    let request = psio::to_pssz(&(
        author,
        app,
        version,
        context.to_vec(),
        digest,
        proof[4..].to_vec(),
    ));
    match native::call(
        get_service(),
        account!("contacts"),
        MethodNumber::from("verifyApp"),
        &request,
        0,
    ) {
        Ok(bytes) if bytes.as_slice() == [CURRENT] => CURRENT,
        Ok(bytes) if bytes.as_slice() == [HISTORICAL] => HISTORICAL,
        _ => INVALID,
    }
}

pub fn verify(
    author: AccountNumber,
    app: AccountNumber,
    context: &[u8],
    payload: &[u8],
    proof: &[u8],
) -> bool {
    verify_at(author, app, context, payload, proof) == CURRENT
}
