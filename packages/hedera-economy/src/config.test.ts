import { deployments } from "@ghostdesk/shared";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { loadHederaConfig } from "./config";
import { Secret } from "./secret";

const KEY = "11".repeat(32);
const env = {
  CEO_HEDERA_ACCOUNT_ID: "0.0.1234",
  CEO_HEDERA_PRIVATE_KEY: KEY,
  HEDERA_NETWORK: deployments.hedera.network,
  HEDERA_MIRROR_NODE_URL: "https://mirror.example/",
  X402_FACILITATOR_URL: "https://facilitator.example",
};

describe("hedera config", () => {
  it("parses env and takes the USDC token from deployments.json", () => {
    const c = loadHederaConfig(env);
    expect(c).toMatchObject({ ceoAccountId: "0.0.1234", mirrorNodeUrl: "https://mirror.example", usdcTokenId: deployments.hedera.usdcTokenId });
    expect(c.ceoPrivateKey.reveal()).toBe(KEY);
  });

  it("names every missing or malformed variable and never prints the key", () => {
    const run = () => loadHederaConfig({ ...env, CEO_HEDERA_ACCOUNT_ID: "1234", X402_FACILITATOR_URL: undefined, CEO_HEDERA_PRIVATE_KEY: "" });
    expect(run).toThrow(/CEO_HEDERA_ACCOUNT_ID, .*X402_FACILITATOR_URL|X402_FACILITATOR_URL, .*CEO_HEDERA_ACCOUNT_ID/);
    expect(() => loadHederaConfig({ ...env, HEDERA_NETWORK: "devnet" })).toThrow(/HEDERA_NETWORK/);
    try {
      loadHederaConfig({ ...env, HEDERA_MIRROR_NODE_URL: "nope" });
    } catch (e) {
      expect(String(e)).not.toContain(KEY);
    }
  });

  it("refuses a network that does not match deployments.json", () => {
    const other = deployments.hedera.network === "mainnet" ? "testnet" : "mainnet";
    expect(() => loadHederaConfig({ ...env, HEDERA_NETWORK: other })).toThrow(/deployments.json is for/);
  });
});

describe("secret", () => {
  it("prints as [redacted] through every path a log could take", () => {
    const s = new Secret(KEY);
    for (const out of [String(s), `${s}`, JSON.stringify({ s }), inspect(s), inspect({ nested: { s } })]) expect(out).not.toContain(KEY);
    expect(() => new Secret("")).toThrow(/empty/);
  });
});
