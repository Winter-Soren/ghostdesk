import { CREDIT, type WsEvent } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { WsBus } from "../src/bus";
import { runRfq, type RfqBidder } from "../src/rfq";

const score = (tier: string) => CREDIT.TIERS.find((t) => t.tier === tier)?.min ?? 0;
const opp = { rfqId: "whale-1", sizeUsdc6: 100_000n, toxicityScore: 80 };
const bidder = (agentId: number, tier: string, quote: RfqBidder["quote"]): RfqBidder => ({ agentId, creditScore: score(tier), quote });
const quoting = (edge: number | null) => async () => edge;

function auction(bidders: RfqBidder[]) {
  const bus = new WsBus();
  const events: WsEvent[] = [];
  bus.subscribe((e) => events.push(e));
  return { award: runRfq(bus, opp, bidders, 20), events };
}

describe("A-AMM RFQ bus", () => {
  it("awards the best Prime edge, ties to the lower agentId, and ignores non-Prime workers", async () => {
    const { award, events } = auction([
      bidder(5, "AA", quoting(40)), bidder(2, "AAA", quoting(40)), bidder(3, "AA", quoting(25)), bidder(4, "B", quoting(900)),
    ]);
    expect(await award).toEqual({ agentId: 2, edgeBps: 40 });
    expect(events).toEqual([{ type: "RFQ", rfqId: "whale-1", outcome: "AWARDED", quotes: 3, agentId: 2, edgeBps: 40 }]);
  });

  it("drops late, failing, passing and out-of-range quotes", async () => {
    const { award } = auction([
      bidder(1, "AAA", () => new Promise(() => {})),
      bidder(2, "AAA", async () => { throw new Error("brain down"); }),
      bidder(3, "AAA", quoting(null)),
      bidder(4, "AAA", quoting(20_000)),
      bidder(5, "AA", quoting(10)),
    ]);
    expect(await award).toEqual({ agentId: 5, edgeBps: 10 });
  });

  it("falls back to the plain v4 path when no Prime worker quotes in time", async () => {
    const { award, events } = auction([bidder(1, "AAA", () => new Promise(() => {})), bidder(2, "C", quoting(50))]);
    expect(await award).toBeNull();
    expect(events).toEqual([{ type: "RFQ", rfqId: "whale-1", outcome: "FALLBACK", quotes: 0, agentId: null, edgeBps: null }]);
  });
});
