use psio::{JsonText, PsszPack, PsszUnpack, ToPsszSchema};
// SDP is only signaling. All market data runs on the binary RTC channel.
#[derive(Debug, Clone, PartialEq, Eq, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct Signal {
    pub answer: bool,
    pub nonce: u64,
    pub recipient: String,
    #[psio(max = 3500)]
    pub sdp: String,
}
#[derive(Debug, Clone, PartialEq, Eq, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct Introduction {
    pub signal: Signal,
    pub proof: Vec<u8>,
}
psibase_client_plugin::messages! {
    pub enum Wire: app="pit", version=1 {
        clear Introduce("introduce") => Introduction, max=4000;
    }
}
