import { describe, expect, it } from "vitest";
import { createX402SystemTwo, type SystemTwoInput } from "./llm";

const input: SystemTwoInput = {
  toxicityScore: 44, recommendedAction: "ALLOW_AGGRESSIVE", preCrashAlert: false, riskAppetite: 0.4,
  systemOne: { action: "BACKRUN", confidence: 0.55, sizeBps: 4_000 },
};
const completion = (content: string) => Response.json({ choices: [{ message: { content } }] });

/** An upstream stand-in that records each request body and answers with `reply`. */
function upstream(reply: () => Response) {
  const bodies: { model: string; max_tokens: number; messages: { role: string; content: string }[] }[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return reply();
  }) as typeof globalThis.fetch;
  const systemTwo = createX402SystemTwo({ url: "https://llm.example/v1/chat/completions", models: { FAST: "small", FRONTIER: "large" }, fetch, timeoutMs: 1_000 });
  return { systemTwo, bodies };
}

describe("x402 System-2", () => {
  it("asks the tier's model with the worker's context and returns its typed decision", async () => {
    const { systemTwo, bodies } = upstream(() => completion('{"action":"HEDGE","confidence":0.7,"sizeBps":1200}'));
    expect(await systemTwo("FRONTIER", input)).toEqual({ action: "HEDGE", confidence: 0.7, sizeBps: 1_200 });
    expect(bodies[0]?.model).toBe("large");
    expect(JSON.parse(bodies[0]?.messages.at(-1)?.content ?? "")).toEqual(input);
    await systemTwo("FAST", input);
    expect(bodies[1]?.model).toBe("small");
  });

  it("strips size from a PASS", async () => {
    const { systemTwo } = upstream(() => completion('{"action":"PASS","confidence":0.9,"sizeBps":5000}'));
    expect(await systemTwo("FAST", input)).toEqual({ action: "PASS", confidence: 0.9, sizeBps: 0 });
  });

  it("fails loudly on an upstream error, a non-completion, prose, or an out-of-schema decision", async () => {
    await expect(upstream(() => new Response("busy", { status: 503 })).systemTwo("FAST", input)).rejects.toThrow(/503/);
    await expect(upstream(() => Response.json({ error: "x" })).systemTwo("FAST", input)).rejects.toThrow(/not a chat completion/);
    await expect(upstream(() => completion("I think you should hedge.")).systemTwo("FAST", input)).rejects.toThrow(/JSON/);
    await expect(upstream(() => completion('{"action":"YOLO","confidence":2,"sizeBps":1}')).systemTwo("FAST", input)).rejects.toThrow(/schema/);
  });

  it("refuses to send input outside the schema", async () => {
    const { systemTwo, bodies } = upstream(() => completion("{}"));
    await expect(systemTwo("FAST", { ...input, toxicityScore: 101 })).rejects.toThrow();
    expect(bodies).toEqual([]);
  });
});
