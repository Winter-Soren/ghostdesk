# 016: survival follows the operating wallet; fitness waits for a full window

**Date:** 2026-12-06 · **Status:** accepted · **Applies to:** dev3 (`metabolic-core`), dev4 (`ceo-daemon`) · **Settles:** M5.8 · **Amends:** [015](015-epoch-loop.md) §2–§4

## Context

The first testnet rehearsal (three workers, Base Sepolia + Hedera testnet, 2026-12-06) showed that the loan, default and contagion path of decision 015 could never run:

- A borrower must be in `AUSTERITY` or `HIBERNATION`, which 015 §2 measured on vault USDC plus Hedera USDC against the combined seed. The 1 USDC vault seed dominates that sum and barely moves: every leaf may only pay the rebate hook, and the hook reverts a backrun that would lose (`NoBackrunProfit`). So no agent ever fell below half its seed.
- Meanwhile a worker whose backruns reverted kept paying x402 fees from Hedera and was guillotined for `FITNESS` after three epochs, before any lender reached a Prime tier (which takes about six epochs of age plus a PoCP).

## Decision

1. **Survival mode is measured on the operating wallet:** the agent's Hedera USDC against `SPAWN.HEDERA_SEED_USDC6`.
   - This applies both in the worker (which LLM tier it may buy) and in the epoch's scoring (which agents may borrow).
   - Vault USDC is trading capital that only the hook can spend, so it cannot pay for compute.
   - A loan's principal lands in the operating wallet, so it is in effect a revolving x402 line.
   - The profit factor, fitness and drawdown still use the whole balance.
2. **Fitness waits for a full `FITNESS_WINDOW_EPOCHS` of returns.**
   - Until then a young agent is on probation: `fitness` is null, so the `FITNESS` guillotine cannot fire.
   - The `DRAWDOWN` and tier-D guillotines still apply from the first epoch.
   - With `FITNESS_SIGMA_FLOOR` at 1% of seed (M5.6), an agent that bleeds fees every epoch is still cut at the end of probation.

## Consequences

The live story now runs on real balances:
1. Reverted backruns drain a worker's operating wallet into `AUSTERITY`.
2. A Prime `LENDER` lends it USDC on Hedera.
3. A borrower that spends the principal on fees misses the scheduled repayment: `LOAN_DEFAULTED`, then `CONTAGION` to the lender.
4. Fitness or tier D then guillotines it, and its lineage respawns.

The web sandbox still simulates survival on its own numbers. It is marked SIM.
