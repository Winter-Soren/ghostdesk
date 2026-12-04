import { describe, expect, it } from "vitest";
import { deployments, requireContract } from "./deployments";
import { DeploymentsConfig } from "./schemas";

describe("deployments", () => {
  it("loads the placeholder deployments and fails loud on undeployed contracts", () => {
    expect(DeploymentsConfig.parse(deployments)).toEqual(deployments);
    expect(() => requireContract("EntropyRebateHook")).toThrow(/not deployed/);
  });
});
