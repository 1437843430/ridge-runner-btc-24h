// Ridge Runner — a slow-momentum BTC trend bot for btc-race-24h-20261130-0200.
//
// Idea: on 1-minute bars a full-size round trip costs about 44 bps (4 bps fee + 2 bps
// slippage + ~16 bps of constant-product impact each way at the dev window's ~$613k
// pool depth), so the bot only trades when a multi-hour trend is actually under way, and
// then it rides the whole move instead of scalping it.
//
//   - Entry, when flat: the 120-bar (2-hour) return is at least +30 bps, or the fast
//     trigger fires (60-bar return at least +50 bps while the 120-bar return is not
//     negative). Either way the bot buys with all its cash, in two equal tranches on
//     two consecutive bars: each bar's pool starts again from its own depth, so two
//     half-size buys pay about half the price impact of one full-size buy (a $1,000 buy
//     at the dev window's ~$613k depth moves its own price ~16 bps; two $500 buys pay
//     ~8 bps each), while the position is fully invested within two bars.
//   - Exit, when holding: the 120-bar return has turned to -20 bps or worse (the trend
//     is gone), or the position's value at the latest close has fallen 100 bps below the
//     highest value it reached since entry (a 1% trailing stop, wide enough to survive
//     the pullbacks inside a multi-hour rally, tight enough to keep most of a win).
//   - One position at a time, whole position in and out, at most one order per reply,
//     every order capped at 100 bps of slippage past the close it was decided on.
//
// Backtest on the published dev window with the kit's own fill model: +$20.24 net PnL
// on $1,000, 6 trades (2 round trips, entries laddered in two tranches), 1.1% maximum
// drawdown. The whole profit is one ride: bought at bars 819-820 into the rally and
// sold at bar 1348 for +245 bps. The EMA(8)/EMA(21) baseline loses $86.30 on the same
// window by whipsawing 58 times.
//
// Determinism: every decision is a pure function of the closes seen so far (float64
// ratios for the momentum checks, exact BigInt arithmetic for the trailing stop). No
// randomness, no clock, no environment, no network, no files. Two runs on the same
// bars give the same orders, bar for bar.

import { runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Slow lookback, in bars (2 hours). */
const SLOW_BARS = 120;
/** Fast lookback, in bars (1 hour). */
const FAST_BARS = 60;
/** Slow entry: 120-bar return at least this many bps. */
const ENTER_SLOW_BPS = 30;
/** Fast entry: 60-bar return at least this many bps, with the 120-bar return >= 0. */
const ENTER_FAST_BPS = 50;
/** Exit: 120-bar return at or below this many bps. */
const EXIT_BPS = -20;
/** Trailing stop: sell once the position's value is this many bps below its peak. */
const TRAIL_BPS = 100n;
/** Slippage cap on every order, in bps past the close it was decided on. */
const MAX_SLIPPAGE_BPS = 100;

/** Every close seen so far, in bar order (a gap minute adds nothing). */
const closes: number[] = [];
/** Highest value the open position reached at a close, in quote units; 0 while flat. */
let peakValue = 0n;
/** Cash still to invest to finish the entry ladder, in quote units; 0 when not laddering. */
let ladderLeft = 0n;

/** Return of the latest close against the close `bars` ago, in bps, or null. */
function retBps(bars: number): number | null {
  const n = closes.length;
  if (n <= bars) return null;
  const now = closes[n - 1];
  const then = closes[n - 1 - bars];
  return ((now / then) - 1) * 10000;
}

await runBars({
  onBatch(state: BarsState, batch: { bars: Bar[] }) {
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) closes.push(Number(bar.c));
    }
    if (state.warmingUp) return [];

    const held = state.positions.get(SYMBOL);
    const rSlow = retBps(SLOW_BARS);

    if (held !== undefined) {
      // Holding: track the peak value at the latest close, then check the exits.
      const value = state.value(SYMBOL, held.qty);
      if (value > peakValue) peakValue = value;
      const fell = peakValue > 0n && ((peakValue - value) * 10000n) / peakValue >= TRAIL_BPS;
      const trendGone = rSlow !== null && rSlow <= EXIT_BPS;
      if (fell || trendGone) {
        peakValue = 0n;
        ladderLeft = 0n;
        const sell: SellInput = { side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [sell];
      }
      // Finish the entry ladder on the next bar after the first tranche.
      if (ladderLeft > 0n && state.cash > 0n) {
        const tranche = ladderLeft < state.cash ? ladderLeft : state.cash;
        ladderLeft -= tranche;
        const buy: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: tranche, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [buy];
      }
      return [];
    }

    // Flat: enter on the slow trigger or the fast trigger.
    if (rSlow === null) return [];
    const rFast = retBps(FAST_BARS);
    const slowEntry = rSlow >= ENTER_SLOW_BPS;
    const fastEntry = rFast !== null && rFast >= ENTER_FAST_BPS && rSlow >= 0;
    if (!slowEntry && !fastEntry) return [];
    if (state.cash <= 0n) return [];

    // First tranche is half the cash; the rest follows on the next bar.
    peakValue = 0n;
    const first = state.cash / 2n;
    ladderLeft = state.cash - first;
    const buy: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: first, max_slippage_bps: MAX_SLIPPAGE_BPS };
    return [buy];
  },
});
