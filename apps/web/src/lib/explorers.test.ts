import { deployments } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { ensAppUrl, ensAddressUrl, ensFleetResolverUrl } from "./explorers";

describe("ENS links", () => {
  it("opens a name in the Sepolia ENS app", () => {
    expect(ensAppUrl("arb.ghostdesk.eth")).toBe("https://sepolia.app.ens.domains/arb.ghostdesk.eth");
  });

  it("opens an address on Sepolia Etherscan, not on the Base explorer", () => {
    expect(ensAddressUrl("0xabc")).toBe("https://sepolia.etherscan.io/address/0xabc");
  });

  it("links the fleet resolver that holds the agents' text records, from deployments.json", () => {
    expect(ensFleetResolverUrl).toBe(`https://sepolia.etherscan.io/address/${deployments.ens.sepolia.fleet?.Resolver}`);
  });
});
