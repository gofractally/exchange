//! V1 of the public room rendezvous. Only connection descriptions pass here.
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
pub struct Poll {
    #[psio(max = 31)]
    pub room: String,
    pub key: Vec<u8>,
    pub session: Vec<u8>,
    pub leave: bool,
    #[psio(max = 8)]
    pub send: Vec<Signal>,
}
#[derive(Clone, Debug, PsszPack, PsszUnpack, JsonText, ToPsszSchema)]
pub struct Member {
    pub id: u64,
    pub key: Vec<u8>,
}
#[derive(Clone, Debug, PsszPack, PsszUnpack, JsonText, ToPsszSchema)]
pub struct Roster {
    pub id: u64,
    pub members: Vec<Member>,
    pub inbox: Vec<Signal>,
}
