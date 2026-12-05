import { describe, expect, it } from "vitest";
import { decodeMirrorPage, mirrorMessagesUrl } from "./mirrorTape";

const b64 = (v: unknown) => btoa(typeof v === "string" ? v : JSON.stringify(v));
const clone = { v: 1, ts: 100, agentId: 3, type: "CLONE_FROZEN", leafIndex: 0, evmTx: `0x${"ab".repeat(32)}` };

describe("mirror tape", () => {
  it("asks the mirror for the topic's messages after a sequence, oldest first (never gt:0, which it refuses)", () => {
    expect(mirrorMessagesUrl("https://testnet.mirrornode.hedera.com", "0.0.9", 41, 100)).toBe(
      "https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.9/messages?sequencenumber=gte:42&order=asc&limit=100",
    );
    expect(mirrorMessagesUrl("https://m", "0.0.9", 0, 1)).toContain("sequencenumber=gte:1&");
  });

  it("decodes ledger messages, drops what is not one, and advances past both", () => {
    const page = { messages: [
      { sequence_number: 5, message: b64(clone) },
      { sequence_number: 6, message: b64("not json") },
      { sequence_number: 7, message: b64({ ...clone, type: "NOPE" }) },
    ] };
    expect(decodeMirrorPage(page, 4)).toEqual({ events: [{ type: "HCS_MESSAGE", sequence: 5, message: clone }], rejected: 2, last: 7 });
  });

  it("refuses a page that is not a mirror response", () => {
    expect(() => decodeMirrorPage({ links: {} }, 0)).toThrow();
  });
});
