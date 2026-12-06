import { describe, expect, it } from "vitest";
import { createSystemTwo, DEFAULT_MODELS, loadLlmConfig, type LlmConfig, type SystemTwoInput } from "./llm";

const input: SystemTwoInput = {
  toxicityScore: 44, recommendedAction: "ALLOW_AGGRESSIVE", preCrashAlert: false, riskAppetite: 0.4,
  systemOne: { action: "BACKRUN", confidence: 0.55, sizeBps: 4_000 },
};
/** A fixed public placeholder, never a real key. */
const KEY = "test-key-not-a-secret";
const completion = (content: string) => Response.json({ choices: [{ message: { content } }] });
const claudeMessage = (text: string, stopReason = "end_turn") => Response.json({
  id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [{ type: "text", text }],
  stop_reason: stopReason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
});

type Sent = { url: string; headers: Headers; body: Record<string, unknown> & { model: string; messages: { role: string; content: string }[] } };

/** A provider stand-in that records each request and answers with `reply`. */
function provider(config: LlmConfig, reply: () => Response) {
  const sent: Sent[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return reply();
  }) as typeof globalThis.fetch;
  return { systemTwo: createSystemTwo(config, fetch, 1_000), sent };
}

const x402: LlmConfig = { provider: "x402", url: "https://llm.example/v1/chat/completions", models: { FAST: "small", FRONTIER: "large" } };
const keyed = (p: "nvidia" | "openai" | "openrouter" | "anthropic"): LlmConfig => ({ provider: p, apiKey: KEY, models: DEFAULT_MODELS[p] });

describe("System-2 over x402", () => {
  it("asks the tier's model with the worker's context and returns its typed decision, with no auth header", async () => {
    const { systemTwo, sent } = provider(x402, () => completion('{"action":"HEDGE","confidence":0.7,"sizeBps":1200}'));
    expect(await systemTwo("FRONTIER", input)).toEqual({ action: "HEDGE", confidence: 0.7, sizeBps: 1_200 });
    expect([sent[0]?.url, sent[0]?.body.model, sent[0]?.headers.has("authorization")]).toEqual([x402.url, "large", false]);
    expect(JSON.parse(sent[0]?.body.messages.at(-1)?.content ?? "")).toEqual(input);
    await systemTwo("FAST", input);
    expect(sent[1]?.body.model).toBe("small");
  });

  it("strips size from a PASS", async () => {
    const { systemTwo } = provider(x402, () => completion('{"action":"PASS","confidence":0.9,"sizeBps":5000}'));
    expect(await systemTwo("FAST", input)).toEqual({ action: "PASS", confidence: 0.9, sizeBps: 0 });
  });

  it("fails loudly on an upstream error, a non-completion, prose, or an out-of-schema decision", async () => {
    await expect(provider(x402, () => new Response("busy", { status: 503 })).systemTwo("FAST", input)).rejects.toThrow(/503/);
    await expect(provider(x402, () => Response.json({ error: "x" })).systemTwo("FAST", input)).rejects.toThrow(/not a chat completion/);
    await expect(provider(x402, () => completion("I think you should hedge.")).systemTwo("FAST", input)).rejects.toThrow(/JSON/);
    await expect(provider(x402, () => completion('{"action":"YOLO","confidence":2,"sizeBps":1}')).systemTwo("FAST", input)).rejects.toThrow(/schema/);
  });

  it("refuses to send input outside the schema", async () => {
    const { systemTwo, sent } = provider(x402, () => completion("{}"));
    await expect(systemTwo("FAST", { ...input, toxicityScore: 101 })).rejects.toThrow();
    expect(sent).toEqual([]);
  });
});

describe("System-2 from a keyed provider", () => {
  it.each([
    ["nvidia", "https://integrate.api.nvidia.com/v1/chat/completions", "max_tokens"],
    ["openai", "https://api.openai.com/v1/chat/completions", "max_completion_tokens"],
    ["openrouter", "https://openrouter.ai/api/v1/chat/completions", "max_tokens"],
  ] as const)("%s: posts to its endpoint with the key as a bearer token and its default model", async (p, url, cap) => {
    const { systemTwo, sent } = provider(keyed(p), () => completion('{"action":"BACKRUN","confidence":0.8,"sizeBps":3000}'));
    expect(await systemTwo("FAST", input)).toEqual({ action: "BACKRUN", confidence: 0.8, sizeBps: 3_000 });
    expect([sent[0]?.url, sent[0]?.headers.get("authorization"), sent[0]?.body.model]).toEqual([url, `Bearer ${KEY}`, DEFAULT_MODELS[p].FAST]);
    expect(sent[0]?.body[cap]).toBeGreaterThan(0);
  });

  it("turns thinking off where the provider has reasoning models, and asks OpenAI for JSON mode", async () => {
    const body = async (p: "nvidia" | "openai" | "openrouter") => {
      const { systemTwo, sent } = provider(keyed(p), () => completion('{"action":"PASS","confidence":0.5,"sizeBps":0}'));
      await systemTwo("FAST", input);
      return sent[0]?.body;
    };
    expect(await body("nvidia")).toMatchObject({ chat_template_kwargs: { enable_thinking: false } });
    expect(await body("openrouter")).toMatchObject({ reasoning: { enabled: false } });
    expect(await body("openai")).toMatchObject({ response_format: { type: "json_object" } });
  });

  it("reads the decision past a reasoning model's <think> block and a code fence", async () => {
    const { systemTwo } = provider(keyed("nvidia"), () => completion('<think>if {x} then hedge</think>\n```json\n{"action":"HEDGE","confidence":0.6,"sizeBps":500}\n```'));
    expect(await systemTwo("FRONTIER", input)).toEqual({ action: "HEDGE", confidence: 0.6, sizeBps: 500 });
  });

  it("never puts the key in an error", async () => {
    const { systemTwo } = provider(keyed("openrouter"), () => new Response(`bad key ${KEY}`, { status: 401 }));
    const error = await systemTwo("FAST", input).catch((e: Error) => e);
    expect(String(error)).toMatch(/401/);
    expect(String(error)).not.toContain(KEY);
  });

  it("anthropic: asks the Messages API for a schema-bound decision at low effort", async () => {
    const { systemTwo, sent } = provider(keyed("anthropic"), () => claudeMessage('{"action":"HEDGE","confidence":0.75,"sizeBps":900}'));
    expect(await systemTwo("FRONTIER", input)).toEqual({ action: "HEDGE", confidence: 0.75, sizeBps: 900 });
    expect([sent[0]?.url, sent[0]?.headers.get("authorization"), sent[0]?.body.model]).toEqual(["https://api.anthropic.com/v1/messages", `Bearer ${KEY}`, "claude-opus-5-5"]);
    expect(sent[0]?.body.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
  });

  it("anthropic: a refusal fails the call (the gateway refunds it)", async () => {
    const { systemTwo } = provider(keyed("anthropic"), () => claudeMessage("", "refusal"));
    await expect(systemTwo("FAST", input)).rejects.toThrow(/refused/);
  });
});

describe("loadLlmConfig", () => {
  it("is off without LLM_PROVIDER", () => {
    expect(loadLlmConfig({})).toBeNull();
    expect(loadLlmConfig({ LLM_PROVIDER: "" })).toBeNull();
  });

  it("takes each provider's default models, and LLM_MODEL_* overrides them", () => {
    expect(loadLlmConfig({ LLM_PROVIDER: "openai", LLM_KEY_OPENAI: KEY })).toEqual({ provider: "openai", apiKey: KEY, models: DEFAULT_MODELS.openai });
    expect(loadLlmConfig({ LLM_PROVIDER: "nvidia", LLM_KEY_NVIDIA: KEY, LLM_MODEL_FAST: "z-ai/glm-5.3-flash", LLM_MODEL_FRONTIER: "" })?.models)
      .toEqual({ FAST: "z-ai/glm-5.3-flash", FRONTIER: DEFAULT_MODELS.nvidia.FRONTIER });
  });

  it("names what is missing or malformed, never a value", () => {
    expect(() => loadLlmConfig({ LLM_PROVIDER: "anthropic" })).toThrow(/LLM_KEY_ANTHROPIC/);
    expect(() => loadLlmConfig({ LLM_PROVIDER: "x402", LLM_KEY_NVIDIA: KEY })).toThrow(/LLM_X402_URL/);
    const typo = (() => { try { loadLlmConfig({ LLM_PROVIDER: "claude", LLM_KEY_ANTHROPIC: KEY }); } catch (e) { return String(e); } })();
    expect(typo).toMatch(/LLM_PROVIDER/);
    expect(typo).not.toContain(KEY);
  });

  it("reads only the chosen provider's key, so the others can wait in .env for a swap", () => {
    const env = { LLM_KEY_NVIDIA: "nv-key", LLM_KEY_OPENROUTER: "or-key" };
    expect(loadLlmConfig({ ...env, LLM_PROVIDER: "openrouter" })).toMatchObject({ provider: "openrouter", apiKey: "or-key" });
    expect(loadLlmConfig({ ...env, LLM_PROVIDER: "nvidia" })).toMatchObject({ provider: "nvidia", apiKey: "nv-key" });
    expect(() => loadLlmConfig({ ...env, LLM_PROVIDER: "openai" })).toThrow(/LLM_KEY_OPENAI/);
  });

  it("x402 needs its URL and both model names, and no key", () => {
    expect(loadLlmConfig({ LLM_PROVIDER: "x402", LLM_X402_URL: x402.url, LLM_MODEL_FAST: "small", LLM_MODEL_FRONTIER: "large" })).toEqual(x402);
  });
});
