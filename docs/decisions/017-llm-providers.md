# 017: System-2 LLM providers and one optional key

**Date:** 2026-12-06 · **Status:** accepted · **Applies to:** `hedera-economy` (`llm.ts`), `ceo-daemon` (config) · **Amends:** decision 012 §7, AGENTS.md §3.1

## Context

Decision 012 bought System-2 inference only over x402, so no LLM key existed. In practice the only x402 upstream we found (Telnyx) charges USDC on Base mainnet. The demo then depends on a funded mainnet wallet, and a judge cannot swap models. The team asked for four keyed providers, chosen in `.env` and swappable between demo runs.

## What we verified (2026-12-06)

- **NVIDIA build.** `POST https://integrate.api.nvidia.com/v1/chat/completions` is OpenAI-compatible, with `Authorization: Bearer <nvapi key>`. `GET /v1/models` (public) lists `nvidia/nemotron-3.5-lightning-30b-a3b` and `nvidia/nemotron-3-ultra-550b-a55b`.
- **Anthropic.** `@anthropic-ai/sdk` 1.17.0 (peer `zod ^3.25 || ^4`). It sends the key as `Authorization: Bearer`. Model ids `claude-haiku-5-5` and `claude-opus-5-5`. Opus 5.5 cannot turn thinking off, so we use `output_config.effort: "low"`. `output_config.format` takes a JSON schema (`zodOutputFormat`).
- **OpenAI.** `POST https://api.openai.com/v1/chat/completions` with Bearer auth. GPT-5.x models take `max_completion_tokens`, not `max_tokens`. Ids `gpt-5.6-luna` and `gpt-5.6-sol`, cross-checked against OpenRouter's public `/api/v1/models`, which lists `openai/gpt-5.6-luna` and `openai/gpt-5.6-sol`.
- **OpenRouter.** `POST https://openrouter.ai/api/v1/chat/completions` with Bearer auth. Its public `/api/v1/models` lists `anthropic/claude-haiku-5.5` and `anthropic/claude-opus-5.5`.

Calls through a real key were not made: no key was configured when this was written. The request shapes are pinned by tests against recorded endpoints.

## Decisions

1. **`LLM_PROVIDER`** is one of `nvidia`, `anthropic`, `openai`, `openrouter`, `x402`, or empty (off). The x402 path of decision 012 is unchanged; it moved from `LLM_X402_MODEL_*` to the shared `LLM_MODEL_FAST` / `LLM_MODEL_FRONTIER`.
2. **One optional secret, `LLM_API_KEY`,** used only by keyed providers. AGENTS.md §3.1 still says nothing may *require* a fourth secret, and nothing does: with `LLM_PROVIDER` empty or `x402`, the three bootstrap secrets run everything. The key is parsed once at boot, goes only into the provider's auth header, and never appears in logs, errors, HCS or the browser. The boot log names the provider and models only.
3. **Default models per provider** (a fast tier and a frontier tier) live in `DEFAULT_MODELS` in `llm.ts`. `LLM_MODEL_*` overrides either one. Switching providers is a `.env` edit plus a daemon restart.
4. **Decisions come back as one JSON `SystemOneDecision`.** Anthropic gets schema-bound output. The OpenAI-compatible providers get JSON mode where it exists (OpenAI, x402). Every reply is read past `<think>` blocks and code fences, then parsed with Zod. Anything else fails the call, and the gateway refunds the worker (decision 012, M3.17). A Claude refusal fails the same way.
5. **No retries.** Each attempt may be billed. The SDK runs with `maxRetries: 0` and the gateway's paid-call timeout.
6. **The budget breaker** still counts each sold call at its x402 tier price, as an estimate of provider spend (AGENTS.md §3.7). The provider bills its own account.

## Consequences

- New dependency in `packages/hedera-economy`: `@anthropic-ai/sdk` 1.17.0.
- Not done: Anthropic's server-side refusal `fallbacks`. A refused call is refunded and the worker falls back to System-1, which is enough for a single JSON decision.

## Amendment (2026-12-06, first live calls)

- **One key per provider.** `LLM_API_KEY` became `LLM_KEY_NVIDIA`, `LLM_KEY_ANTHROPIC`, `LLM_KEY_OPENAI` and `LLM_KEY_OPENROUTER`. Only the chosen provider's key is read, so the others can sit in `.env` and a demo swap is one line.
- **Thinking off.** With a 1,024-token cap, `nvidia/nemotron-3.5-lightning-30b-a3b` spent the whole cap reasoning and returned `content: null`. NVIDIA now gets `chat_template_kwargs: {enable_thinking: false}` and OpenRouter gets `reasoning: {enabled: false}`. Measured live: answers in 0.4–2 s, about 24 completion tokens each.
- **Free and light defaults.** NVIDIA uses `nemotron-3.5-lightning-30b-a3b` / `nemotron-3.5-super-vl-120b-a12b` (3B and 12B active parameters) on build.nvidia.com's free credits. OpenRouter uses its free `nvidia/nemotron-3.5-lightning:free` / `nvidia/nemotron-3-ultra-550b-a55b:free`. All four answered with valid decisions on 2026-12-06. `google/gemma-4-31b-it:free` returned 429 (rate-limited) and was not chosen.
