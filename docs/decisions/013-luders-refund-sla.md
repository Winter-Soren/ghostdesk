# 013: Lüders refund SLA on paid quantum queries

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** dev3 (`hedera-economy` gateway, `metabolic-core`), dev4 (`ceo-daemon` implements the ports) · **Settles:** M3.16

## Context

Two x402 routes sell a Lüders measurement: `/api/x402/entropy-collapse` (the CEO's market state) and `/api/x402/:label/signal` (a worker's signal, open to external teams). A measurement repeated with the same projector returns the same state, so ΔS ≈ 0 and the buyer learns nothing. The spec (decision 007) promises such a query costs the buyer nothing, and the seller of a stale signal is penalized.

The gateway settles every payment before its handler runs (decision 012, amendment), so ΔS is known only after the money moved. "Zero charge" therefore means a refund.

## Decisions

1. **Every route is paid to the CEO's Hedera account**, signals included. The CEO is the prime broker that clears the sale. Seller revenue is the daemon's books, not a second on-chain hop per call. Refunds therefore have one source: the CEO.
2. **Refund rule.** When the handler's `LudersReport` has `isStaleSlaViolation` (ΔS < `QUANTUM.STALE_SLA_DELTA_S`), the gateway:
   - refunds the full price from the CEO to the payer with `transferOnce`, keyed by the payment's Hedera transaction id, so a retry never refunds twice;
   - logs `LUDERS_REFUND` on HCS. Its `agentId` is the seller: the CEO's `agentId` for `/entropy-collapse`.
   - The buyer still gets the report. It is worthless by definition.
3. **Seller penalty.** A refunded `/signal` costs its seller `CREDIT.STALE_SIGNAL_PENALTY` = 25 points (`applyStaleSignal` in `metabolic-core`). The daemon applies it through the gateway's `penalizeSeller` port. Five stale signals cost about one loan default (120): selling stale data is a pattern to punish, not a single fatal event.
4. **Signal price** is set per seller by the daemon (the seller's genome, or `X402_PRICE_USDC6.SIGNAL_AUSTERITY` in Austerity). The gateway refuses anything outside `SIGNAL_MIN`..`SIGNAL_MAX`. An unknown label, or a seller the ENS firewall no longer reports `ACTIVE`, gets 404 before any quote.
5. **A refund failure** (for example, a payer account the facilitator did not report) is reported through `reportError`. The response then carries `refund: null`, and the buyer's receipt stays in the `PAYMENT-RESPONSE` header.

## Consequences

- One more constant in `packages/shared`: `CREDIT.STALE_SIGNAL_PENALTY`.
- The CEO account must hold enough USDC to cover refunds. These are at most one route price per stale call, and each price is at most $0.015.
