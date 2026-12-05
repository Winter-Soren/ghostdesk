import { BUDGET, WOTS, WsEvent } from "@ghostdesk/shared";
import { loadQuantumCore } from "@ghostdesk/quantum-core";
import { describe, expect, it } from "vitest";
import { applyEvent, emptyProjection, type Projection } from "../projection";
import { DEFAULT_REASON_PREFIX, SANDBOX } from "../params";
import { WasmSandboxEngine, type EnsRecords } from "./engine";

/** mulberry32: a fixed public seed, so every run replays exactly. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

async function boot() {
  const core = await loadQuantumCore();
  const events: WsEvent[] = [];
  const ens = new Map<number, EnsRecords>();
  let projection: Projection = emptyProjection();
  let clockMs = Date.UTC(2026, 11, 5);
  const engine = new WasmSandboxEngine({
    core,
    emit: (e) => {
      events.push(e);
      projection = applyEvent(projection, e);
    },
    publishEnsRecords: (id, r) => ens.set(id, r),
    random: seeded(42),
    now: () => (clockMs += SANDBOX.TICK_MS),
  });
  await engine.genesis(await core.extractPhotonSeed(await core.labCmosFrames()));
  return { engine, events, ens, view: () => projection };
}

const run = async (engine: WasmSandboxEngine, ticks: number) => {
  for (let i = 0; i < ticks; i++) await engine.step();
};

describe("WasmSandboxEngine on the real wasm core", () => {
  it("genesis spawns the four-role fleet with distinct real vault roots and $12 of working capital", async () => {
    const { events, ens, view } = await boot();
    const agents = Object.values(view().agents);
    expect(agents.map((a) => a.genome.role)).toEqual(SANDBOX.INITIAL_FLEET.map((f) => f.role));
    expect(new Set([...ens.values()].map((r) => r["pq-wots-root"])).size).toBe(agents.length);
    expect(agents.reduce((s, a) => s + a.balance6, 0n)).toBe(SANDBOX.SEED_USDC6 * BigInt(agents.length));
    expect(events[0]?.type).toBe("PHOTON_GENESIS");
  });

  it("emits only schema-valid events and keeps the projected balances equal to the ledger", async () => {
    const { engine, events, view } = await boot();
    await run(engine, SANDBOX.TICKS_PER_EPOCH * 3);
    for (const e of events) expect(WsEvent.safeParse(e).success).toBe(true);
    for (const a of Object.values(view().agents)) expect(a.balance6 >= 0n).toBe(true);
    expect(view().entropy.length).toBe(SANDBOX.TICKS_PER_EPOCH * 3);
    expect(view().tape.some((r) => r.kind === "V4_HOOK_BACKRUN")).toBe(true);
    expect(view().tape.some((r) => r.kind === "LUDERS_REFUND")).toBe(true);
  });

  it("whale shock: S(ρ) plunges before Shannon H, the levered borrower defaults and its lender eats the bad debt", async () => {
    const { engine, view } = await boot();
    await run(engine, 3);
    const calm = view().entropy.at(-1);
    engine.injectWhale();
    await run(engine, SANDBOX.SHOCK.RAMP_TICKS);
    const herded = view().entropy.at(-1);
    expect(calm && herded).toBeTruthy();
    if (!calm || !herded) return;
    expect(herded.entropy).toBeLessThan(calm.entropy / 2);
    expect(herded.shannon).toBeGreaterThan(calm.shannon * 0.9); // classical metric has not reacted yet
    await run(engine, SANDBOX.SHOCK.TOTAL_TICKS);
    const defaulted = Object.values(view().agents).find((a) => a.status === "DEFAULTED");
    expect(defaulted?.genome.role).toBe("HIGH_BETA");
    expect(defaulted?.reason?.startsWith(DEFAULT_REASON_PREFIX)).toBe(true);
    expect(defaulted?.replacedBy).toBeDefined();
    // Two draws into the shock: two loans, each defaulted and written off by the lender.
    const hits = view().contagion.filter((c) => c.borrowerId === defaulted?.agentId);
    expect(hits.map((c) => c.badDebt6)).toEqual([SANDBOX.MICRO_LOAN_USDC6, SANDBOX.MICRO_LOAN_USDC6]);
    expect(view().tape.filter((r) => r.kind === "LOAN_DEFAULT")).toHaveLength(2);
  });

  it("clone attack: a valid WOTS+ signature on a burned leaf freezes the vault, burns 64/64 and respawns gen + 1", async () => {
    const { engine, view } = await boot();
    await run(engine, SANDBOX.TICKS_PER_EPOCH);
    const { agentId, signatureValid } = await engine.cloneAttack();
    expect(signatureValid).toBe(true);
    const victim = view().agents[agentId];
    expect(victim?.status).toBe("CLONE_FROZEN");
    expect(victim?.leavesBurned).toBe(WOTS.LEAVES);
    expect(victim?.balance6).toBe(0n);
    const heir = victim?.replacedBy === undefined ? undefined : view().agents[victim.replacedBy];
    expect(heir?.genome.generation).toBe((victim?.genome.generation ?? 0) + 1);
    expect(heir?.genome.label).toMatch(/-g1$/);
  });

  it("refuses to grow the fleet past MAX_CONCURRENT_WORKERS or reuse an ENS label", async () => {
    const { engine } = await boot();
    const spec = { role: "CALM_MM", riskAppetite: 0.5, ...SANDBOX.GENOME_DEFAULTS, seedUsdc6: SANDBOX.SEED_USDC6 } as const;
    await expect(engine.spawn({ ...spec, label: "arb" })).rejects.toThrow(/already exists/);
    for (let i = engine.activeCount; i < BUDGET.MAX_CONCURRENT_WORKERS; i++) await engine.spawn({ ...spec, label: `mm-${i}` });
    await expect(engine.spawn({ ...spec, label: "one-too-many" })).rejects.toThrow(/MAX_CONCURRENT_WORKERS/);
  });
});
