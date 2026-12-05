import { describe, expect, it } from "vitest";
import { createMirrorClient } from "./mirror";

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const client = (responses: (Response | Error)[]) => {
  const calls: string[] = [];
  const fetch = (async (url: string) => {
    calls.push(url);
    const next = responses.shift();
    if (!next || next instanceof Error) throw next ?? new Error("no more responses");
    return next;
  }) as unknown as typeof globalThis.fetch;
  return { calls, mirror: createMirrorClient("https://m.example", { fetch, sleep: async () => {}, random: () => 0, retries: 2 }) };
};

describe("mirror client", () => {
  it("returns the body, and null for 404", async () => {
    expect(await client([reply(200, { a: 1 })]).mirror.getJson("/x")).toEqual({ a: 1 });
    expect(await client([reply(404)]).mirror.getJson("/x")).toBeNull();
  });

  it("retries network errors, 5xx and 429, then succeeds", async () => {
    const { calls, mirror } = client([new Error("ECONNRESET"), reply(503), reply(200, { ok: true })]);
    expect(await mirror.getJson("/api/v1/x")).toEqual({ ok: true });
    expect(calls).toEqual(["https://m.example/api/v1/x", "https://m.example/api/v1/x", "https://m.example/api/v1/x"]);
  });

  it("gives up after the retry budget, and at once on a 4xx", async () => {
    await expect(client([reply(500), reply(500), reply(429)]).mirror.getJson("/x")).rejects.toThrow(/after 3 attempts.*429/);
    const bad = client([reply(400), reply(200)]);
    await expect(bad.mirror.getJson("/x")).rejects.toThrow(/400/);
    expect(bad.calls).toHaveLength(1);
  });
});
