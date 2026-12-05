# 012: Hedera and x402 surface for M3, and the LLM key

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** dev3 (`hedera-economy`), dev4 (`ceo-daemon` mounts the gateway) · **Settles:** decision 007 §4 (LLM key), M3.1

## What we verified (2026-12-05)

Sources: the npm registry, each package's README and `.d.ts` (installed and read), live HTTP checks, and Hedera's docs.

- **SDK.** `@hashgraph/sdk` was renamed `@hiero-ledger/sdk`, same repo (`hiero-ledger/hiero-sdk-js`). The old name stopped at 2.81.0 (2026-03-13); the new one is at 2.91.0. `@x402/hedera` 2.33.0 depends on `@hiero-ledger/sdk` **2.90.1**. We pin exactly that version, so one copy of the SDK's classes (`PrivateKey`, `AccountId`) crosses package boundaries. Read from `lib/*.d.ts`:
  - `AccountCreateTransaction.setECDSAKeyWithAlias(key)`, `setMaxAutomaticTokenAssociations(n)`, `setInitialBalance(...)`;
  - `ScheduleCreateTransaction.setScheduledTransaction(tx)`, `setPayerAccountId`, `setExpirationTime`, `setWaitForExpiry(true)` (HIP-423 long-term schedules);
  - `TopicCreateTransaction.setTopicMemo`, `setSubmitKey`;
  - `FeeEstimateQuery` (HIP-1261) exists in 2.91.0.
- **Fee-payer co-signing.** A Hedera transaction's payer is the account in its `TransactionId`. A transfer out of a worker account, built with `TransactionId.generate(ceoAccountId)` and signed by both the worker key and the CEO key, is paid in HBAR by the CEO. This is standard SDK behaviour and is how Ghost Gas works: a worker holds 0 HBAR.
- **x402 on Hedera.**
  - `@x402/core`, `@x402/hedera` and `@x402/express` are all at 2.33.0 (2026-12-01), from `x402-foundation/x402`, implementing x402 v2 with the `exact` scheme on `hedera:mainnet` / `hedera:testnet`.
  - A payer signs a `TransferTransaction` whose fee payer is the facilitator (`paymentRequirements.extra.feePayer`); the facilitator co-signs and submits it.
  - HTS amounts are in the token's smallest unit.
- **Blocky402.** `GET https://api.blocky402.com/supported` returns `{"x402Version":2,"scheme":"exact","network":"hedera:mainnet","extra":{"feePayer":"0.0.10571514"}}`. It needs no API key, and Hedera's docs list it as the mainnet facilitator (the x402.org facilitator is testnet only). Testnet: `https://api.testnet.blocky402.com`.
- **USDC on Hedera mainnet** is `0.0.456858` ("USD Coin", 6 decimals, no custom fees), read from the mainnet mirror node.
- **When `@x402/express` settles.** Its `paymentMiddleware` verifies the payment, runs the handler, buffers the response, and settles before releasing it. A failed settlement therefore withholds the response, but the work has already run. Settling before the handler happens only for escrow-style schemes (`SettlePhase = "before-handler"`), not for `exact`.
- **HIP-1261 (Simple Fees).** Fees are USD-priced, base plus extras, paid in HBAR. It is live on testnet and was targeted at mainnet v0.73 (May 2026); we did not find a mainnet activation notice. The SDK has `FeeEstimateQuery`.
- **x402-paid LLMs** exist without an API key, for example Cloudflare AI Gateway's machine payments and several x402 inference gateways, paid in USDC from a wallet.

## Decisions

1. **SDK:** `@hiero-ledger/sdk` 2.90.1 behind a `HederaPort` (real adapter plus an in-memory fake), per ENGINEERING.md §3. No other package imports the SDK.
2. **Gateway: settle, then work.** `createX402GatewayRouter` uses `@x402/core`'s `x402HTTPResourceServer` directly: verify, settle with the facilitator, then run the handler. A route that spends real money (`/gas-sponsor`, `/llm`) must not run for a payment that later fails, which AGENTS.md §3.8 requires ("a failed x402 payment means no work is done"). `@x402/express`'s `ExpressAdapter` is reused to read the request.
3. **Facilitator:** Blocky402, from config: `X402_FACILITATOR_URL=https://api.blocky402.com` for mainnet, or `https://api.testnet.blocky402.com` with `HEDERA_NETWORK=testnet`. Its fee payer is read from `/supported` at start, never typed into source.
4. **Asset:** USDC on Hedera, token id in `packages/shared` constants per network. Prices stay in `X402_PRICE_USDC6`.
5. **Fees for the budget breaker** come from what was actually charged: each receipt's record `transactionFee` in tinybars, converted with the mirror node's exchange rate. Fee estimates (HIP-1261) are not needed, so whether mainnet has activated Simple Fees does not matter to us.
6. **Long-term schedules** for loan repayments use `setWaitForExpiry(true)` with `setExpirationTime(maturity)`. The daemon holds the worker's key and signs the schedule when it creates it, so it executes at maturity if the balance is there. A failed execution shows on the mirror node as a non-`SUCCESS` result for the scheduled transaction, which counts as a default. M3.14 checks long-term schedules on mainnet first; if they are disabled, the daemon submits the repayment itself at maturity and records a failure the same way.
7. **LLM key (decision 007 §4): no fourth secret.**
   - `/llm` buys inference per call over x402 from the CEO's EVM wallet (`CEO_EVM_PRIVATE_KEY`, already one of the three secrets), through `@x402/fetch` to an upstream x402 LLM endpoint whose URL is plain config (`LLM_X402_URL`).
   - The budget breaker counts each upstream charge as LLM spend.
   - With no URL configured, or in Eco/Demo mode, `/llm` answers from System-1 and labels the answer `SYSTEM_1`.
   - Rejected: amending §3.1 for an OpenRouter key, which adds a secret to guard and rotate.

## Consequences

- New dependencies in `packages/hedera-economy`: `@hiero-ledger/sdk` 2.90.1, `@x402/core`, `@x402/hedera`, `@x402/express` and `@x402/fetch` 2.33.0, and `express` 5.
- Real-money checks (M3.18) need a funded mainnet CEO account: HBAR for fees and USDC `0.0.456858` for seeds and payouts. `/llm` with an upstream also needs USDC on that upstream's network in the CEO EVM wallet.

## Amendment (2026-12-05, M3.15)

Decision 2 needs no custom settlement code. `@x402/hedera`'s `ExactHederaScheme` supports two payment flows for `cryptoTransfer`: `authorization` (the default: verify, run the handler, settle) and `upfront` (settle, then run the handler). Each gateway route sets `extra.paymentFlow = "upfront"`, so `x402HTTPResourceServer.processHTTPRequest` settles with the facilitator before it returns `payment-verified`. A refused settlement comes back as `payment-error` (402) and the handler never runs. Read from `@x402/core` and `@x402/hedera` 2.33.0 (`dist/esm`, `paymentFlow.ts`).

## Amendment (2026-12-05, M3.17)

- **`/llm` never charges for System-1.** With no `LLM_X402_URL`, or in Eco/Demo mode, the route quotes nothing and answers 404. The worker then decides with its own $0 System-1, as `routeDecision` already does when it may not pay. Decision 7 above instead had `/llm` answer from System-1 and label the answer `SYSTEM_1`. That would have charged for a free answer.
- **Upstream format.** `LLM_X402_URL` is an OpenAI-compatible `/chat/completions` endpoint. `LLM_X402_MODEL_FAST` and `LLM_X402_MODEL_FRONTIER` (plain config) name the model for each price tier. The reply must be one JSON `SystemOneDecision`, or the call fails.
- **A failed upstream call is refunded.** When a handler throws after settlement, the gateway returns the price from the CEO to the payer, once per payment (`transferOnce` keyed by the payment's transaction id). This covers every route, not only Lüders queries (decision 013).

## Amendment (2026-12-05, M3.20)

Testnet rehearsal before mainnet. `deployments.json` now holds `hedera.mainnet` and `hedera.testnet`, each with its Circle USDC (`0.0.456858`, `0.0.429274`) and its own ledger topic, and `HEDERA_NETWORK` picks one; the old single `hedera.network` field, and the boot check that refused a mismatch, are gone, so switching networks is an env change only. Verified 2026-12-05: `https://api.testnet.blocky402.com/supported` lists `hedera:testnet` (`exact`, fee payer `0.0.7162784`); USDC `0.0.429274` on `testnet.mirrornode.hedera.com` is "USD Coin", 6 decimals, no custom fees; Circle's public faucet (faucet.circle.com) serves Hedera Testnet; `hedera:setup` associated a testnet CEO account with it. The EVM side has a single profile (Base Sepolia) and needs none.
