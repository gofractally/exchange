//! Public-room stream. A nonzero id introduces this subscription. Subsequent
//! updates only change assigned neighbors or carry addressed signaling.
use psio::{JsonText, PsszPack, PsszUnpack, ToPsszSchema};
#[derive(Clone, Debug, PsszPack, PsszUnpack, JsonText, ToPsszSchema)]
pub struct Signal {
    /// Destination on send, source on receive.
    pub peer: u64,
    pub attempt: u64,
    pub answer: bool,
    #[psio(max = 3800)]
    pub description: String,
}
#[derive(Clone, Debug, PsszPack, PsszUnpack, JsonText, ToPsszSchema)]
pub struct Join {
    #[psio(max = 31)]
    pub room: String,
    pub key: Vec<u8>,
}
#[derive(Clone, Debug, PartialEq, PsszPack, PsszUnpack, JsonText, ToPsszSchema)]
pub struct Member {
    pub id: u64,
    pub key: Vec<u8>,
}
#[derive(Clone, Debug, PsszPack, PsszUnpack, JsonText, ToPsszSchema)]
pub struct PeerUpdate {
    pub id: u64,
    pub peers: Vec<Member>,
    pub removed: Vec<u64>,
    pub signals: Vec<Signal>,
}
