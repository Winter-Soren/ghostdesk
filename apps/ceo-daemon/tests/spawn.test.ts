import { ENS_RECORDS as K, FAUCET, SPAWN, type AgentGenome } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { FleetFullError } from "../src/fleet";
import { CeoUnderfundedError, genesis, GenesisError, spawnAgent, spawnReceipt } from "../src/spawn";
import { rig } from "./fakes";

const genome: AgentGenome = {
  version: 1, role: "SIGNAL_SELLER", label: "signal-g1", generation: 1, parentAgentId: null,
  params: { riskAppetite: 0.3, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "500000", heartbeatMs: 5_000 },
};

describe("genesis", () => {
  it("seals the photon master seed, logs GENESIS once and refuses a second genesis", async () => {
    const r = rig();
    const frames = await r.deps.quantum.labCmosFrames();
    const out = await genesis(r.deps, frames);
    const photonSeed = (await r.deps.quantum.extractPhotonSeed(frames)).masterSeed;
    expect(JSON.stringify(r.store.db.prepare("SELECT * FROM journal").all())).not.toContain(photonSeed.slice(2));
    expect(r.hcs().map((m) => m.type)).toEqual(["GENESIS"]);
    expect(r.events).toContainEqual({ type: "PHOTON_GENESIS", fanoFactor: out.fanoFactor, minEntropyBits: out.minEntropyBits, vaultRoot: out.vaultRoot });
    await expect(genesis(r.deps, frames)).rejects.toThrow(GenesisError);
  });

  it("refuses a low-entropy frame", async () => {
    await expect(genesis(rig().deps, new Uint8Array(4096))).rejects.toThrow(/min-entropy/);
  });
});

describe("spawn pipeline", () => {
  it("refuses to spawn before genesis, and past the fleet cap", async () => {
    const r = rig();
    await expect(spawnAgent(r.deps, genome)).rejects.toThrow(GenesisError);
    r.fill();
    await expect(spawnAgent(r.deps, genome)).rejects.toThrow(FleetFullError);
  });

  it("records every paid step's transaction, in the order it happened, and replays them on a retry", async () => {
    const r = rig();
    await genesis(r.deps, await r.deps.quantum.labCmosFrames());
    await spawnAgent(r.deps, genome);
    const txs = await spawnReceipt(r.store, genome.label);
    expect(txs.map((t) => `${t.chain}:${t.kind}:${t.step}`)).toEqual([
      "EVM:tx:ERC-8004 identity",
      "HEDERA:account:Hedera account",
      "HEDERA:tx:Hedera USDC seed",
      "EVM:tx:WOTS+ vault",
      "EVM:tx:USDC deposit",
      "ENS:tx:ENS subname",
      "ENS:tx:ENS records",
    ]);
    expect(txs.every((t) => t.ref.length > 0)).toBe(true);
    await spawnAgent(r.deps, genome);
    expect(await spawnReceipt(r.store, genome.label)).toEqual(txs);
  });

  it("says the firm is out of funds, with the CEO address and a faucet, before paying for anything", async () => {
    const r = rig();
    await genesis(r.deps, await r.deps.quantum.labCmosFrames());
    r.evm.ceoUsdc = SPAWN.VAULT_SEED_USDC6 - 1n;
    const refused = await spawnAgent(r.deps, genome).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(CeoUnderfundedError);
    expect((refused as Error).message).toContain("out of funds");
    expect((refused as Error).message).toContain(r.deps.ceo);
    expect((refused as Error).message).toContain(FAUCET.BASE_SEPOLIA_USDC_URL);
    expect(r.evm.calls).toEqual([]);
    expect(r.store.agentByLabel(genome.label)).toBeNull();
  });

  it("walks identity → root → Hedera account → vault → ENS → persist → HCS + WS", async () => {
    const r = rig();
    await genesis(r.deps, await r.deps.quantum.labCmosFrames());
    const a = await spawnAgent(r.deps, genome);
    expect([a.agentId, a.status, a.nextLeafIndex, a.creditScore]).toEqual([1, "ACTIVE", 0, 620]);
    expect(r.evm.calls).toEqual(["register", "createVault", "deposit"]);
    expect([r.evm.roots.get(1), r.evm.balances.get(1)]).toEqual([a.vaultRoot, SPAWN.VAULT_SEED_USDC6]);
    const account = await r.store.workerAccounts().get(1);
    expect(await r.hedera.usdcBalance(account?.accountId ?? "")).toBe(SPAWN.HEDERA_SEED_USDC6);
    const texts = await r.ens.readTexts("signal-g1.ghostdesk.eth", [K.AGENT_STATUS, K.PQ_WOTS_ROOT, K.HEDERA_ACCOUNT]);
    expect(texts).toEqual({ [K.AGENT_STATUS]: "ACTIVE", [K.PQ_WOTS_ROOT]: a.vaultRoot.toLowerCase(), [K.HEDERA_ACCOUNT]: account?.accountId });
    expect(r.hcs().map((m) => m.type)).toEqual(["GENESIS", "SPAWN"]);
    expect(r.events.map((e) => e.type)).toEqual(["PHOTON_GENESIS", "AGENT_SPAWNED"]);
  });

  it("is idempotent, and a spawn that crashed half-way finishes without repeating a done step", async () => {
    const r = rig();
    await genesis(r.deps, await r.deps.quantum.labCmosFrames());
    const write = r.ens.writeTexts.bind(r.ens);
    let failures = 1;
    r.ens.writeTexts = async (n, e) => {
      if (failures-- > 0) throw new Error("ens rpc down");
      return write(n, e);
    };
    await expect(spawnAgent(r.deps, genome)).rejects.toThrow(/ens rpc down/);
    expect(r.store.agentByLabel("signal-g1")).toBeNull();

    const a = await spawnAgent(r.deps, genome);
    const again = await spawnAgent(r.deps, genome);
    expect(again).toEqual(a);
    expect(r.evm.calls).toEqual(["register", "createVault", "deposit"]);
    expect(r.hedera.txs.filter((t) => t.kind === "CREATE")).toHaveLength(1);
    expect(r.hcs().filter((m) => m.type === "SPAWN")).toHaveLength(1);
  });
});

describe("signal route", () => {
  it("sells only for an admitted SIGNAL_SELLER, at the austerity ask when broke", async () => {
    const { signalSeller } = await import("../src/signals");
    const { X402_PRICE_USDC6 } = await import("@ghostdesk/shared");
    const r = rig();
    await genesis(r.deps, await r.deps.quantum.labCmosFrames());
    const a = await spawnAgent(r.deps, genome);
    const admit = async () => true;
    expect(await signalSeller(r.store, admit, async () => "HOMEOSTASIS", "signal-g1")).toEqual({ agentId: a.agentId, priceUsdc6: X402_PRICE_USDC6.SIGNAL_MIN });
    expect((await signalSeller(r.store, admit, async () => "AUSTERITY", "signal-g1"))?.priceUsdc6).toBe(X402_PRICE_USDC6.SIGNAL_AUSTERITY);
    expect(await signalSeller(r.store, async () => false, async () => "HOMEOSTASIS", "signal-g1")).toBeNull();
    expect(await signalSeller(r.store, admit, async () => "HOMEOSTASIS", "nobody")).toBeNull();
  });
});
