import { deployments } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { ensAppUrl, ensAddressUrl, ensFleetResolverUrl, txRefUrl } from "./explorers";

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

describe("txRefUrl", () => {
  const ref = (chain: "EVM" | "ENS" | "HEDERA", kind: "tx" | "account", value: string) => ({ step: "s", chain, kind, ref: value });

  it("sends each chain's transactions to its own explorer", () => {
    expect(txRefUrl(ref("EVM", "tx", "0xaa"))).toBe("https://sepolia.basescan.org/tx/0xaa");
    expect(txRefUrl(ref("ENS", "tx", "0xbb"))).toBe("https://sepolia.etherscan.io/tx/0xbb");
    expect(txRefUrl(ref("HEDERA", "tx", "0.0.1@1.2"))).toMatch(/^https:\/\/hashscan\.io\/(mainnet|testnet)\/transaction\/0\.0\.1@1\.2$/);
  });

  it("links a Hedera account to its account page", () => {
    expect(txRefUrl(ref("HEDERA", "account", "0.0.7"))).toMatch(/\/account\/0\.0\.7$/);
  });
});
