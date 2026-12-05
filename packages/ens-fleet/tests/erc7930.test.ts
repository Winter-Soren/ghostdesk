import { describe, expect, it } from "vitest";
import { evmInteropAddress } from "../src/erc7930";

describe("ERC-7930 interoperable address", () => {
  it("matches the ENSIP-25 example (ERC-8004 registry on Ethereum mainnet)", () => {
    expect(evmInteropAddress(1, "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432")).toBe("0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432");
  });

  it("matches the ENSIP-31 example (USDC on Ethereum mainnet)", () => {
    expect(evmInteropAddress(1, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48")).toBe("0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
  });

  it("writes a multi-byte chain id big-endian with its length (Base Sepolia 84532 = 0x014a34)", () => {
    expect(evmInteropAddress(84_532, "0x036CbD53842c5426634e7929541eC2318f3dCF7e")).toBe(
      "0x0001000003014a3414036cbd53842c5426634e7929541ec2318f3dcf7e",
    );
  });

  it("rejects a non-positive chain id and a malformed address", () => {
    expect(() => evmInteropAddress(0, "0x036CbD53842c5426634e7929541eC2318f3dCF7e")).toThrow(/chain id/);
    expect(() => evmInteropAddress(1, "0x1234")).toThrow();
  });
});
