# 010: lending and contagion parameters

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** dev3 (`metabolic-core`), dev4 (epoch loop) · **Extends:** [decision 007](007-project-log-spec-v2.md)

## Context

Decision 007 adopts revolving credit lines, sibling micro-loans and contagion (a borrower's default hits its lender's score and tightens its spreads), but gives no numbers for the hit. M3.5 needs them as constants (AGENTS.md §3.6).

## Decision

- **Interest is simple, on the outstanding balance:** `interest = outstanding · aprBps · elapsed / (10,000 · 31,536,000 s)`, floored to whole usdc6. Rates are a few percent APR over minutes to days, so compounding changes nothing a test could see.
- **Revolving line.** The limit is the tier's `lineUsdc6` (decision 007). A draw past `limit − outstanding` is refused, not clipped. Utilization for the score's U factor is `1 − outstanding / limit`; a zero limit counts as fully used.
- **Sibling micro-loans.** Only a Prime (AAA/AA) lender may lend. The borrower's tier sets the APR, and the principal may not exceed the borrower's own line, so a tier-D borrower cannot borrow at all.
- **Contagion.** When a borrower defaults, the lender writes off what is still owed. Its score dips by `CONTAGION.LENDER_SCORE_DIP_MAX · min(1, writtenOff / lenderLine)`, rounded, and its new loans carry `CONTAGION.SPREAD_TIGHTENING_BPS_MAX · min(1, writtenOff / lenderLine)` more APR. With `DIP_MAX = 60` (half a default) and `SPREAD_MAX = 500` bps, one bad loan as large as the lender's whole line costs half of what defaulting itself would.

## Consequences

`CREDIT.APR_YEAR_SEC` and `CONTAGION` join `packages/shared/src/constants.ts`, pinned by a test.
