//! Vault statements v1. Copy this file alongside an app's client plugin.
//! The caller supplies the PSSZ payload and a fixed message-type/version.
//! The author, chain and signing application come exclusively from the host.
#![allow(dead_code)]
use psibase_client_plugin::{self as pcp, host, Error, Remote, Result};
use psio::{from_pssz, to_pssz};

pub const CURRENT: u8 = 1;
pub const HISTORICAL: u8 = 2;
pub const PUBLIC: &[u8] = b"chat.public-message.v1";

fn number(account: &str) -> Result<u64> {
    pcp::AccountNumber::from_text(account)
        .map(|id| id.value)
        .ok_or_else(|| Error::new("Invalid statement identity"))
}

fn digest(version: u32, payload: &[u8]) -> [u8; 32] {
    psibase::sha256(&to_pssz(&(version, payload.to_vec())))
}

pub async fn signing_key(author: &str, app: &str) -> Result<(u32, Vec<u8>)> {
    let reply = Remote::new("contacts")
        .call_raw("signing_key", to_pssz(&(author, app)))
        .await?;
    from_pssz(&reply).map_err(|_| Error::new("Invalid signing directory response"))
}

/// The 68-byte receipt is a fixed PSSZ version and compact low-S K1 signature.
/// Keep it with the exact original payload. Repeated messages need distinct IDs.
pub async fn sign(context: &[u8], payload: &[u8]) -> Result<Vec<u8>> {
    let (user, app, chain) = (host::user(), host::service(), host::chain());
    if user.is_empty()
        || app.is_empty()
        || chain.len() != 64
        || context.is_empty()
        || context.len() > 256
    {
        return Err(Error::new("Sign in with Vault to sign this message"));
    }
    let same = || host::user() == user && host::chain() == chain && host::service() == app;
    let (version, expected) = signing_key(&user, &app).await?;
    if version == 0 || expected.len() != 33 {
        return Err(Error::new(
            "Publish your Vault signing key before sending messages",
        ));
    }
    if !same() {
        return Err(Error::new("Signing account or network changed"));
    }
    let request = host::SignItem {
        digest: digest(version, payload).to_vec(),
        context: context.to_vec(),
    };
    let mut signatures = host::app_sign(expected, vec![request]).await?;
    if !same() || signatures.len() != 1 || signatures[0].len() != 64 {
        return Err(Error::new(
            "Vault could not sign this message for the active account",
        ));
    }
    let mut proof = Vec::with_capacity(68);
    proof.extend_from_slice(&version.to_le_bytes());
    proof.append(&mut signatures[0]);
    Ok(proof)
}

/// Public verification. The expected original app is independent of the
/// verifier. Only a digest crosses this boundary, including for private mail.
pub async fn verify_at(
    author: &str,
    app: &str,
    context: &[u8],
    payload: &[u8],
    proof: &[u8],
) -> Result<u8> {
    if proof.len() != 68 || context.is_empty() || context.len() > 256 {
        return Ok(0);
    }
    let version = u32::from_le_bytes(proof[..4].try_into().unwrap());
    if version == 0 {
        return Ok(0);
    }
    let chain = host::chain();
    let args = to_pssz(&(
        number(author)?,
        number(app)?,
        version,
        context.to_vec(),
        digest(version, payload),
        proof[4..].to_vec(),
    ));
    let reply = Remote::new("contacts")
        .call_raw("verify_app", args)
        .await?;
    if host::chain() != chain {
        return Err(Error::new("Verification network changed"));
    }
    match reply.as_slice() {
        [status @ 0..=2] => Ok(*status),
        _ => Err(Error::new("Invalid verification response")),
    }
}

pub async fn verify(
    author: &str,
    app: &str,
    context: &[u8],
    payload: &[u8],
    proof: &[u8],
) -> Result<bool> {
    Ok(verify_at(author, app, context, payload, proof).await? == CURRENT)
}

fn nonce() -> Result<[u8; 16]> {
    let mut bytes = [0u8; 16];
    #[cfg(target_arch = "wasm32")]
    {
        #[link(wasm_import_module = "wasi_snapshot_preview1")]
        extern "C" {
            fn random_get(ptr: *mut u8, size: usize) -> i32;
        }
        if unsafe { random_get(bytes.as_mut_ptr(), bytes.len()) } != 0 {
            return Err(Error::new("Message ID unavailable"));
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::io::Read;
        std::fs::File::open("/dev/urandom")
            .and_then(|mut f| f.read_exact(&mut bytes))
            .map_err(|_| Error::new("Message ID unavailable"))?;
    }
    Ok(bytes)
}

pub async fn public_line(
    owner: &str,
    room: &str,
    via: &str,
    target: u64,
    text: &str,
) -> Result<Vec<u8>> {
    if via != host::service() || text.trim() != text || text.is_empty() || text.len() > 240 {
        return Err(Error::new("Invalid public statement"));
    }
    let id = nonce()?;
    let body = to_pssz(&(
        number(owner)?,
        room,
        number(&host::user())?,
        number(via)?,
        target,
        id,
        text,
    ));
    let mut receipt = id.to_vec();
    receipt.extend(sign(PUBLIC, &body).await?);
    Ok(receipt)
}
