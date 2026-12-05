import type { HcsLedgerMessage } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { FakeHedera } from "./fake";
import { MemoryJournal } from "./journal";
import { encodeLedgerMessage, ensureLedgerTopic, publishLedgerMessage, readLedger } from "./ledger";
import type { MirrorClient } from "./mirror";

const budget: HcsLedgerMessage = { v: 1, ts: 1_900_000_000, agentId: 0, type: "BUDGET_MODE", mode: "ECO_DEMO", spentUsd: 6.5 };
const guillotine = (reason: string): HcsLedgerMessage => ({ v: 1, ts: 1_900_000_000, agentId: 3, type: "GUILLOTINE", reason, sweptUsdc: "1", hederaTx: "0.0.2@1.0" });

/**
 * A mirror node that serves `messages` as the REST API does (base64, ascending, paged by sequence number). Like the
 * real one (checked live on testnet, 2026-12-05) it answers 400 to a sequence bound below 1, such as `gt:0`.
 */
const mirrorOf = (messages: string[]): MirrorClient => ({
  async getJson(path) {
    const from = Number(/sequencenumber=gte:(\d+)/.exec(path)?.[1] ?? 0);
    if (from < 1) throw new Error(`mirror: GET ${path} answered 400`);
    const after = from - 1;
    return {
      messages: messages
        .map((m, i) => ({ sequence_number: i + 1, consensus_timestamp: `1900000000.${i}`, message: Buffer.from(m).toString("base64") }))
        .filter((m) => m.sequence_number > after),
    };
  },
});

describe("ledger", () => {
  it("encodes a valid message and refuses invalid or oversized ones", () => {
    expect(JSON.parse(new TextDecoder().decode(encodeLedgerMessage(budget)))).toEqual(budget);
    expect(() => encodeLedgerMessage({ ...budget, spentUsd: -1 } as HcsLedgerMessage)).toThrow();
    expect(encodeLedgerMessage(guillotine("x".repeat(800))).length).toBeLessThanOrEqual(1024);
    expect(() => encodeLedgerMessage(guillotine("x".repeat(1024)))).toThrow(/over the 1024-byte HCS limit/);
  });

  it("uses the configured topic, else creates one once and remembers it", async () => {
    const h = new FakeHedera();
    const journal = new MemoryJournal();
    expect(await ensureLedgerTopic(h, journal, "0.0.77")).toBe("0.0.77");
    const created = await ensureLedgerTopic(h, journal, null);
    expect(await ensureLedgerTopic(h, journal, null)).toBe(created);
    expect(h.topics.size).toBe(1);
    const { sequenceNumber } = await publishLedgerMessage(h, created, budget);
    expect(sequenceNumber).toBe(1);
  });

  it("reads typed entries after a cursor and reports what is not a ledger message", async () => {
    const log = [JSON.stringify(budget), "not json", JSON.stringify({ ...budget, type: "NOPE" }), JSON.stringify(guillotine("drawdown"))];
    const page = await readLedger(mirrorOf(log), "0.0.77", 0);
    expect(page.entries.map((e) => [e.sequenceNumber, e.message.type])).toEqual([[1, "BUDGET_MODE"], [4, "GUILLOTINE"]]);
    expect(page.rejected).toEqual([2, 3]);
    expect(page.lastSequence).toBe(4);
    expect(await readLedger(mirrorOf(log), "0.0.77", page.lastSequence)).toEqual({ entries: [], rejected: [], lastSequence: 4 });
  });
});
