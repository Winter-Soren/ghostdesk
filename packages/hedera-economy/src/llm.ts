// System-2: one decision per call from the configured LLM provider (decisions 012 and 017). Either an
// OpenAI-compatible upstream that charges over x402, paid from the CEO EVM wallet with no key, or a keyed provider
// (NVIDIA build, Anthropic, OpenAI, OpenRouter) billed to its own optional LLM_KEY_<PROVIDER>.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MpsAction, QUANTUM, SystemOneDecision } from "@ghostdesk/shared";
import { z } from "zod";

export const LlmTier = z.enum(["FAST", "FRONTIER"]);
export type LlmTier = z.infer<typeof LlmTier>;

/** What the worker knows when System-1 is unsure: its MPS posture, the crash alert, its appetite and System-1's call. */
export const SystemTwoInput = z.object({
  toxicityScore: z.number().int().min(0).max(QUANTUM.TOXICITY_MAX),
  recommendedAction: MpsAction,
  preCrashAlert: z.boolean(),
  riskAppetite: z.number().min(0).max(1),
  systemOne: SystemOneDecision,
});
export type SystemTwoInput = z.infer<typeof SystemTwoInput>;

export type SystemTwo = (tier: LlmTier, input: SystemTwoInput) => Promise<SystemOneDecision>;

/**
 * Who sells System-2 (decision 017). `x402` pays per call from the CEO EVM wallet (decision 012, no key); each
 * other provider bills its own optional key, LLM_KEY_<PROVIDER>. Endpoints and model ids read on 2026-12-06.
 */
export const LlmProvider = z.enum(["nvidia", "anthropic", "openai", "openrouter", "x402"]);
export type LlmProvider = z.infer<typeof LlmProvider>;
type KeyedProvider = Exclude<LlmProvider, "x402">;

/**
 * The OpenAI-compatible providers' chat endpoints, how each caps output, and what each needs in the body. Reasoning
 * models are told not to think: one JSON decision needs none, and a model that thinks spends its whole token cap
 * before answering (nemotron-3.5-lightning returned `content: null` at 1,024 tokens, 2026-12-06).
 */
const CHAT: Record<Exclude<KeyedProvider, "anthropic">, { url: string; maxTokensField: string; body: Record<string, unknown> }> = {
  nvidia: { url: "https://integrate.api.nvidia.com/v1/chat/completions", maxTokensField: "max_tokens", body: { chat_template_kwargs: { enable_thinking: false } } },
  openai: { url: "https://api.openai.com/v1/chat/completions", maxTokensField: "max_completion_tokens", body: { response_format: { type: "json_object" } } },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", maxTokensField: "max_tokens", body: { reasoning: { enabled: false } } },
};

/** Each keyed provider's models for the two price tiers; LLM_MODEL_FAST / LLM_MODEL_FRONTIER override them. */
export const DEFAULT_MODELS: Record<KeyedProvider, Record<LlmTier, string>> = {
  // Small mixture-of-experts models (3B and 12B active): quick, and light on the build.nvidia.com free credits.
  nvidia: { FAST: "nvidia/nemotron-3.5-lightning-30b-a3b", FRONTIER: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
  anthropic: { FAST: "claude-haiku-5-5", FRONTIER: "claude-opus-5-5" },
  openai: { FAST: "gpt-5.6-luna", FRONTIER: "gpt-5.6-sol" },
  // OpenRouter's free tier (rate-limited, no charge).
  openrouter: { FAST: "nvidia/nemotron-3.5-lightning:free", FRONTIER: "nvidia/nemotron-3-ultra-550b-a55b:free" },
};

export type LlmConfig =
  | { provider: "x402"; url: string; models: Record<LlmTier, string> }
  | { provider: KeyedProvider; apiKey: string; models: Record<LlmTier, string> };

const LlmEnv = z.object({
  LLM_PROVIDER: z.union([LlmProvider, z.literal("")]).optional(),
  LLM_KEY_NVIDIA: z.string().optional(),
  LLM_KEY_ANTHROPIC: z.string().optional(),
  LLM_KEY_OPENAI: z.string().optional(),
  LLM_KEY_OPENROUTER: z.string().optional(),
  LLM_X402_URL: z.union([z.url(), z.literal("")]).optional(),
  LLM_MODEL_FAST: z.string().optional(),
  LLM_MODEL_FRONTIER: z.string().optional(),
});

const KEY_VAR = { nvidia: "LLM_KEY_NVIDIA", anthropic: "LLM_KEY_ANTHROPIC", openai: "LLM_KEY_OPENAI", openrouter: "LLM_KEY_OPENROUTER" } as const;

/** System-2's provider from env, or null when LLM_PROVIDER is empty. Throws naming the variable, never its value. */
export function loadLlmConfig(env: Record<string, string | undefined>): LlmConfig | null {
  const parsed = LlmEnv.safeParse(env);
  if (!parsed.success) throw new Error(`llm config: malformed ${[...new Set(parsed.error.issues.map((i) => String(i.path[0])))].join(", ")}`);
  const e = parsed.data;
  if (!e.LLM_PROVIDER) return null;
  if (e.LLM_PROVIDER === "x402") {
    if (!e.LLM_X402_URL || !e.LLM_MODEL_FAST || !e.LLM_MODEL_FRONTIER) throw new Error("llm config: LLM_PROVIDER=x402 needs LLM_X402_URL, LLM_MODEL_FAST and LLM_MODEL_FRONTIER");
    return { provider: "x402", url: e.LLM_X402_URL, models: { FAST: e.LLM_MODEL_FAST, FRONTIER: e.LLM_MODEL_FRONTIER } };
  }
  // Only the chosen provider's key is read, so keys for the others can sit in .env for a quick swap.
  const keyVar = KEY_VAR[e.LLM_PROVIDER];
  const apiKey = e[keyVar];
  if (!apiKey) throw new Error(`llm config: LLM_PROVIDER=${e.LLM_PROVIDER} needs ${keyVar}`);
  const defaults = DEFAULT_MODELS[e.LLM_PROVIDER];
  return { provider: e.LLM_PROVIDER, apiKey, models: { FAST: e.LLM_MODEL_FAST || defaults.FAST, FRONTIER: e.LLM_MODEL_FRONTIER || defaults.FRONTIER } };
}

/** Room for one JSON decision, plus a reasoning model's thinking; still caps what a runaway answer can cost. */
const MAX_TOKENS = 1_024;
const PROMPT = [
  "You are the System-2 risk brain of an autonomous trading agent. System-1 was unsure.",
  'Reply with one JSON object only: {"action":"BACKRUN"|"HEDGE"|"PASS","confidence":0..1,"sizeBps":0..10000}.',
  "PASS means sizeBps 0. Never exceed what the MPS recommendedAction allows; under a preCrashAlert prefer PASS or HEDGE.",
].join("\n");

const Completion = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) });

/** The model's decision, typed; a PASS never carries size, so a model cannot buy past the PASS rule. */
function toDecision(decision: unknown): SystemOneDecision {
  const parsed = SystemOneDecision.safeParse(decision);
  if (!parsed.success) throw new Error("system-2: the model's decision is out of schema");
  return parsed.data.action === "PASS" ? { ...parsed.data, sizeBps: 0 } : parsed.data;
}

/** The JSON object in a reply, past any reasoning (`<think>…</think>`) or code fence a model wraps it in. */
function jsonIn(content: string): unknown {
  const object = content.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  try {
    return JSON.parse(object ?? "");
  } catch {
    throw new Error("system-2: the model did not answer with JSON");
  }
}

interface ChatEndpoint {
  url: string;
  headers: Record<string, string>;
  maxTokensField: string;
  body: Record<string, unknown>;
}

function chatSystemTwo(c: ChatEndpoint, models: Record<LlmTier, string>, fetch: typeof globalThis.fetch, timeoutMs: number): SystemTwo {
  return async (tier, input) => {
    // No retry: each attempt is a separate paid call, and a timed-out one may still have been charged.
    const res = await fetch(c.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...c.headers },
      body: JSON.stringify({
        model: models[tier],
        [c.maxTokensField]: MAX_TOKENS,
        ...c.body,
        messages: [
          { role: "system", content: PROMPT },
          { role: "user", content: JSON.stringify(SystemTwoInput.parse(input)) },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`system-2: upstream answered ${res.status} for the ${tier} model`);
    const completion = Completion.safeParse(await res.json());
    if (!completion.success) throw new Error("system-2: upstream reply is not a chat completion");
    return toDecision(jsonIn(completion.data.choices[0]?.message.content ?? ""));
  };
}

function anthropicSystemTwo(apiKey: string, models: Record<LlmTier, string>, fetch: typeof globalThis.fetch, timeoutMs: number): SystemTwo {
  const client = new Anthropic({ apiKey, fetch, timeout: timeoutMs, maxRetries: 0 });
  return async (tier, input) => {
    const message = await client.messages.create({
      model: models[tier],
      max_tokens: MAX_TOKENS,
      // Thinking stays on (Opus 5.5 cannot turn it off); low effort keeps one decision quick and cheap.
      output_config: { effort: "low", format: zodOutputFormat(SystemOneDecision) },
      system: PROMPT,
      messages: [{ role: "user", content: JSON.stringify(SystemTwoInput.parse(input)) }],
    });
    if (message.stop_reason === "refusal") throw new Error(`system-2: the ${tier} model refused`);
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return toDecision(jsonIn(text));
  };
}

/**
 * System-2 from the configured provider. `fetch` is the transport: for x402 it must pay 402s (the daemon's
 * `wrapFetchWithPayment`); for a keyed provider it is plain fetch, and the key goes only into its auth header.
 */
export function createSystemTwo(c: LlmConfig, fetch: typeof globalThis.fetch, timeoutMs: number): SystemTwo {
  switch (c.provider) {
    case "x402":
      return chatSystemTwo({ url: c.url, headers: {}, maxTokensField: "max_tokens", body: { response_format: { type: "json_object" } } }, c.models, fetch, timeoutMs);
    case "anthropic":
      return anthropicSystemTwo(c.apiKey, c.models, fetch, timeoutMs);
    default:
      return chatSystemTwo({ ...CHAT[c.provider], headers: { authorization: `Bearer ${c.apiKey}` } }, c.models, fetch, timeoutMs);
  }
}
