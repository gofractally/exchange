//! Chat public room client. Copy this binding unchanged into a pinned app
//! that cannot link chat-client-api. Include statement.rs and the Psibase and PSIO crates.
#![allow(dead_code)]
use psibase_client_plugin::{self as pcp, host, live::Live, method, Error, Remote, Result};
use psio::{PsszPack, PsszUnpack};

pub const LIVE: &[u8; 4] = b"AR01";
/// The extended timeline includes the parent ID and the current reactions.
pub const LIVE_ENHANCED: &[u8; 4] = b"AR02";
pub const SERVICE: &str = "chat";

#[derive(Clone, Debug, PartialEq, PsszPack, PsszUnpack)]
pub struct Message {
    pub id: u64,
    pub author: String,
    pub via: String,
    pub sent: u32,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, PsszPack, PsszUnpack)]
pub struct Page {
    pub exists: bool,
    pub closed: bool,
    pub messages: Vec<Message>,
}

/// The text-only Message and Page remain unchanged for AR01 readers.
#[derive(Clone, Debug, PartialEq, PsszPack, PsszUnpack)]
pub struct EnhancedMessage {
    pub id: u64,
    pub author: String,
    pub via: String,
    pub sent: u32,
    pub text: String,
    /// Zero for a top-level post. The parent may have left the feed.
    pub reply_to: u64,
    pub reactions: Vec<(String, u8)>,
}

#[derive(Clone, Debug, PartialEq, PsszPack, PsszUnpack)]
pub struct EnhancedPage {
    pub exists: bool,
    pub closed: bool,
    pub messages: Vec<EnhancedMessage>,
}

/// The complete public post shown in Chat's own consent sheet.
#[derive(Clone, Debug, PartialEq, PsszPack, PsszUnpack, psio::ToPsszSchema, psio::JsonText)]
pub struct RoomRequest {
    pub user: String,
    pub app: String,
    pub owner: String,
    pub room: String,
    pub text: String,
}

pcp::interface! {
    pub trait Api = "chat.rooms" {
        /// Review an own-room post. Its originating plugin signs it through Vault.
        fn prepare_room_post(room: String, text: String);
        /// Direct submission from Chat's own signed-in view.
        /// Other apps should use the post_to_room helper below.
        fn post_to_room(owner: String, room: String, text: String) -> String;
        /// Chat's own signed-in view only. The origin is always Chat.
        fn reply_to_room(owner: String, room: String, target: u64, text: String) -> String;
        /// Chat's own signed-in view only. Zero clears, 1 through 6 select a reaction.
        fn react_in_room(owner: String, room: String, target: u64, emoji: u8) -> String;
        /// Ask Civility to present a report for an exact post in the caller's own room.
        fn report_room_post(room: String, target: u64, author: String) -> bool;
        /// An independently signed line from a live, ephemeral app session.
        /// Empty proof means testimony. Only Civility's approval can submit it.
        fn report_live_message(author: String, text: String, proof: Vec<u8>) -> bool;
        /// Chat adds one post to the caller's transaction after an explicit decision.
        fn request_room_post(owner: String, room: String, text: String, proof: Vec<u8>);
        /// Only Chat's own view can inspect or decide a pending post.
        fn room_request(id: String) -> RoomRequest;
        fn decide_room_post(id: String, approve: bool);
    }
}

/// Subscribe without joining or creating anything. Dropping the stream
/// cancels Chat's node subscription, including any in-flight snapshot.
pub fn messages(owner: &str, room: &str) -> pcp::Stream<Live> {
    subscribe(LIVE, owner, room)
}

/// Subscribe to EnhancedPage records. Use messages for text-only pages.
pub fn enhanced_messages(owner: &str, room: &str) -> pcp::Stream<Live> {
    subscribe(LIVE_ENHANCED, owner, room)
}

fn subscribe(version: &[u8; 4], owner: &str, room: &str) -> pcp::Stream<Live> {
    let mut query = version.to_vec();
    query.extend(psio::to_pssz(&(owner.to_string(), room.to_string())));
    pcp::live::open(SERVICE, query)
}

/// No author or owner argument. The host signs only the calling app's
/// postRoom(room, text, proof) action. Its service checks app policy and forwards
/// the signed post to chat::postAppRoom, which atomically ensures the room.
pub async fn get_or_create_post(room: String, text: String) -> Result<String> {
    let account = host::user();
    let chain = host::chain();
    if account.is_empty()
        || host::origin() != host::service()
        || host::sender() != pcp::envelope::view_address(&host::service())
    {
        return Err(Error::new("Post from the app's own signed-in view"));
    }
    let text = text.trim().to_owned();
    api::Proxy(Remote::new(SERVICE).timeout(0))
        .prepare_room_post(room.clone(), text.clone())
        .await?;
    let app = host::service();
    let proof = crate::statement::public_line(&app, &room, &app, 0, &text).await?;
    if host::user() != account || host::chain() != chain {
        return Err(Error::new("Account or network changed"));
    }
    let mut tx = host::transaction();
    tx.add(method!("postRoom"), psio::to_pssz(&(room, text, proof)));
    Ok(tx
        .submit()
        .await?
        .id
        .map(psio::to_hex_lower)
        .unwrap_or_default())
}

/// Publish in another app's existing room. The broker holds the call while
/// Chat presents the exact post. Only Chat can add the approved action.
pub async fn post_to_room(owner: String, room: String, text: String) -> Result<String> {
    let user = host::user();
    let chain = host::chain();
    if user.is_empty()
        || host::origin() != host::service()
        || host::sender() != pcp::envelope::view_address(&host::service())
    {
        return Err(Error::new("Post from the app's own signed-in view"));
    }
    let text = text.trim().to_owned();
    let proof = crate::statement::public_line(&owner, &room, &host::service(), 0, &text).await?;
    if user != host::user() || chain != host::chain() {
        return Err(Error::new("Account or network changed"));
    }
    let tx = host::open_transaction().await?;
    let result = api::Proxy(Remote::new(SERVICE).timeout(0))
        .request_room_post(owner, room, text, proof)
        .await;
    if let Err(error) = result {
        let _ = tx.drop().await;
        return Err(error);
    }
    if user != host::user() || chain != host::chain() {
        let _ = tx.drop().await;
        return Err(Error::new("Account or network changed"));
    }
    Ok(tx
        .submit()
        .await?
        .id
        .map(psio::to_hex_lower)
        .unwrap_or_default())
}
