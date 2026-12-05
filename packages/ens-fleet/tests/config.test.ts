import { deployments } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { loadEnsConfig, requireFleet } from "../src/config";

// A fixed public test key (Foundry/Anvil account 0), never a real one.
const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const env = { CEO_EVM_PRIVATE_KEY: TEST_KEY, ENS_RPC_URL: "https://rpc.example", ENS_CHAIN_ID: "11155111", ENS_PARENT_DOMAIN: "ghostdesk.eth" };

describe("ens config", () => {
  it("picks the deployments profile ENS_CHAIN_ID names", () => {
    const c = loadEnsConfig(env);
    expect([c.profile, c.parentLabel, c.ceo.address]).toEqual(["sepolia", "ghostdesk", "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"]);
  });

  it("names the missing variable, never a value", () => {
    const { ENS_RPC_URL: _, ...rest } = env;
    expect(() => loadEnsConfig({ ...rest, CEO_EVM_PRIVATE_KEY: "nope" })).toThrow(/CEO_EVM_PRIVATE_KEY, ENS_RPC_URL/);
    expect(() => loadEnsConfig({ ...env, CEO_EVM_PRIVATE_KEY: TEST_KEY.slice(0, -1) })).toThrow(
      /^ens config: missing or malformed CEO_EVM_PRIVATE_KEY \(see \.env\.example\)$/,
    );
  });

  it("fails loud on a chain with no profile, and before ens:setup has run", () => {
    expect(() => loadEnsConfig({ ...env, ENS_CHAIN_ID: "1" })).toThrow(/no ENS profile/);
    const empty = { ...deployments, ens: { ...deployments.ens, sepolia: { ...deployments.ens.sepolia, fleet: { UserRegistry: null, Resolver: null } } } };
    expect(() => requireFleet(loadEnsConfig(env, empty))).toThrow(/ens:setup/);
  });
});
