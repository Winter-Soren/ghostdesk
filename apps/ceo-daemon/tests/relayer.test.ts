import { ENS_RECORDS as K, requireContract, type AgentGenome, type EntropyAttestation } from "@ghostdesk/shared";
import { decodeAbiParameters, encodeAbiParameters, encodeEventTopics, parseAbiParameters, type Hex, type Log } from "viem";
import { describe, expect, it } from "vitest";
import { backrunData, parseRelayReceipt, primeHookData, primeRequestHash, relay, relayAbi, signRelay } from "../src/relayer";
import { genesis, leafPolicies, masterSeed, spawnAgent } from "../src/spawn";
import { rig } from "./fakes";

const H = (n: number): Hex => `0x${n.toString(16).padStart(64, "0")}`;
const hook = requireContract("EntropyRebateHook");
const pool = { currency0: hook, currency1: hook, fee: 0x800000, tickSpacing: 60, hooks: hook };
const attestation: EntropyAttestation = {
  entropyWad: "900000000000000000", relativeEntWad: "10", toxicityScore: 12, mpsCommitmentHash: H(7), timestamp: 1_000, signer: hook, signature: `0x${"ab".repeat(65)}`,
};

/** A receipt log as the chain would emit it. */
function log(eventName: "WotsExecuted" | "CloneReplayDetected" | "MevRebated", args: Record<string, unknown>, data: Hex, logIndex: number): Log {
  const topics = encodeEventTopics({ abi: relayAbi, eventName, args } as never) as [Hex, ...Hex[]];
  return { address: hook, topics, data, logIndex, blockHash: H(1), blockNumber: 1n, transactionHash: H(2), transactionIndex: 0, removed: false };
}

describe("relayer encoding", () => {
  it("encodes the backrun route, attestation and signature the hook decodes", () => {
    const [route, a, sig] = decodeAbiParameters(
      parseAbiParameters("((address,address,uint24,int24,address),(address,address,uint24,int24,address)), (uint256,uint256,uint8,bytes32,uint64), bytes"),
      backrunData({ entry: pool, exit: pool }, attestation),
    );
    expect(route[0]).toEqual([hook, hook, 0x800000, 60, hook]);
    expect(a).toEqual([900000000000000000n, 10n, 12, H(7), 1_000n]);
    expect(sig).toBe(attestation.signature);
  });

  it("builds Prime hookData as abi.encode(agentId, salted requestHash)", () => {
    const hash = primeRequestHash(4, H(7), H(9));
    expect(hash).not.toBe(primeRequestHash(4, H(7), H(10)));
    expect(decodeAbiParameters(parseAbiParameters("uint256, bytes32"), primeHookData(4, hash))).toEqual([4n, hash]);
  });
});

describe("relay receipts", () => {
  const executed = log("WotsExecuted", { agentId: 3, leafIndex: 5 }, encodeAbiParameters(parseAbiParameters("bytes32, address, uint256, uint256"), [H(8), hook, 100n, 130n]), 4);
  const rebated = log("MevRebated", { agentId: 3, entryPoolId: H(6) }, encodeAbiParameters(parseAbiParameters("uint256, uint256, uint256, uint256, uint256"), [30n, 9000n, 27n, 3n, 1n]), 2);

  it("reads an execution and the hook's MevRebated with its log index", () => {
    expect(parseRelayReceipt(H(2), [rebated, executed])).toEqual({ kind: "EXECUTED", tx: H(2), returnedUsdc6: 130n, rebate: { logIndex: 2, agentShareUsdc6: 3n, profitUsdc6: 30n } });
    expect(parseRelayReceipt(H(2), [executed])).toMatchObject({ kind: "EXECUTED", rebate: null });
  });

  it("reads a clone replay, and refuses a receipt that is not a relay", () => {
    const clone = log("CloneReplayDetected", { agentId: 3, leafIndex: 5 }, encodeAbiParameters(parseAbiParameters("bytes32"), [H(8)]), 0);
    expect(parseRelayReceipt(H(2), [clone])).toEqual({ kind: "CLONE_FROZEN", tx: H(2), agentId: 3, leafIndex: 5 });
    expect(() => parseRelayReceipt(H(2), [])).toThrow(/no WotsExecuted/);
  });
});

describe("relay", () => {
  const genome: AgentGenome = {
    version: 1, role: "BACKRUN", label: "backrun-g1", generation: 1, parentAgentId: null,
    params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "500000", heartbeatMs: 5_000 },
  };

  async function spawned() {
    const r = rig();
    await genesis(r.deps, await r.deps.quantum.labCmosFrames());
    const a = await spawnAgent(r.deps, genome);
    const { seed, leafExpiry } = await masterSeed(r.store);
    const policies = leafPolicies(genome.params.maxSpendUsdcPerLeaf, leafExpiry);
    const sign = (data: Hex) => signRelay(r.deps.quantum, seed, policies, { agentId: a.agentId, leafIndex: 0, target: hook, spendAmountUsdc: "100000" }, data, 2_000);
    return { r, a, sign, deps: r.deps };
  }

  it("burns the leaf and advances nextLeafIndex", async () => {
    const { r, a, sign, deps } = await spawned();
    expect(await relay(deps, await sign("0x01"))).toMatchObject({ kind: "EXECUTED" });
    expect(r.store.agent(a.agentId)?.nextLeafIndex).toBe(1);
  });

  it("freezes a clone that signs a new intent on a burned leaf: SQLite, HCS, WS and ENS all say CLONE_FROZEN", async () => {
    const { r, a, sign, deps } = await spawned();
    await relay(deps, await sign("0x01"));
    await expect(relay(deps, await sign("0x01"))).rejects.toThrow(/LeafAlreadyBurned/);
    expect(await relay(deps, await sign("0x02"))).toMatchObject({ kind: "CLONE_FROZEN", leafIndex: 0 });
    expect(r.store.agent(a.agentId)?.status).toBe("CLONE_FROZEN");
    expect(r.hcs().filter((m) => m.type === "CLONE_FROZEN")).toHaveLength(1);
    expect(r.events).toContainEqual({ type: "CLONE_FROZEN", agentId: a.agentId, leafIndex: 0 });
    expect(await r.ens.readTexts(`${genome.label}.${r.deps.parent}`, [K.AGENT_STATUS])).toEqual({ [K.AGENT_STATUS]: "CLONE_FROZEN" });
  });

  it("refuses to sign a leaf with no policy", async () => {
    const { r } = await spawned();
    const { seed } = await masterSeed(r.store);
    await expect(signRelay(r.deps.quantum, seed, [], { agentId: 1, leafIndex: 0, target: hook, spendAmountUsdc: "1" }, "0x", 2_000)).rejects.toThrow(/no policy/);
  });
});
