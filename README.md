# Ridge Runner

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/1437843430/ridge-runner-btc-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/1437843430/ridge-runner-btc-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

Built for the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261130-0200) ($100 in USDC, top 50 share).

**Ridge Runner** trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars,
with $1,000 of paper money, long only. It is a slow-momentum trend follower: it waits for a
genuine multi-hour uptrend, buys with all its cash, and rides the whole move instead of
scalping it.

## Why this shape

A full-size round trip on this pool costs about 44 bps: 4 bps fee + 2 bps slippage + roughly
16 bps of constant-product price impact each way at the dev window's ~$613k pool depth.
A trade has to catch a move much larger than that to be worth making, so the bot trades
rarely and holds for hours. The EMA(8)/EMA(21) baseline shows the alternative: it whipsaws
58 times on the dev window and loses $86.30.

## Strategy

All decisions are functions of the closes seen so far. One position at a time, whole
position in and out, at most one order per reply, every order capped at 100 bps of
slippage past the close it was decided on.

- **Entry** (only when flat, needs at least 120 closes of history): buy with all cash when
  either the 120-bar (2-hour) return is at least **+30 bps**, or the fast trigger fires:
  the 60-bar return is at least **+50 bps** while the 120-bar return is not negative.
  The entry is laddered in two equal tranches on two consecutive bars: each bar's pool
  starts again from its own depth, so two half-size buys pay about half the price impact
  of one full-size buy, while the position is fully invested within two bars.
- **Exit** (only when holding, sell everything): the 120-bar return has turned to
  **-20 bps** or worse (the trend is gone), or the position's value at the latest close
  has fallen **100 bps** below the highest value it reached since entry (a 1% trailing
  stop, wide enough to survive the pullbacks inside a multi-hour rally).

## Dev-window backtest

Graded on the published 24-hour dev window with the kit's own fill model
(`node cli/makefun.mjs grade-local --kit <kit> --bot . --driver process`):

- **Net PnL: +$20.24** on $1,000 (gate: above $0)
- Trades: 6 (2 round trips, entries laddered in two tranches) — bought at bars 819–820
  into the rally, sold at bar 1348 for +245 bps
- Maximum drawdown: 1.1% (guardrail: 25%)

## Runtime notes

- Node 22, `main.ts` only, standard library plus the vendored SDK shim
  (`vendor/makefun-bars.ts`, a byte-identical copy of the kit's `sdk/makefun-bars.ts`).
- No network, no wall clock, no environment reads, no files. Deterministic: the same bars
  give the same orders, run after run, so the grader's two executions match.
