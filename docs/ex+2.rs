/// @action index
/// @brief Apply a trade, payment or liquidity record to market and account history. Candle times come from the exchange record.
/// @param emitter Account that emitted this record. Must be ex.
/// @param key Event key supplied by the indexing runtime, unused in this handler.
/// @param value Required PSSZ-encoded exchange Record. A missing or malformed value is rejected.
/// @param eventNum Event sequence number supplied by the indexing runtime.
/// @param gas Gas value reported by the runtime.
/// @param blockNum Block containing the event.
/// @param blockTime Timestamp of the containing block. Market history uses the event time instead.
/// @auth Indexing is restricted to records whose emitter is ex. The service checks the emitter and validates the record shape.
/// @return No value. A failed check aborts the transaction.
fn index() {}
