import { afterEach, describe, expect, it, vi } from "vitest";
import { daemonCommands } from "./daemonCommands";
import { SANDBOX } from "./params";

const seed = { masterSeed: "0x00" } as never;

afterEach(() => vi.unstubAllGlobals());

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
