//! Typed XIntro service payloads. Open with Join, write one Signal,
//! receive Roster. Nonzero id starts a stream with a full snapshot.
//! Later events carry only additions, removals and addressed signals.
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
pub struct Roster {
    pub id: u64,
    pub members: Vec<Member>,
    pub left: Vec<u64>,
    pub inbox: Vec<Signal>,
}
