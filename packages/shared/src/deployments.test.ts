import { describe, expect, it } from "vitest";
import { deployments, requireContract } from "./deployments";
import { DeploymentsConfig } from "./schemas";

describe("deployments", () => {
  it("loads deployments.json and fails loud on an undeployed contract", () => {
    expect(DeploymentsConfig.parse(deployments)).toEqual(deployments);
    const hook = deployments.evm.contracts.EntropyRebateHook;
    if (hook) expect(requireContract("EntropyRebateHook")).toBe(hook);
    else expect(() => requireContract("EntropyRebateHook")).toThrow(/not deployed/);
  });

  it("rejects a deployments file without the Hedera USDC token id", () => {
    const { usdcTokenId: _, ...testnet } = deployments.hedera.testnet;
    expect(DeploymentsConfig.safeParse({ ...deployments, hedera: { ...deployments.hedera, testnet } }).success).toBe(false);
  });

  it("keeps both Hedera networks, each with its own Circle USDC", () => {
    expect(deployments.hedera.mainnet.usdcTokenId).toBe("0.0.456858");
    expect(deployments.hedera.testnet.usdcTokenId).toBe("0.0.429274");
    const { mainnet: _, ...onlyTestnet } = deployments.hedera;
    expect(DeploymentsConfig.safeParse({ ...deployments, hedera: onlyTestnet }).success).toBe(false);
  });

  it("keeps the Sepolia ENSv2 profile and allows mainnet to be absent", () => {
    expect(deployments.ens.sepolia.chainId).toBe(11_155_111);
    expect(DeploymentsConfig.safeParse({ ...deployments, ens: { ...deployments.ens, mainnet: null } }).success).toBe(true);
    const { sepolia: _, ...noSepolia } = deployments.ens;
    expect(DeploymentsConfig.safeParse({ ...deployments, ens: noSepolia }).success).toBe(false);
  });

  it("rejects a deployments file without the external v4 and USDC addresses", () => {
    const { external: _, ...evm } = deployments.evm;
    expect(DeploymentsConfig.safeParse({ ...deployments, evm }).success).toBe(false);
  });
});
