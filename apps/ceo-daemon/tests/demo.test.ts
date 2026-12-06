import type { LedgerEntry } from "@ghostdesk/hedera-economy";
import { DAEMON, type HcsLedgerMessage } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { demoGenome, DemoStepError, runDemo, WAIT_EPOCHS, type ControlReply, type DemoDeps } from "../src/demo";
import type { RelayOutcome } from "../src/relayer";

const ROOT = `0x${"ab".repeat(32)}` as const;
const EVM_TX = `0x${"11".repeat(32)}` as const;
const DUMP_TX = `0x${"22".repeat(32)}` as const;
const CLONE_TX = `0x${"33".repeat(32)}` as const;
const HEDERA_TX = "0.0.5005@1765000000.000000001";

const base = (agentId: number) => ({ v: 1 as const, ts: 1_765_000_000, agentId });
const spawn = (agentId: number, label: string, generation = 0, parent = 1): HcsLedgerMessage => ({
  ...base(agentId), type: "SPAWN", ensName: `${label}.ghostdesk.eth`, hederaAccount: `0.0.${7000 + agentId}`,
  genome: { ...demoGenome({ label, role: "BACKRUN", riskAppetite: 0.5 }), label, generation, parentAgentId: generation > 0 ? parent : null },
});
const payout: HcsLedgerMessage = { ...base(1), type: "PERFORMANCE_PAYOUT", amountUsdc: "4200", evmTx: EVM_TX, hederaTx: HEDERA_TX };
const defaulted: HcsLedgerMessage = { ...base(4), type: "LOAN_DEFAULTED", lenderAgentId: 2, scheduleId: "0.0.9001", outstandingUsdc: "20500" };
const contagion: HcsLedgerMessage = {
  ...base(4), type: "CONTAGION", lenderAgentId: 2, writtenOffUsdc: "20500", lenderScoreBefore: 724, lenderScoreAfter: 700, spreadTighteningBps: 25,
};
const frozen: HcsLedgerMessage = { ...base(1), type: "CLONE_FROZEN", leafIndex: 0, evmTx: CLONE_TX };
const cut: HcsLedgerMessage = { ...base(1), type: "GUILLOTINE", reason: "CLONE", sweptUsdc: "30000", hederaTx: HEDERA_TX };
const executed: RelayOutcome = { kind: "EXECUTED", tx: EVM_TX, returnedUsdc6: 1_004_200n, rebate: { logIndex: 3, agentShareUsdc6: 4_200n, profitUsdc6: 21_000n } };

type Handler = (body: unknown) => ControlReply;

/** A daemon whose ledger grows as control calls land and epochs pass; sleeping advances the clock. */
function fakeDaemon(o: { history?: HcsLedgerMessage[]; routes?: Record<string, Handler>; receipt?: RelayOutcome; story?: boolean; epochMs?: number; storyAtEpoch?: number } = {}) {
  let nowMs = 0;
  const epochMs = o.epochMs ?? DAEMON.EPOCH_MS;
  let epochs = 0;
  const entries: LedgerEntry[] = [];
  const append = (message: HcsLedgerMessage) => entries.push({ sequenceNumber: entries.length + 1, consensusTimestamp: "0", message });
  (o.history ?? []).forEach(append);
  // What the epoch loop logs after the whale shock, one item per elapsed epoch.
  const pending: (HcsLedgerMessage | null)[] = [];
  const calls: string[] = [];
  let nextAgentId = 1;
  const routes: Record<string, Handler> = {
    "/api/genesis/register-root": () => (append({ ...base(0), type: "GENESIS", vaultRoot: ROOT, minEntropyBits: 7.9 }), { status: 200, json: { vaultRoot: ROOT } }),
    "/api/agents/spawn": (body) => {
      const agentId = nextAgentId++;
      append(spawn(agentId, (body as { label: string }).label));
      return { status: 200, json: { agentId } };
    },
    "/api/chaos/whale-swap": () => {
      if (o.story !== false) pending.push(...Array<null>(o.storyAtEpoch ?? 0).fill(null), payout, defaulted, contagion);
      return { status: 200, json: { stress: 1, dumpTx: DUMP_TX, toxicityScore: 80, award: null, execution: null } };
    },
    "/api/chaos/clone-attack": () => {
      append(frozen);
      pending.push(cut, spawn(9, "arb-g1", 1));
      return { status: 200, json: { kind: "CLONE_FROZEN", tx: CLONE_TX, agentId: 1, leafIndex: 0 } };
    },
    ...o.routes,
  };
  const lines: string[] = [];
  const deps: DemoDeps = {
    async control(path, body) {
      calls.push(path);
      const handler = routes[path];
      if (!handler) throw new Error(`fake daemon: no route ${path}`);
      return handler(body);
    },
    async ledger() {
      return [...entries];
    },
    labFrames: async () => new Uint8Array([1, 2, 3]),
    relayReceipt: async () => o.receipt ?? executed,
    async sleep(ms) {
      nowMs += ms;
      while (epochMs > 0 && (epochs + 1) * epochMs <= nowMs) {
        epochs++;
        const next = pending.shift();
        if (next) append(next);
      }
    },
    epochsSeen: () => epochs,
    nowMs: () => nowMs,
    log: (line) => lines.push(line),
  };
  return { deps, calls, lines, append, now: () => nowMs };
}

const failure = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (err: unknown) => err);
  expect(e).toBeInstanceOf(DemoStepError);
  return e as DemoStepError;
};

describe("runDemo", () => {
  it("walks genesis to respawn in order and proves every step from the ledger", async () => {
    const f = fakeDaemon();
    const steps = await runDemo(f.deps);
    expect(steps.map((s) => s.step)).toEqual(["genesis", "fleet", "whale shock", "backrun", "cross-chain payout", "default + contagion", "clone freeze", "guillotine", "respawn"]);
    expect(steps.find((s) => s.step === "fleet")?.detail).toBe("arb=#1 lender=#2 broker=#3 degen=#4");
    expect(steps.find((s) => s.step === "whale shock")?.evmTx).toBe(DUMP_TX);
    expect(steps.find((s) => s.step === "backrun")).toMatchObject({ evmTx: EVM_TX, detail: expect.stringContaining("profit 21000 usdc6") });
    expect(steps.find((s) => s.step === "cross-chain payout")?.hederaTx).toBe(HEDERA_TX);
    expect(steps.find((s) => s.step === "default + contagion")?.detail).toContain("lender score 724 → 700");
    expect(steps.find((s) => s.step === "respawn")?.detail).toContain("arb-g1.ghostdesk.eth");
  });

  it("reuses a firm that already has a seed", async () => {
    const f = fakeDaemon({
      history: [{ ...base(0), type: "GENESIS", vaultRoot: ROOT, minEntropyBits: 7.9 }],
      routes: { "/api/genesis/register-root": () => ({ status: 409, json: { error: "genesis: this firm already has a master seed" } }) },
    });
    const [genesis] = await runDemo(f.deps);
    expect(genesis?.detail).toMatch(/^firm already seeded/);
  });

  it("fails genesis on any other refusal", async () => {
    const f = fakeDaemon({ routes: { "/api/genesis/register-root": () => ({ status: 400, json: { error: "photon: low entropy" } }) } });
    const e = await failure(runDemo(f.deps));
    expect(e.step).toBe("genesis");
    expect(e.message).toContain("photon: low entropy");
  });

  it("fails the fleet step when the daemon has no room", async () => {
    const f = fakeDaemon({ routes: { "/api/agents/spawn": () => ({ status: 409, json: { error: "spawn: no room for arb" } }) } });
    expect((await failure(runDemo(f.deps))).step).toBe("fleet");
  });

  it("fails when the whale has no on-chain route to dump into", async () => {
    const f = fakeDaemon({ routes: { "/api/chaos/whale-swap": () => ({ status: 200, json: { stress: 1, dumpTx: null } }) } });
    const e = await failure(runDemo(f.deps));
    expect([e.step, e.message]).toEqual(["whale shock", expect.stringContaining("evm.pools is null")]);
  });

  it("waits out a chaos cooldown once, then retries", async () => {
    let first = true;
    const whale = { status: 200, json: { stress: 1, dumpTx: DUMP_TX } };
    const routes = { "/api/chaos/whale-swap": () => (first ? ((first = false), { status: 429, json: { error: "whale-swap cools down for one epoch" } }) : whale) };
    const g = fakeDaemon({ routes, story: false });
    g.append(payout);
    // The payout above predates the run, so the backrun step must not accept it.
    const e = await failure(runDemo(g.deps));
    expect(g.calls.filter((c) => c === "/api/chaos/whale-swap")).toHaveLength(2);
    expect(g.lines).toContain("whale shock: /api/chaos/whale-swap is cooling down, waiting one epoch");
    expect(e.step).toBe("backrun");
  });

  it("times out a step whose evidence never reaches the ledger", async () => {
    const f = fakeDaemon({ story: false });
    const e = await failure(runDemo(f.deps));
    expect(e.message).toBe(`backrun: no PERFORMANCE_PAYOUT on the ledger within ${WAIT_EPOCHS.BACKRUN} epochs`);
    expect(f.now()).toBeGreaterThanOrEqual(WAIT_EPOCHS.BACKRUN * DAEMON.EPOCH_MS);
  });

  it("counts the daemon's real epochs, which run slower than nominal on live chains", async () => {
    // The payout lands on the 14th epoch, each taking three nominal epochs: 42 nominal epochs of wall time.
    const f = fakeDaemon({ epochMs: 3 * DAEMON.EPOCH_MS, storyAtEpoch: WAIT_EPOCHS.BACKRUN - 1 });
    expect((await runDemo(f.deps)).map((s) => s.step)).toContain("cross-chain payout");
  });

  it("fails a step when the daemon stalls and finishes no epochs", async () => {
    const f = fakeDaemon({ epochMs: 0 });
    const e = await failure(runDemo(f.deps));
    expect(e.message).toMatch(/^backrun: no PERFORMANCE_PAYOUT on the ledger, and the daemon finished only 0 of 15 epochs/);
  });

  it("ignores another firm's daemon on the same topic", async () => {
    // A teammate's rehearsal cuts and respawns its own agent; this firm's clone victim is never cut.
    const f = fakeDaemon({
      routes: {
        "/api/chaos/clone-attack": () => {
          [frozen, { ...cut, agentId: 47 }, spawn(48, "rehearsal-lender-g28", 28, 47)].forEach(f.append);
          return { status: 200, json: { kind: "CLONE_FROZEN", tx: CLONE_TX, agentId: 1, leafIndex: 0 } };
        },
      },
    });
    const e = await failure(runDemo(f.deps));
    expect(e.message).toBe(`guillotine: no GUILLOTINE on the ledger within ${WAIT_EPOCHS.GUILLOTINE} epochs`);
  });

  it("requires a new firm's genesis to carry the vault root its call returned", async () => {
    const f = fakeDaemon({
      history: [{ ...base(0), type: "GENESIS", vaultRoot: `0x${"cd".repeat(32)}`, minEntropyBits: 7.9 }],
      routes: { "/api/genesis/register-root": () => ({ status: 200, json: { vaultRoot: ROOT } }) },
    });
    expect((await failure(runDemo(f.deps))).step).toBe("genesis");
  });

  it("rejects a payout whose evm tx carries no MevRebated backrun", async () => {
    const f = fakeDaemon({ receipt: { kind: "CLONE_FROZEN", tx: EVM_TX, agentId: 1, leafIndex: 0 } });
    expect((await failure(runDemo(f.deps))).step).toBe("backrun");
  });

  it("fails the clone step when no vault freezes", async () => {
    const f = fakeDaemon({ routes: { "/api/chaos/clone-attack": () => ({ status: 409, json: { error: "no ACTIVE agent has burned a leaf yet" } }) } });
    const e = await failure(runDemo(f.deps));
    expect([e.step, e.message]).toEqual(["clone freeze", expect.stringContaining("burned a leaf")]);
  });
});
