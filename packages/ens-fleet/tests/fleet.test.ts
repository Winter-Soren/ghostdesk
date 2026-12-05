import { ENS_RECORDS } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { FakeEns } from "../src/fake";
import { provisionSubname } from "../src/fleet";
import { agentRecords, type AgentRecordInput } from "../src/records";

const CEO = "0x71Eec8130CCBd2666ee6a321c8D12d5f328Fa37f";
const PARENT = "ghostdesk.eth";
const agent: AgentRecordInput = {
  label: "backrun-g1",
  role: "BACKRUN",
  agentId: 7,
  identityRegistry: { chainId: 84_532, address: "0x7791320d73cAf569c440AAf39F3C60d00F5BB0F5" },
  paymentToken: { chainId: 84_532, address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" },
  hederaAccountId: "0.0.4242",
  wotsRoot: `0x${"ab".repeat(32)}`,
  creditScore: 620,
  status: "ACTIVE",
  publicUrl: "https://desk.example/",
  hcsTopicId: "0.0.11748657",
};

describe("agent records (decision 014 §3)", () => {
  it("publishes ENSIP-25/26/31 keys plus the ghost-desk keys, nothing else", () => {
    const r = agentRecords(agent, PARENT);
    expect(r).toEqual({
      "agent-registration[0x0001000003014a34147791320d73caf569c440aaf39f3c60d00f5bb0f5][7]": "1",
      "agent-context": JSON.stringify({ name: "backrun-g1.ghostdesk.eth", role: "BACKRUN", agentId: 7, hcsTopicId: "0.0.11748657" }),
      "agent-endpoint[a2a]": "https://desk.example/.well-known/agent.json",
      "payment-preference": "0x0001000003014a3414036cbd53842c5426634e7929541ec2318f3dcf7e",
      "hedera-account": "0.0.4242",
      "pq-wots-root": `0x${"ab".repeat(32)}`,
      "credit-score": "620",
      "agent-status": "ACTIVE",
    });
  });

  it("leaves the ledger topic out of agent-context until one exists", () => {
    expect(JSON.parse(agentRecords({ ...agent, hcsTopicId: null }, PARENT)[ENS_RECORDS.AGENT_CONTEXT] ?? "")).not.toHaveProperty("hcsTopicId");
  });

  it("refuses a score outside 300–850, an unknown status and a bad WOTS root", () => {
    expect(() => agentRecords({ ...agent, creditScore: 851 }, PARENT)).toThrow();
    expect(() => agentRecords({ ...agent, status: "FIRED" as never }, PARENT)).toThrow();
    expect(() => agentRecords({ ...agent, wotsRoot: "0x12" }, PARENT)).toThrow();
  });
});

describe("fleet provisioning", () => {
  it("is idempotent: a re-run registers nothing and writes nothing", async () => {
    const ens = new FakeEns(CEO);
    const records = agentRecords(agent, PARENT);
    const first = await provisionSubname(ens, CEO, agent.label, PARENT, records);
    expect(first).toMatchObject({ name: "backrun-g1.ghostdesk.eth", registered: true, written: Object.keys(records) });
    expect(ens.txCount).toBe(2);

    const again = await provisionSubname(ens, CEO, agent.label, PARENT, records);
    expect(again).toMatchObject({ registered: false, written: [], txHashes: [] });
    expect(ens.txCount).toBe(2);
  });

  it("writes only the records that changed", async () => {
    const ens = new FakeEns(CEO);
    await provisionSubname(ens, CEO, agent.label, PARENT, agentRecords(agent, PARENT));
    const update = await provisionSubname(ens, CEO, agent.label, PARENT, agentRecords({ ...agent, creditScore: 700 }, PARENT));
    expect(update.written).toEqual([ENS_RECORDS.CREDIT_SCORE]);
    expect((await ens.readTexts(update.name, [ENS_RECORDS.CREDIT_SCORE]))[ENS_RECORDS.CREDIT_SCORE]).toBe("700");
  });

  it("refuses a name someone other than the CEO holds", async () => {
    const ens = new FakeEns(CEO);
    ens.owners.set(agent.label, "0x000000000000000000000000000000000000dEaD");
    await expect(provisionSubname(ens, CEO, agent.label, PARENT, agentRecords(agent, PARENT))).rejects.toThrow(/held by/);
    expect(ens.txCount).toBe(0);
  });
});
