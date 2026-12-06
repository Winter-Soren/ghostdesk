import { describe, expect, it } from "vitest";
import { splitLinks } from "./linkify";

describe("splitLinks", () => {
  it("turns a faucet URL inside an error into a link and keeps the text around it", () => {
    expect(splitLinks("Send USDC to 0xabc (faucet: https://faucet.circle.com)")).toEqual([
      { text: "Send USDC to 0xabc (faucet: " },
      { text: "https://faucet.circle.com", href: "https://faucet.circle.com" },
      { text: ")" },
    ]);
  });

  it("leaves text without a URL as one plain part", () => {
    expect(splitLinks("sandbox: fleet is full")).toEqual([{ text: "sandbox: fleet is full" }]);
  });
});
