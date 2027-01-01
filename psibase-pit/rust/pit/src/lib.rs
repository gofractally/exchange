//! Isolated trading accounts. A parent may designate only its own child.
//! No offer is stored before it fills. Quantities are in token atoms.
#![allow(non_snake_case)]
mod statement;
use psibase::AccountNumber;
#[derive(
    Clone,
    Debug,
    psio::PsszPack,
    psio::PsszUnpack,
    psio::PsszView,
    psio::ToPsszSchema,
    psio::JsonText,
    psio::Serde,
)]
pub struct Offer {
    pub chain: [u8; 32],
    pub maker: AccountNumber,
    pub auth: u64,
    pub taker: AccountNumber,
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
#[psibase::service_tables]
pub mod tables {
    use psibase::AccountNumber;
    #[table(name = "SeatTable", index = 0)]
    #[derive(
        Clone,
        Debug,
        psio::PsszPack,
        psio::PsszUnpack,
        psio::PsszView,
        psio::ToPsszSchema,
        psio::JsonText,
        psio::Serde,
    )]
    pub struct Seat {
        #[primary_key]
        pub account: AccountNumber,
        pub key: Vec<u8>,
        pub auth: u64,
    }
    #[table(name = "UsedTable", index = 1)]
    #[derive(
        Clone,
        Debug,
        psio::PsszPack,
        psio::PsszUnpack,
        psio::PsszView,
        psio::ToPsszSchema,
        psio::JsonText,
        psio::Serde,
    )]
    pub struct Used {
        pub end: u32,
        pub maker: AccountNumber,
        pub family: u64,
    }
    impl Used {
        #[primary_key]
        pub fn pk(&self) -> (u32, AccountNumber, u64) {
            (self.end, self.maker, self.family)
        }
    }
    // Rolling activity for the parent, shared across all its trading seats.
    // A completed exchange contributes at most one bit per UTC day.
    #[table(name = "ActivityTable", index = 2)]
    #[derive(
        Clone,
        Debug,
        psio::PsszPack,
        psio::PsszUnpack,
        psio::PsszView,
        psio::ToPsszSchema,
        psio::JsonText,
        psio::Serde,
    )]
    pub struct Activity {
        #[primary_key]
        pub account: AccountNumber,
        pub last: u32,
        pub days: u32,
    }
    impl Activity {
        pub fn recent(&self, day: u32) -> u32 {
            self.days
                .checked_shl(day.saturating_sub(self.last))
                .unwrap_or(0)
        }
    }
}
#[psibase::service(name = "pit", tables = "tables")]
#[allow(unused_variables)]
pub mod service {
    use super::{tables::*, Offer};
    use psibase::services::{accounts, token_types::Quantity, transact, verify_r1};
    use psibase::*;
    use tokens_service as tokens;
    use tokens_service::{Address, Terms, TransferFlags};
    fn ensure(b: bool, m: &str) {
        if !b {
            abort_message(m)
        }
    }
    fn seq(a: AccountNumber) -> u64 {
        ensure(
            a.is_subaccount() && accounts::Wrapper::call().decider(a) == get_service(),
            "not an active Pit child",
        );
        ensure(
            accounts::Wrapper::call().decider(a.base()) != accounts::SERVICE,
            "parent held",
        );
        accounts::Wrapper::call()
            .getAccount(a)
            .unwrap()
            .authSequence
    }
    fn owned(a: AccountNumber) {
        ensure(a.is_subaccount() && a.base() == get_sender(), "parent only");
        seq(a);
    }
    fn run(action: Action) -> Vec<u8> {
        transact::Wrapper::call().runAs(action, vec![])
    }
    fn move_funds(from: AccountNumber, to: AccountNumber, token: u32, amount: u64) {
        ensure(amount > 0 && from != to, "bad transfer");
        run(tokens::Wrapper::pack_from(from).transfer(
            token,
            Address::own(from),
            Address::own(to),
            Quantity::from(amount),
            Memo::new(String::new()).unwrap(),
            vec![],
            TransferFlags(0),
            Terms(0),
        ));
    }
    fn balance(a: AccountNumber, token: u32) -> u64 {
        let raw = run(tokens::Wrapper::pack_from(a).getBalance(token, a));
        psio::from_pssz::<Quantity>(&raw).unwrap().value
    }
    #[action]
    fn configure(child: AccountNumber, key: Vec<u8>, assets: Vec<u32>) {
        owned(child);
        ensure(
            (key.is_empty() || key.len() == 91) && !assets.is_empty() && assets.len() <= 16,
            "Vault or P-256 SPKI and 1-16 assets required",
        );
        let seats = SeatTable::new();
        if let Some(old) = seats.get_index_pk().get(&child) {
            ensure(
                old.auth != seq(child) || old.key == key,
                "change authSequence before rekey",
            );
        }
        for token in assets {
            run(tokens::Wrapper::pack_from(child).accept(token));
            run(tokens::Wrapper::pack_from(child).setState(token, 1));
        }
        seats
            .put(&Seat {
                account: child,
                key,
                auth: seq(child),
            })
            .unwrap();
    }
    #[action]
    fn revoke(child: AccountNumber) {
        owned(child);
        let table = SeatTable::new();
        let old = table.get_index_pk().get(&child).expect("no active seat");
        accounts::Wrapper::call().incAuthSeq(child);
        ensure(seq(child) > old.auth, "could not revoke");
        table.remove(&old);
    }
    #[action]
    fn postRoom(room: String, text: String, proof: Vec<u8>) {
        ensure(
            room == "lobby"
                || (room.starts_with("m-")
                    && room.len() <= 24
                    && room[2..].bytes().all(|c| c == b'-' || c.is_ascii_digit())),
            "bad market room",
        );
        ensure(
            !text.is_empty() && text.len() <= 240 && text.trim() == text && proof.len() == 84,
            "invalid public post",
        );
        let args = psio::to_pssz(&(room, get_sender(), text, proof));
        native::call(
            get_service(),
            account!("chat"),
            MethodNumber::from("postAppRoom"),
            &args,
            0,
        )
        .unwrap_or_else(|why| abort_message_bytes(&why));
    }
    #[action]
    fn withdraw(child: AccountNumber, token: u32, amount: u64) {
        owned(child);
        move_funds(child, get_sender(), token, amount);
    }
    fn record_fill(account: AccountNumber, day: u32) {
        let table = ActivityTable::new();
        let row = table.get_index_pk().get(&account);
        if row.as_ref().is_some_and(|a| a.last == day) {
            return;
        }
        let days = 1 | row.map_or(0, |a| a.recent(day));
        table
            .put(&Activity {
                account,
                last: day,
                days,
            })
            .unwrap();
    }
    #[action]
    fn fill(child: AccountNumber, offer: Offer, amount: u64, payment: u64, signature: Vec<u8>) {
        owned(child);
        let t = SeatTable::new();
        let buyer = t.get_index_pk().get(&child).expect("register buyer");
        let seller = t.get_index_pk().get(&offer.maker).expect("register maker");
        ensure(
            buyer.auth == seq(child)
                && seller.auth == seq(offer.maker)
                && seller.auth == offer.auth,
            "stale policy",
        );
        ensure(
            offer.maker.base() != child.base() && (offer.taker.value == 0 || offer.taker == child),
            "wrong taker",
        );
        let status = kv_get::<StatusRow, _>(
            &KvHandle::new(DbId::Native, &[], KvMode::Read),
            &status_key(),
        )
        .unwrap()
        .unwrap();
        let now = status.current.time.ticks();
        ensure(
            offer.chain == status.chainId
                && offer.issued <= now
                && now < offer.until
                && offer.until <= offer.end
                && offer.until - offer.issued <= 60
                && offer.end - now <= 3600,
            "expired or wrong network",
        );
        ensure(
            offer.family != 0
                && offer.sell != offer.buy
                && offer.minimum > 0
                && offer.minimum <= amount
                && amount <= offer.give
                && offer.want > 0
                && (offer.taker.value != 0 || amount == offer.give),
            "invalid quantity",
        );
        let cost = (amount as u128 * offer.want as u128).div_ceil(offer.give as u128);
        ensure(cost == payment as u128, "incorrect price");
        let used = UsedTable::new();
        let key = Used {
            end: offer.end,
            maker: offer.maker,
            family: offer.family,
        };
        ensure(
            used.get_index_pk().get(&key.pk()).is_none(),
            "already filled",
        );
        if seller.key.is_empty() {
            ensure(
                crate::statement::verify(
                    offer.maker.base(),
                    get_service(),
                    b"pit.offer.v1",
                    &psio::to_pssz(&offer),
                    &signature,
                ),
                "invalid Vault proof",
            );
        } else {
            ensure(signature.len() == 64, "invalid P-256 proof");
            let mut preimage = b"psibase/pit/offer/v1\0".to_vec();
            preimage.extend(psio::to_pssz(&offer));
            let claim = Claim {
                verifier: [0; 32],
                rawData: seller.key,
            };
            ensure(
                verify_r1::Wrapper::call().verifySys(sha256(&preimage), claim, signature),
                "bad maker signature",
            );
        }
        for old in used
            .get_index_pk()
            .iter()
            .take(4)
            .take_while(|v| v.end <= now)
            .collect::<Vec<_>>()
        {
            used.remove(&old);
        }
        used.put(&key).unwrap();
        let a = balance(child, offer.buy);
        let b = balance(offer.maker, offer.sell);
        let c = balance(offer.maker, offer.buy);
        let d = balance(child, offer.sell);
        move_funds(child, offer.maker, offer.buy, payment);
        move_funds(offer.maker, child, offer.sell, amount);
        ensure(
            a.checked_sub(payment) == Some(balance(child, offer.buy))
                && b.checked_sub(amount) == Some(balance(offer.maker, offer.sell))
                && c.checked_add(payment) == Some(balance(offer.maker, offer.buy))
                && d.checked_add(amount) == Some(balance(child, offer.sell)),
            "both exact credits required",
        );
        record_fill(offer.maker.base(), now / 86400);
        record_fill(child.base(), now / 86400);
    }
    #[action]
    fn canAuthUserSys(user: AccountNumber) {
        ensure(user.is_subaccount(), "Pit controls only children")
    }
    #[action]
    fn checkAuthSys(
        flags: u32,
        sender: AccountNumber,
        action: ServiceMethod,
        claims: Vec<Claim>,
        signedIn: Option<AccountNumber>,
    ) -> bool {
        false
    }
    #[action]
    fn getDlgsSys(sender: AccountNumber, method: Option<ServiceMethod>) -> Vec<AccountNumber> {
        vec![]
    }
    #[action]
    fn isAuthSys(
        sender: AccountNumber,
        authorizers: Vec<AccountNumber>,
        method: Option<ServiceMethod>,
    ) -> bool {
        false
    }
    #[action]
    fn isRejectSys(
        sender: AccountNumber,
        rejecters: Vec<AccountNumber>,
        method: Option<ServiceMethod>,
    ) -> bool {
        false
    }
    #[action]
    fn serveSys(
        request: HttpRequest,
        socket: Option<i32>,
        user: Option<AccountNumber>,
    ) -> Option<HttpReply> {
        let _ = (socket, user);
        // Read only the named trading seat. Bind its current key, sequence
        // and parent activity in a single fixed-width response.
        if let Some(name) = request.path().strip_prefix("/trader/") {
            let child = AccountNumber::from_exact(name).ok()?;
            if !child.is_subaccount() {
                return None;
            }
            let seat = SeatTable::new().get_index_pk().get(&child)?;
            let accounts = accounts::Wrapper::call();
            if accounts.decider(child) != get_service()
                || accounts.decider(child.base()) == accounts::SERVICE
                || accounts.getAccount(child)?.authSequence != seat.auth
            {
                return None;
            }
            let (mode, key) = if seat.key.is_empty() {
                (3u8, [0u8; 91])
            } else {
                (4u8, <[u8; 91]>::try_from(seat.key).ok()?)
            };
            let status = kv_get::<StatusRow, _>(
                &KvHandle::new(DbId::Native, &[], KvMode::Read),
                &status_key(),
            )
            .ok()??;
            let day = status.current.time.ticks() / 86400;
            let active = ActivityTable::new()
                .get_index_pk()
                .get(&child.base())
                .map_or(0, |a| a.recent(day).count_ones() as u8);
            return Some(HttpReply {
                status: 200,
                contentType: "application/octet-stream".into(),
                body: psio::to_pssz(&(child, seat.auth, active, mode, key)),
                headers: vec![HttpHeader::new("Cache-Control", "no-store")],
            });
        }
        if let Some(name) = request.path().strip_prefix("/quote-key/") {
            let child = AccountNumber::from_exact(name).ok()?;
            let seat = SeatTable::new().get_index_pk().get(&child)?;
            let account = accounts::Wrapper::call().getAccount(child)?;
            if account.authService != get_service()
                || account.authSequence != seat.auth
                || seat.key.len() != 91
            {
                return None;
            }
            return Some(HttpReply {
                status: 200,
                contentType: "application/octet-stream".into(),
                body: seat.key,
                headers: vec![HttpHeader::new("Cache-Control", "no-store")],
            });
        }
        if let Some(tail) = request.path().strip_prefix("/desk/") {
            let mut parts = tail.split('/');
            let child = AccountNumber::from_exact(parts.next()?).ok()?;
            if !child.is_subaccount() {
                return None;
            }
            let family = parts.next()?.parse::<u64>().ok()?;
            let end = parts.next()?.parse::<u32>().ok()?;
            let status = kv_get::<StatusRow, _>(
                &KvHandle::new(DbId::Native, &[], KvMode::Read),
                &status_key(),
            )
            .ok()??;
            let acct = accounts::Wrapper::call().getAccount(child);
            let auth = acct.as_ref().map(|a| a.authSequence).unwrap_or(0);
            let mode: u8 = match acct {
                None => 0,
                Some(x) if x.authService != get_service() => 1,
                _ => match SeatTable::new().get_index_pk().get(&child) {
                    Some(row) if row.auth == auth => {
                        if row.key.is_empty() {
                            3
                        } else {
                            4
                        }
                    }
                    _ => 2,
                },
            };
            let used = UsedTable::new()
                .get_index_pk()
                .get(&(end, child, family))
                .is_some();
            let body = psio::to_pssz(&(
                status.chainId,
                status.current.time.ticks(),
                child,
                auth,
                mode,
                used,
            ));
            return Some(HttpReply {
                status: 200,
                contentType: "application/octet-stream".to_string(),
                body,
                headers: vec![HttpHeader::new("Cache-Control", "no-store")],
            });
        }
        psibase::serve_site(&request, "site")
    }
}
