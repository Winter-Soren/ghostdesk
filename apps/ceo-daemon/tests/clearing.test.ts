import type { AgentGenome } from "@ghostdesk/shared";
import type { Hex } from "viem";
import { describe, expect, it } from "vitest";
import { clearRebate, MAX_LOG_RANGE, pollRebates } from "../src/clearing";
import type { MevRebate } from "../src/evm";
import { genesis, spawnAgent } from "../src/spawn";
import { rig } from "./fakes";

const genome: AgentGenome = {
  version: 1, role: "BACKRUN", label: "backrun-g1", generation: 1, parentAgentId: null,
  params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "500000", heartbeatMs: 5_000 },
};
const tx = (n: number): Hex => `0x${n.toString(16).padStart(64, "f")}`;

async function desk() {
  const r = rig();
  await genesis(r.deps, await r.deps.quantum.labCmosFrames());
  const a = await spawnAgent(r.deps, genome);
  const account = (await r.store.workerAccounts().get(a.agentId))?.accountId ?? "";
  const d = { evm: r.evm, store: r.store, ledger: r.deps.ledger };
  const rebate = (n: number, agentShareUsdc6: bigint): MevRebate => ({ tx: tx(n), logIndex: 3, agentId: a.agentId, agentShareUsdc6, profitUsdc6: agentShareUsdc6 * 10n });
  const payouts = () => r.hcs().filter((m) => m.type === "PERFORMANCE_PAYOUT");
  return { r, d, account, rebate, payouts };
}

describe("clearing desk", () => {
  it("pays the agent share on Hedera and logs evmTx + hederaTx, once per tx hash + log index", async () => {
    const { r, d, account, rebate, payouts } = await desk();
    const before = await r.hedera.usdcBalance(account);
    await clearRebate(d, rebate(1, 30_000n));
    await clearRebate(d, rebate(1, 30_000n));
    expect(await r.hedera.usdcBalance(account)).toBe(before + 30_000n);
    expect(payouts()).toHaveLength(1);
    expect(payouts()[0]).toMatchObject({ amountUsdc: "30000", evmTx: tx(1), hederaTx: expect.any(String) });
  });

  it("caps the payout at PERFORMANCE_PAYOUT_CAP_USD", async () => {
    const { d, rebate, payouts } = await desk();
    await clearRebate(d, rebate(2, 5_000_000n));
    expect(payouts()[0]).toMatchObject({ amountUsdc: "50000" });
  });

  it("refuses a rebate for an agent with no Hedera account, and does not mark it cleared", async () => {
    const { d, rebate } = await desk();
    await expect(clearRebate(d, { ...rebate(3, 1n), agentId: 99 })).rejects.toThrow(/no Hedera account/);
    expect(await d.store.get(`cleared:${tx(3)}:3`)).toBeNull();
  });

  it("skips archived-firm rebates so the fresh run can clear its own", async () => {
    const { r, d, rebate, payouts } = await desk();
    r.evm.head = 100n;
    r.evm.logs.push({ block: 100n, rebate: { ...rebate(7, 10_000n), agentId: 99 } });
    r.evm.logs.push({ block: 100n, rebate: rebate(8, 10_000n) });
    expect(await pollRebates({ ...d, isolatedRun: true })).toBe(1);
    expect(payouts()).toEqual([expect.objectContaining({ evmTx: tx(8) })]);
  });

  it("starts at head, catches later rebates, spans at most MAX_LOG_RANGE blocks, and keeps the cursor on failure", async () => {
    expect(MAX_LOG_RANGE).toBeLessThanOrEqual(200n); // the public Base Sepolia RPC's getLogs limit
    const { r, d, rebate, payouts } = await desk();
    r.evm.head = 100n;
    r.evm.logs.push({ block: 50n, rebate: rebate(4, 10_000n) });
    expect(await pollRebates(d)).toBe(0);
    r.evm.logs.push({ block: 101n, rebate: rebate(5, 10_000n) });
    r.evm.head = 101n + MAX_LOG_RANGE * 2n;
    expect(await pollRebates(d)).toBe(1);
    expect(r.evm.ranges.at(-1)).toEqual([101n, 100n + MAX_LOG_RANGE]);
    expect(payouts().map((m) => m.type === "PERFORMANCE_PAYOUT" && m.evmTx)).toEqual([tx(5)]);

    r.evm.logs.push({ block: 101n + MAX_LOG_RANGE, rebate: { ...rebate(6, 1n), agentId: 99 } });
    await expect(pollRebates(d)).rejects.toThrow();
    await expect(pollRebates(d)).rejects.toThrow();
    expect(r.evm.ranges.at(-1)?.[0]).toBe(101n + MAX_LOG_RANGE);
  });
});
