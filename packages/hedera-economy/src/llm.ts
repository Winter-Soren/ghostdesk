// System-2 over x402 (decision 012): one chat completion per call from an OpenAI-compatible upstream that charges
// over x402. The CEO pays from its EVM wallet through an injected paying fetch (`@x402/fetch` in the daemon), so no
// LLM API key exists to leak or rotate.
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

export interface X402LlmConfig {
  /** LLM_X402_URL: an OpenAI-compatible `/chat/completions` endpoint that charges over x402. */
  url: string;
  models: Record<LlmTier, string>;
  /** A fetch that answers 402 by paying (the daemon's `wrapFetchWithPayment`). */
  fetch: typeof fetch;
  timeoutMs: number;
}

/** Enough tokens for one JSON decision; caps what a runaway answer can cost. */
const MAX_TOKENS = 120;
const PROMPT = [
  "You are the System-2 risk brain of an autonomous trading agent. System-1 was unsure.",
  'Reply with one JSON object only: {"action":"BACKRUN"|"HEDGE"|"PASS","confidence":0..1,"sizeBps":0..10000}.',
  "PASS means sizeBps 0. Never exceed what the MPS recommendedAction allows; under a preCrashAlert prefer PASS or HEDGE.",
].join("\n");

const Completion = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) });

export function createX402SystemTwo(c: X402LlmConfig): SystemTwo {
  return async (tier, input) => {
    // No retry: each attempt is a separate paid call, and a timed-out one may still have been charged.
    const res = await c.fetch(c.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: c.models[tier],
        temperature: 0,
        max_tokens: MAX_TOKENS,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: PROMPT },
          { role: "user", content: JSON.stringify(SystemTwoInput.parse(input)) },
        ],
      }),
      signal: AbortSignal.timeout(c.timeoutMs),
    });
    if (!res.ok) throw new Error(`system-2: upstream answered ${res.status} for the ${tier} model`);
    const completion = Completion.safeParse(await res.json());
    if (!completion.success) throw new Error("system-2: upstream reply is not a chat completion");
    const content = completion.data.choices[0]?.message.content ?? "";
    let decision: unknown;
    try {
      decision = JSON.parse(content);
    } catch {
      throw new Error("system-2: the model did not answer with JSON");
    }
    const parsed = SystemOneDecision.safeParse(decision);
    if (!parsed.success) throw new Error("system-2: the model's decision is out of schema");
    // A model cannot buy past the PASS rule: a PASS never carries size.
    return parsed.data.action === "PASS" ? { ...parsed.data, sizeBps: 0 } : parsed.data;
  };
}
