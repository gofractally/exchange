mod discovery;

use discovery::{Join, PeerUpdate, Signal};
#[derive(Clone, Debug, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct PublicOffer {
    pub author: String,
    pub packet: Vec<u8>,
}

mod rooms;
mod statement;
use psibase_client_plugin::{
    envelope, host, interface, method, AccountNumber, Error, Remote, Result,
};
use psio::{to_pssz, JsonText, PsszPack, PsszUnpack, ToPsszSchema};
use tokens_client_api as wallet;
#[derive(Clone, Debug, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct Line {
    pub author: String,
    pub text: String,
    pub id: u64,
}
#[derive(Clone, Debug, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct Offer {
    pub chain: [u8; 32],
    pub maker: u64,
    pub auth: u64,
    pub taker: u64,
    pub family: u64,
    pub end: u32,
    pub issued: u32,
    pub until: u32,
    pub sell: u32,
    pub buy: u32,
    pub give: u64,
    pub want: u64,
    pub minimum: u64,
}
#[derive(Clone, Debug, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct Signed {
    pub offer: Offer,
    pub proof: Vec<u8>,
}
// One application message contains the PSSZ of Vec<PublicOffer>. The maker
// proofs are left byte-for-byte intact for the existing single-fill action.
#[derive(Clone, Debug, PsszPack, PsszUnpack, ToPsszSchema, JsonText)]
pub struct Indication {
    pub author: String,
    pub packet: Vec<u8>,
    pub offer: Offer,
}
const CONTEXT: &[u8] = b"pit.offer.v1";
interface! {pub trait Api = "pit" {
 fn login(user:String,service:String,chain:String);
 fn who()->String;
 fn room_open(join:Join)->Vec<u8>;
 fn room_signal(signal:Signal)->Vec<u8>;
 fn room_event(data:Vec<u8>)->PeerUpdate;
 fn public_offer(packet:Vec<u8>)->Vec<u8>;
 fn offer_batch(packets:Vec<Vec<u8>>)->Vec<u8>;
 fn read_batch(data:Vec<u8>)->Vec<Indication>;
 fn read_offer(data:Vec<u8>)->PublicOffer;


 fn offer_payload(offer:Offer)->Vec<u8>;

 fn lines(room:String)->Vec<Line>;
 fn post(room:String,text:String)->String;
 fn wallet_balance(token:u32)->String;
 fn enable(create:bool,key:Vec<u8>,child:u64,assets:Vec<u32>,token:u32,amount:String)->String;
 fn revoke(child:u64)->String;
 fn withdraw(child:u64,token:u32,amount:u64)->String;
 fn quote(offer:Offer,proof:Vec<u8>)->Vec<u8>;
 fn preview(author:String,packet:Vec<u8>)->Offer;
 fn inspect(author:String,packet:Vec<u8>)->Signed;
 fn fill(child:u64,author:String,packet:Vec<u8>,amount:u64,payment:u64)->String;
}}
fn own() -> Result<String> {
    let user = host::user();
    if host::origin() != host::service() || !envelope::is_view(&host::sender()) || user.is_empty() {
        return Err(Error::new("Sign in to Pit through Home"));
    }
    Ok(user)
}
fn child_name(child: u64, parent: &str) -> Result<String> {
    let id =
        AccountNumber::from_text(parent).ok_or_else(|| Error::new("Invalid primary account"))?;
    if child & 255 == 0 || (child & !255u64) != id.value {
        return Err(Error::new("Wrong trading child"));
    }
    Ok(format!("{}+{}", parent, child & 255))
}
fn network(o: &Offer) -> Result<()> {
    if !psio::to_hex_lower(o.chain).eq_ignore_ascii_case(&host::chain())
        || o.sell == o.buy
        || o.family == 0
        || o.minimum == 0
        || o.minimum > o.give
        || o.want == 0
        || o.issued >= o.until
        || o.until - o.issued > 60
        || o.until > o.end
        || o.end - o.issued > 3600
    {
        return Err(Error::new("Invalid network, terms or time window"));
    }
    Ok(())
}
// Parse untrusted market indications without a key lookup or Vault call.
// Only checked() may supply a signed packet to the transaction builder.
fn parse_quote(author: &str, packet: &[u8]) -> Result<Signed> {
    if packet.len() > 256 {
        return Err(Error::new("Oversize quote"));
    }
    let s: Signed = psio::from_pssz(packet).map_err(|_| Error::new("Invalid quote"))?;
    child_name(s.offer.maker, author)?;
    network(&s.offer)?;
    if to_pssz(&s) != packet || !matches!(s.proof.len(), 64 | 68) {
        return Err(Error::new("Invalid quote encoding"));
    }
    Ok(s)
}
fn indications(rows: Vec<PublicOffer>) -> Result<Vec<Indication>> {
    if !(1..=4).contains(&rows.len()) {
        return Err(Error::new("Expected one to four levels"));
    }
    let mut levels: Vec<Indication> = Vec::new();
    for PublicOffer { author, packet } in rows {
        if author.is_empty() || author.len() > 24 {
            return Err(Error::new("Invalid batch author"));
        }
        let o = parse_quote(&author, &packet)?.offer;
        if o.taker != 0
            || levels.iter().any(|v| {
                let p = &v.offer;
                v.author != author
                    || p.maker != o.maker
                    || p.auth != o.auth
                    || p.sell != o.sell
                    || p.buy != o.buy
                    || p.issued != o.issued
                    || p.end != o.end
                    || p.until != o.until
                    || p.family == o.family
            })
        {
            return Err(Error::new("Inconsistent or duplicate offer levels"));
        }
        levels.push(Indication {
            author,
            packet,
            offer: o,
        });
    }
    Ok(levels)
}
async fn checked(author: &str, packet: &[u8]) -> Result<Signed> {
    let who = own()?;
    let s = parse_quote(author, packet)?;
    // Device signatures are checked by the view with WebCrypto and independently
    // on chain by verify-r1. No device key is trusted from the packet.
    if (s.proof.len() == 68
        && !statement::verify(author, "pit", CONTEXT, &to_pssz(&s.offer), &s.proof).await?)
        || own()? != who
    {
        return Err(Error::new("Quote did not verify"));
    }
    Ok(s)
}
fn tokens() -> wallet::api::Proxy<Remote> {
    wallet::api::Proxy(Remote::new("tokens").timeout(0))
}
async fn send(method: psibase_client_plugin::MethodNumber, args: Vec<u8>) -> Result<String> {
    let mut tx = host::transaction();
    tx.add(method, args);
    Ok(tx
        .submit()
        .await?
        .id
        .map(psio::to_hex_lower)
        .unwrap_or_default())
}
struct Pit;
impl ApiHandler for Pit {
    async fn login(&self, _user: String, _service: String, _chain: String) -> Result<()> {
        Ok(())
    }
    async fn offer_payload(&self, offer: Offer) -> Result<Vec<u8>> {
        own()?;
        network(&offer)?;
        Ok(to_pssz(&offer))
    }
    async fn room_open(&self, join: Join) -> Result<Vec<u8>> {
        own()?;
        Ok(to_pssz(&join))
    }
    async fn room_signal(&self, signal: Signal) -> Result<Vec<u8>> {
        own()?;
        Ok(to_pssz(&signal))
    }
    async fn room_event(&self, data: Vec<u8>) -> Result<PeerUpdate> {
        own()?;
        if data.len() > 8192 {
            return Err(Error::new("Room event too large"));
        }
        psio::from_pssz(&data).map_err(|_| Error::new("Invalid room event"))
    }
    async fn public_offer(&self, packet: Vec<u8>) -> Result<Vec<u8>> {
        let author = own()?;
        Ok(to_pssz(&PublicOffer { author, packet }))
    }
    async fn offer_batch(&self, packets: Vec<Vec<u8>>) -> Result<Vec<u8>> {
        let author = own()?;
        if !(1..=4).contains(&packets.len()) || packets.iter().any(|p| p.len() > 256) {
            return Err(Error::new("Invalid batch size"));
        }
        let rows: Vec<_> = packets
            .into_iter()
            .map(|packet| PublicOffer {
                author: author.clone(),
                packet,
            })
            .collect();
        let data = to_pssz(&rows);
        if data.len() > 960 {
            return Err(Error::new("Offer batch too large"));
        }
        indications(rows)?;
        Ok(data)
    }
    async fn read_batch(&self, data: Vec<u8>) -> Result<Vec<Indication>> {
        own()?;
        if data.is_empty() || data.len() > 960 {
            return Err(Error::new("Invalid batch size"));
        }
        let rows: Vec<PublicOffer> =
            psio::from_pssz(&data).map_err(|_| Error::new("Invalid batch"))?;
        if to_pssz(&rows) != data {
            return Err(Error::new("Noncanonical batch"));
        }
        indications(rows)
    }
    async fn read_offer(&self, data: Vec<u8>) -> Result<PublicOffer> {
        own()?;
        let o = psio::from_pssz::<PublicOffer>(&data)
            .map_err(|_| Error::new("Invalid public offer"))?;
        if o.author.len() > 24 || o.packet.len() > 256 || to_pssz(&o) != data {
            return Err(Error::new("Invalid public offer size"));
        }
        Ok(o)
    }
    async fn who(&self) -> Result<String> {
        own()
    }
    async fn lines(&self, room: String) -> Result<Vec<Line>> {
        let who = own()?;
        let mut stream = rooms::messages("pit", &room);
        let item = stream
            .next()
            .await
            .ok_or_else(|| Error::new("Chat unavailable"))??;
        if who != own()? {
            return Err(Error::new("Session changed"));
        }
        let page: rooms::Page =
            psio::from_pssz(&item.answer).map_err(|_| Error::new("Incompatible Chat response"))?;
        Ok(page
            .messages
            .into_iter()
            .map(|m| Line {
                author: m.author,
                text: m.text,
                id: m.id,
            })
            .collect())
    }
    async fn post(&self, room: String, text: String) -> Result<String> {
        own()?;
        rooms::get_or_create_post(room, text).await
    }
    async fn wallet_balance(&self, token: u32) -> Result<String> {
        let user = own()?;
        if tokens().request_read().await? != wallet::read::GRANTED || own()? != user {
            return Err(Error::new("Tokens read access declined"));
        }
        let balance = tokens().balance_of_user(token).await?;
        if own()? != user {
            return Err(Error::new("Account changed"));
        }
        Ok(balance.text)
    }
    async fn enable(
        &self,
        create: bool,
        key: Vec<u8>,
        child: u64,
        assets: Vec<u32>,
        token: u32,
        amount: String,
    ) -> Result<String> {
        let user = own()?;
        let to = child_name(child, &user)?;
        if !assets.contains(&token) || assets.len() != 2 || assets[0] == assets[1] {
            return Err(Error::new("Choose a market"));
        }
        let tx = host::open_transaction().await?;
        if create {
            let ask = Remote::new("accounts")
                .timeout(0)
                .call_raw("request_child", to_pssz(&((child & 255) as u8,)))
                .await;
            let allowed = match ask {
                Ok(reply) => psio::from_pssz::<bool>(&reply).unwrap_or(false),
                Err(err) => {
                    tx.drop().await?;
                    return if err.is_unknown_method() {
                        Err(Error::new("Install the Accounts child creation update or sign the one-time Accounts action shown below"))
                    } else {
                        Err(err)
                    };
                }
            };
            if !allowed || own().ok().as_ref() != Some(&user) {
                tx.drop().await?;
                return Err(Error::new("Child creation declined or account changed"));
            }
        }
        tx.add(method!("configure"), to_pssz(&(child, key, assets)))
            .await?;
        if !amount.is_empty() {
            let result = tokens()
                .request_payment(
                    token,
                    amount,
                    wallet::Address::own(&user),
                    wallet::Address::own(to),
                    "Pit deposit".to_owned(),
                    None,
                    "/".to_owned(),
                )
                .await;
            if !matches!(result, Ok(true)) || own().ok() != Some(user) {
                tx.drop().await?;
                result?;
                return Err(Error::new("Deposit declined or account changed"));
            }
        }
        Ok(tx
            .submit()
            .await?
            .id
            .map(psio::to_hex_lower)
            .unwrap_or_default())
    }
    async fn revoke(&self, child: u64) -> Result<String> {
        child_name(child, &own()?)?;
        send(method!("revoke"), to_pssz(&(child,))).await
    }
    async fn withdraw(&self, child: u64, token: u32, amount: u64) -> Result<String> {
        child_name(child, &own()?)?;
        send(method!("withdraw"), to_pssz(&(child, token, amount))).await
    }
    async fn quote(&self, offer: Offer, proof: Vec<u8>) -> Result<Vec<u8>> {
        child_name(offer.maker, &own()?)?;
        network(&offer)?;
        let proof = if proof.is_empty() {
            statement::sign(CONTEXT, &to_pssz(&offer)).await?
        } else if proof.len() == 64 {
            proof
        } else {
            return Err(Error::new("Invalid quote proof"));
        };
        Ok(to_pssz(&Signed { offer, proof }))
    }
    async fn preview(&self, author: String, packet: Vec<u8>) -> Result<Offer> {
        Ok(parse_quote(&author, &packet)?.offer)
    }
    async fn inspect(&self, author: String, packet: Vec<u8>) -> Result<Signed> {
        checked(&author, &packet).await
    }
    async fn fill(
        &self,
        child: u64,
        author: String,
        packet: Vec<u8>,
        amount: u64,
        payment: u64,
    ) -> Result<String> {
        child_name(child, &own()?)?;
        let s = checked(&author, &packet).await?;
        if s.offer.taker != 0 && s.offer.taker != child {
            return Err(Error::new("Quote for another taker"));
        }
        send(
            method!("fill"),
            to_pssz(&(child, s.offer, amount, payment, s.proof)),
        )
        .await
    }
}
psibase_client_plugin::export! {contract:6, interfaces:[api::Tag],tables:[],dispatch: |m:psibase_client_plugin::Incoming|async move {api_dispatch(&Pit,&m.method,&m.body).await},}
