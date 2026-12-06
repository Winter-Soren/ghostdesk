import { afterEach, describe, expect, it, vi } from "vitest";
import { stringToHex } from "viem";
import { daemonCommands } from "./daemonCommands";
import { SANDBOX } from "./params";

const seed = { masterSeed: "0x00" } as never;

afterEach(() => vi.unstubAllGlobals());

describe("live reinitialization", () => {
  it("uses the CEO wallet to sign the daemon's challenge before posting a reset", async () => {
    const operator = `0x${"11".repeat(20)}` as const;
    const signature = `0x${"22".repeat(65)}`;
    const message = "Reinitialize the testnet firm";
    const posted: unknown[] = [];
    vi.stubGlobal("window", { ethereum: { request: async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === "eth_accounts") return [operator];
      if (method === "personal_sign" && params?.[0] === stringToHex(message) && params?.[1] === operator) return signature;
      throw new Error(`unexpected wallet request ${method}`);
    } } });
    vi.stubGlobal("fetch", async (url: string, init: { method?: string; body?: string }) => {
      expect(new URL(url).pathname).toBe("/api/firm/reinitialize");
      if (!init.method) return Response.json({ operator, message, topicId: "0.0.500", expiresAt: 1_120 });
      posted.push(JSON.parse(init.body ?? "null"));
      return Response.json({ accepted: true }, { status: 202 });
    });

    expect(daemonCommands.reinitialize).toBeTypeOf("function");
    await daemonCommands.reinitialize?.({ account: operator, topicId: "0.0.500" });
    expect(posted).toEqual([{ topicId: "0.0.500", expiresAt: 1_120, signature }]);
  });

  it("refuses to sign when the selected wallet or reviewed firm changes", async () => {
    const operator = `0x${"11".repeat(20)}` as const;
    const other = `0x${"22".repeat(20)}` as const;
    const request = vi.fn(async (_request: { method: string }) => [other, operator]);
    vi.stubGlobal("window", { ethereum: { request } });
    const fetch = vi.fn(async () => Response.json({ operator, message: "Reset", topicId: "0.0.500", expiresAt: 1_120 }));
    vi.stubGlobal("fetch", fetch);

    await expect(daemonCommands.reinitialize?.({ account: operator, topicId: "0.0.499" })).rejects.toThrow(/firm changed/i);
    expect(request).not.toHaveBeenCalled();
    await expect(daemonCommands.reinitialize?.({ account: operator, topicId: "0.0.500" })).rejects.toThrow(/select the CEO wallet/i);
    expect(request.mock.calls.map(([call]) => call.method)).toEqual(["eth_accounts"]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("live genesis", () => {
  it("registers the root, then hires the opening fleet the button promises", async () => {
    const calls: { path: string; body: { label?: string; role?: string } }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      calls.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ agentId: calls.length, txs: [{ step: "USDC deposit", chain: "EVM", kind: "tx", ref: `0x${calls.length}` }] }), { status: 200 });
    });

    const progress: string[] = [];
    const hired = await daemonCommands.genesis(new Uint8Array([1, 2, 3]), seed, 0, (p) => progress.push(`${p.done}/${p.total} ${p.label}`));

    expect(calls.map((c) => c.path)).toEqual(["/api/genesis/register-root", ...SANDBOX.INITIAL_FLEET.map(() => "/api/agents/spawn")]);
    expect(calls.slice(1).map((c) => c.body.label)).toEqual(SANDBOX.INITIAL_FLEET.map((w) => w.label));
    const total = SANDBOX.INITIAL_FLEET.length;
    expect(progress).toEqual(SANDBOX.INITIAL_FLEET.map((w, i) => `${i}/${total} ${w.label}`));
    expect(hired.map((h) => [h.label, h.txs[0]?.step])).toEqual(SANDBOX.INITIAL_FLEET.map((w) => [w.label, "USDC deposit"]));
  });

  it("refuses a daemon reply that carries no receipt, rather than showing a half-empty one", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ agentId: 1 }), { status: 200 }));
    await expect(daemonCommands.spawn({ ...SANDBOX.INITIAL_FLEET[0], ...SANDBOX.GENOME_DEFAULTS, seedUsdc6: SANDBOX.SEED_USDC6 })).rejects.toThrow();
  });

  it("stops hiring and says why when the daemon refuses a worker", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      new URL(url).pathname.endsWith("register-root") ? new Response("{}") : new Response(JSON.stringify({ error: "budget breaker open" }), { status: 409 }));

    await expect(daemonCommands.genesis(new Uint8Array([1]), seed, 0)).rejects.toThrow(/budget breaker open/);
  });
});
