/// @action open
/// @brief Ask the exchange to accept a token and open the sender’s spot balance. Repeating this action keeps an existing balance intact. Deposit separately through Tokens.
/// @param token Token number to accept for spot deposits.
/// @auth The authenticated sender acts for their own account.
/// @return No value. A failed check aborts the transaction.
fn open() {}

/// @action createMarket
/// @brief Create a market and supply its initial liquidity from the sender’s spot balances. Both tokens must be listable.
/// @param base Token bought or sold in this market.
/// @param quote Distinct token used to price the base asset.
/// @param baseAmount Initial deposit in base atoms.
/// @param quoteAmount Initial deposit in quote atoms.
/// @param feePpm Trading fee in parts per million, at most 100,000.
/// @auth The authenticated sender acts for their own account.
/// @return The new market number.
fn createMarket() {}

/// @action enterPool
/// @brief Supply one or both assets to a pool. An unbalanced contribution can trade part of one asset before the pool issues shares.
/// @param market Market identifier returned by createMarket.
/// @param base Base atoms available to contribute.
/// @param quote Quote atoms available to contribute.
/// @param atLeast Minimum whole shares the sender must receive.
/// @auth The authenticated sender acts for their own account.
/// @return EnterResult records the shares issued, conversions, fee, actual contribution and change.
fn enterPool() {}

/// @action inProportion
/// @brief Calculate a matched contribution using current pool balances including fees. The calculation does not reserve a price or transfer funds.
/// @param market Market identifier returned by createMarket.
/// @param token Token number of either asset in this market.
/// @param amount Quantity in the smallest units of the selected token.
/// @auth Public read. No account-specific authority is required.
/// @return Other-token atoms needed, rounded up to the next whole atom.
fn inProportion() {}

/// @action enterInProportion
/// @brief Recalculate the matched amount at execution and add both assets without an intervening trade. Only funds funding whole shares are debited.
/// @param market Market identifier returned by createMarket.
/// @param token Token number of either asset in this market.
/// @param amount Quantity in the smallest units of the selected token.
/// @param atMost Inclusive cap on the amount of the other token in atoms.
/// @auth The authenticated sender acts for their own account.
/// @return EnterResult with paidIn and the issued shares. Trade, fee, level and change fields are zero.
fn enterInProportion() {}

/// @action exitPool
/// @brief Redeem the sender’s pool shares for their share of both assets. Both minimums must be met.
/// @param market Market identifier returned by createMarket.
/// @param shares Whole pool shares to redeem.
/// @param atLeast Minimum base and quote amounts to receive in atoms.
/// @auth The authenticated sender acts for their own account.
/// @return No value. A failed check aborts the transaction.
fn exitPool() {}

/// @action placeLimit
/// @brief Place a limit order. A standard order trades within its limit, then offers the remainder at a permitted grid price. A post-only order must rest.
/// @param order OrderInput with market, mode, side, amount, price ratio and execution kind.
/// @auth The authenticated sender acts for their own account.
/// @return PlaceResult describes the immediate fill, any resting quantity and amount returned.
fn placeLimit() {}

/// @action cancel
/// @brief Remove a resting order and settle its unfilled amount and earned proceeds.
/// @param order Identifier of the sender’s resting order.
/// @auth Only the order owner may cancel.
/// @return No value. A failed check aborts the transaction.
fn cancel() {}

/// @action cancelAll
/// @brief Inspect up to 64 of the caller’s orders in increasing identifier order and cancel at most 32. Repeat when more is true.
/// @param market Market identifier returned by createMarket.
/// @auth The authenticated sender acts for their own account.
/// @return CancelAllResult with the cancellation count and an indication that unexamined orders remain.
fn cancelAll() {}

/// @action claim
/// @brief Collect the proceeds of a resting order while preserving any unfilled portion. An open order with nothing to claim is refused.
/// @param order Identifier of the sender’s resting order.
/// @auth Only the order owner may claim.
/// @return No value. A failed check aborts the transaction.
fn claim() {}

/// @action take
/// @brief Execute immediately against available liquidity within the price and level limits. Any remainder does not enter the book.
/// @param market Market identifier returned by createMarket.
/// @param mode Use 0 for spot trading. Margin mode is unavailable.
/// @param side 0 buys base, 1 sells base.
/// @param amount Requested amount of base in atoms.
/// @param worstPrice Maximum buy price or minimum sell price as quote atoms per base atom.
/// @param atLeast Minimum executed quantity of base in atoms.
/// @auth The authenticated sender acts for their own account.
/// @return TakeResult with the executed amounts, trading fee and number of price levels used.
fn take() {}

/// @action setMaxLevels
/// @brief Limit the number of price levels a trade can consume.
/// @param n Maximum level count, from 1 through 1,024 inclusive.
/// @auth Only the exchange account ex may change this setting.
/// @return No value. A failed check aborts the transaction.
fn setMaxLevels() {}

/// @action setMinTake
/// @brief Set the minimum trade cost. The exchange applies its token-precision adjustment to this threshold.
/// @param n Minimum cost in atoms before the precision adjustment.
/// @auth Only the exchange account ex may change this setting.
/// @return No value. A failed check aborts the transaction.
fn setMinTake() {}

/// @action toMargin
/// @brief Reserved action to move spot funds to margin. Margin accounts are unavailable in this release.
/// @param market Market identifier returned by createMarket.
/// @param token Token number of either asset in this market.
/// @param amount Quantity in the smallest units of the selected token.
/// @auth No caller can complete this operation.
/// @return Always aborts with margin not open before transferring funds.
fn toMargin() {}

/// @action toSpot
/// @brief Reserved action to return margin funds to spot. Margin accounts are unavailable in this release.
/// @param market Market identifier returned by createMarket.
/// @param token Token number of either asset in this market.
/// @param amount Quantity in the smallest units of the selected token.
/// @auth No caller can complete this operation.
/// @return Always aborts with margin not open before transferring funds.
fn toSpot() {}

/// @action withdrawMargin
/// @brief Reserved action to withdraw from margin. Margin accounts are unavailable in this release.
/// @param market Market identifier returned by createMarket.
/// @param token Token number of either asset in this market.
/// @param amount Quantity in the smallest units of the selected token.
/// @auth No caller can complete this operation.
/// @return Always aborts with margin not open before transferring funds.
fn withdrawMargin() {}

/// @type Pair
/// @brief Amounts of the two assets in one market.
/// @field base Base atoms.
/// @field quote Quote atoms.
struct Pair;

/// @type Ratio
/// @brief Exact price as quote atoms divided by base atoms.
/// @field quote Numerator in quote atoms.
/// @field base Denominator in base atoms.
struct Ratio;

/// @type Price
/// @brief Order book price expressed as m times two to the power x.
/// @field m Integer mantissa.
/// @field x Signed binary exponent.
struct Price;

/// @type OrderInput
/// @brief Terms of a single limit order.
/// @field market Market identifier returned by createMarket.
/// @field mode Use 0 for spot trading. Margin mode is unavailable.
/// @field side 0 buys base, 1 sells base.
/// @field amount Amount in base atoms.
/// @field limit Exact limit price as a Ratio.
/// @field kind 0 for standard execution, 1 for post-only.
struct OrderInput;

/// @type TakeResult
/// @brief Amounts actually exchanged in an immediate order.
/// @field base Executed base atoms.
/// @field quote Executed quote atoms excluding fees.
/// @field fee Fee in atoms of the asset paid.
/// @field levels Price levels traded against.
struct TakeResult;

/// @type CancelAllResult
/// @brief Progress of one bounded cancellation pass.
/// @field cancelled Number of orders cancelled, at most 32.
/// @field more True when more orders remain beyond the last one examined.
struct CancelAllResult;

/// @type PlaceResult
/// @brief Outcome of placing a limit order.
/// @field order Order identifier, zero if nothing rests.
/// @field base Base atoms traded immediately.
/// @field quote Quote atoms exchanged immediately.
/// @field fee Trading fee in the asset paid.
/// @field restsAt Optional price at which the remainder rests.
/// @field rested Base atoms left on the book.
/// @field returned Unplaced base quantity in atoms.
struct PlaceResult;

/// @type EnterResult
/// @brief Outcome of adding liquidity.
/// @field shares Whole shares issued.
/// @field sold Atoms sold to match the pool ratio.
/// @field bought Atoms acquired in that conversion.
/// @field fee Trade fee charged for the conversion.
/// @field paidIn Actual contribution by asset.
/// @field returned Unused amounts returned by asset.
/// @field levels Price levels used for matching.
struct EnterResult;
