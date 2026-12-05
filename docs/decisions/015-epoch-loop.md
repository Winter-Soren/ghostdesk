# 015: the epoch loop: scoring, loans, guillotine and the budget breaker

**Date:** 2026-12-06 · **Status:** accepted · **Applies to:** dev4 (`ceo-daemon`) · **Settles:** M4.11 · **Extends:** [007](007-project-log-spec-v2.md), [010](010-lending-and-contagion-parameters.md)

## Context

Decision 007 names the five credit factors and their weights, and decision 010 sets the loan and contagion numbers. Neither says how the daemon measures each factor, when loans open, or the order of one epoch. M4.11 needs those rules written down, because the score each judge sees comes from them.

## Decision

1. **One epoch, every `DAEMON.EPOCH_MS`, in this order:**
   1. Market tick (stress decays).
   2. Each live worker ticks.
   3. Due repayments settle (defaults and contagion).
   4. Every agent is scored.
   5. Guillotine and gen-N+1 respawn.
   6. New loans open.

   Epochs never overlap. A failure in one agent's step is logged and the rest of the epoch still runs.
2. **Balance and seed.**
   - An agent's balance is its vault USDC plus its Hedera USDC.
   - Its seed is `SPAWN.VAULT_SEED_USDC6 + SPAWN.HEDERA_SEED_USDC6`.
   - The end-of-epoch balance feeds `fitness` (the last `FITNESS_WINDOW_EPOCHS + 1` are kept).
3. **The five factors**, each 0..1:

   | Factor | Measure |
   |---|---|
   | P profit | `balance / seed / METABOLIC.MITOSIS_SEED_RATIO`, so seed is 0.5 and the mitosis point is 1 |
   | U utilization | `utilizationFactor` of the line, with outstanding = open loans the agent owes |
   | A age | epochs alive / `FITNESS_WINDOW_EPOCHS` |
   | M MPS adherence | 0 once any proposal of the agent failed `MPS_ADHERENCE` (which also sets the tier-B cap), else 1 |
   | R risk | `1 − drawdown / GUILLOTINE_DRAWDOWN_SEED_RATIO` |

   Penalties stick: each default (`CREDIT.DEFAULT_PENALTY`), each contagion dip and each stale signal (`CREDIT.STALE_SIGNAL_PENALTY`) adds penalty points. The epoch score is `creditScore(factors) − penalty points`, floored at `CREDIT.MIN_SCORE`. `gateUpgrade` then holds an agent below any Prime tier until it passes that tier's PoCP.
4. **Loans.**
   - Each epoch, each Prime `LENDER` with no open loan lends to the first live non-lender sibling in `AUSTERITY` or `HIBERNATION` that owes nothing.
   - The principal is the smaller of the borrower's line and half the lender's Hedera USDC.
   - The term is `LOAN.TERM_SEC`.
   - The principal moves lender → borrower on Hedera. `scheduleRepayment` then schedules the repayment.
   - `settleRepayment` decides REPAID or DEFAULTED. A default applies the penalty, contagion to the lender (score dip and spread), and HCS `CONTAGION`.
5. **Guillotine.** When `guillotineReason` fires, these steps run in order, each skipped if already done:
   1. ENS `revokeSubname`.
   2. Vault `guillotine`: burns every leaf, freezes the vault and sweeps its USDC to the CEO.
   3. ERC-8004 `retire`.
   4. Hedera `guillotineSweep`, which logs HCS `GUILLOTINE`.
   5. The agent becomes TERMINATED (or DEFAULTED for credit tier D), and WS `GUILLOTINE` is published.

   Then a child respawns. Its genome is `mutateGenome` of the fittest live agent with the same role, or of the victim if none is left. Its label keeps the victim's lineage, with the generation bumped (`backrun-g1` → `backrun-g2`).
6. **Budget breaker.** The breaker counts real external spend: each System-2 call the gateway sells, at its x402 price. EVM gas on Base Sepolia is testnet gas and counts as $0. When `budgetMode` turns `ECO_DEMO`:
   - The daemon logs `BUDGET_MODE` once.
   - `/api/x402/llm` stops selling.
   - Workers stop ticking. Scoring, loans and guillotine continue, since they spend only Hedera fees.

## Consequences

- `LOAN.TERM_SEC` joins `constants.ts`.
- The daemon's SQLite gains a `loans` table and per-agent balance history.
- With PoCP unanswered, no agent reaches AA, so no loan opens. The PoCP route is wired in this task, and a gated worker takes the challenge itself.
