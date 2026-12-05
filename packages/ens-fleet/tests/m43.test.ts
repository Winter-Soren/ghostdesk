import { ENS, ENS_RECORDS as K } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { FakeEns } from "../src/fake";
import { createEnsFirewall } from "../src/firewall";
import { provisionSubname } from "../src/fleet";
import { ensNameInRegistration, registrationUri, verifyAgentLink } from "../src/link";
import { agentRecords, type AgentRecordInput } from "../src/records";
import { revokeSubname } from "../src/revoke";

const CEO = "0x71Eec8130CCBd2666ee6a321c8D12d5f328Fa37f";
const PARENT = "ghostdesk.eth";
const REGISTRY = { chainId: 84_532, address: "0x7791320d73cAf569c440AAf39F3C60d00F5BB0F5" };
const agent: AgentRecordInput = {
  label: "lender-g1", role: "LENDER", agentId: 3, identityRegistry: REGISTRY,
  paymentToken: { chainId: 84_532, address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" },
  hederaAccountId: "0.0.77", wotsRoot: `0x${"cd".repeat(32)}`, creditScore: 720, status: "ACTIVE",
  publicUrl: "https://desk.example", hcsTopicId: null,
};

async function provisioned() {
  const ens = new FakeEns(CEO);
  await provisionSubname(ens, CEO, agent.label, PARENT, agentRecords(agent, PARENT));
  return ens;
}

describe("ENS peer firewall (5 s cache)", () => {
  it("admits an ACTIVE peer and reads ENS once per TTL window", async () => {
    const ens = await provisioned();
    let reads = 0;
    const readTexts = ens.readTexts.bind(ens);
    ens.readTexts = async (n, k) => (reads++, readTexts(n, k));
    let now = 0;
    const fw = createEnsFirewall(ens, PARENT, () => now);
    expect(await fw.admits(agent.label)).toBe(true);
    now = ENS.FIREWALL_TTL_MS - 1;
    expect(await fw.standing(agent.label)).toEqual({ status: "ACTIVE", creditScore: 720 });
    expect(reads).toBe(1);

    await ens.writeTexts(`${agent.label}.${PARENT}`, { [K.AGENT_STATUS]: "DEFAULTED" });
    expect(await fw.admits(agent.label)).toBe(true); // still cached
    now = ENS.FIREWALL_TTL_MS;
    expect(await fw.admits(agent.label)).toBe(false);
    expect(reads).toBe(2);
  });

  it("refuses an unknown name and throws (never admits) when ENS cannot be read", async () => {
    const ens = new FakeEns(CEO);
    const fw = createEnsFirewall(ens, PARENT, () => 0);
    expect(await fw.standing("ghost")).toBeNull();
    expect(await fw.admits("ghost")).toBe(false);
    ens.readTexts = async () => {
      throw new Error("rpc down");
    };
    await expect(createEnsFirewall(ens, PARENT, () => 0).admits(agent.label)).rejects.toThrow(/rpc down/);
  });
});

describe("ENS guillotine revoker", () => {
  it("stamps TERMINATED, clears the endpoint, burns the name; a re-run does nothing", async () => {
    const ens = await provisioned();
    const before = ens.txCount;
    expect(await revokeSubname(ens, agent.label, PARENT)).toHaveLength(2);
    expect(ens.owners.has(agent.label)).toBe(false);
    const t = await ens.readTexts(`${agent.label}.${PARENT}`, [K.AGENT_STATUS, K.AGENT_ENDPOINT_A2A]);
    expect(t).toEqual({ [K.AGENT_STATUS]: "TERMINATED", [K.AGENT_ENDPOINT_A2A]: "" });
    expect(await revokeSubname(ens, agent.label, PARENT)).toEqual([]);
    expect(ens.txCount).toBe(before + 2);
  });

  it("finishes a revocation that crashed after stamping, without stamping again", async () => {
    const ens = await provisioned();
    await ens.writeTexts(`${agent.label}.${PARENT}`, { [K.AGENT_STATUS]: "TERMINATED", [K.AGENT_ENDPOINT_A2A]: "" });
    expect(await revokeSubname(ens, agent.label, PARENT)).toHaveLength(1);
    expect(ens.owners.has(agent.label)).toBe(false);
  });
});

describe("ENSIP-25 ↔ ERC-8004 link", () => {
  const name = `${agent.label}.${PARENT}`;

  it("round-trips the ENS service through the registration data URI", () => {
    expect(ensNameInRegistration(registrationUri(name, "https://desk.example/.well-known/agent.json"))).toBe(name);
    expect(ensNameInRegistration("ipfs://bafy")).toBeNull();
    expect(ensNameInRegistration("data:application/json;base64,not-json")).toBeNull();
  });

  it("holds both ways for a provisioned agent and breaks on either side", async () => {
    const ens = await provisioned();
    const uri = registrationUri(name, "https://desk.example/.well-known/agent.json");
    expect(await verifyAgentLink(ens, PARENT, agent.label, 3, REGISTRY, async () => uri)).toEqual({ ensToRegistry: true, registryToEns: true });
    expect(await verifyAgentLink(ens, PARENT, agent.label, 4, REGISTRY, async () => uri)).toEqual({ ensToRegistry: false, registryToEns: true });
    expect(await verifyAgentLink(ens, PARENT, agent.label, 3, REGISTRY, async () => registrationUri("other.ghostdesk.eth", "x")))
      .toEqual({ ensToRegistry: true, registryToEns: false });
    expect((await verifyAgentLink(ens, PARENT, agent.label, 3, REGISTRY, async () => null)).registryToEns).toBe(false);
  });
});
