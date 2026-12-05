import { describe, expect, it } from "vitest";
import { agentCard } from "./agent-card";
import { X402_ROUTES } from "./constants";

describe("A2A agent card", () => {
  it("points every skill under the given URL and carries the fleet as given", () => {
    const fleet = [{ agentId: 3, ensName: "backrun-g1.ghostdesk.eth", role: "BACKRUN", status: "ACTIVE", creditScore: 671 }];
    const card = agentCard({ url: "https://desk.example", hederaNetwork: "testnet", hcsTopicId: "0.0.9", fleet });
    expect(card.skills.map((s) => s.endpoint)).toContain(`https://desk.example${X402_ROUTES.HEARTBEAT}`);
    expect(card.skills.every((s) => s.endpoint.startsWith("https://desk.example/"))).toBe(true);
    expect(card.payments).toMatchObject({ network: "hedera-testnet", hcsTopicId: "0.0.9" });
    expect(card.fleet).toEqual(fleet);
  });
});
