import { CREDIT, ContagionEvent } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { amountDueUsdc6, contagion, creditLine, draw, interestUsdc6, openLoan, repay, utilizationFactor } from "./lending";

const YEAR = CREDIT.APR_YEAR_SEC;

describe("revolving credit line", () => {
  it("draws up to the tier line and refuses past it", () => {
    const line = creditLine(620); // B: $0.50
    expect(line.limitUsdc6).toBe(500_000n);
    const drawn = draw(line, 400_000n);
    expect(utilizationFactor(drawn)).toBeCloseTo(0.2, 12);
    expect(() => draw(drawn, 100_001n)).toThrow(/exceeds available 100000/);
    expect(draw(drawn, 100_000n).outstandingUsdc6).toBe(500_000n);
    expect(() => draw(line, 0n)).toThrow(/positive/);
  });

  it("repays at most what is owed and hands back the change", () => {
    const { line, changeUsdc6 } = repay({ limitUsdc6: 500_000n, outstandingUsdc6: 300_000n }, 350_000n);
    expect([line.outstandingUsdc6, changeUsdc6]).toEqual([0n, 50_000n]);
  });

  it("treats a revoked (tier D) line as fully used", () => {
    expect(utilizationFactor(creditLine(400))).toBe(0);
  });

  it("charges simple interest, floored", () => {
    expect(interestUsdc6(1_000_000n, 800, YEAR)).toBe(80_000n); // 8% of $1 over a year
    expect(interestUsdc6(1_000_000n, 800, 3_600)).toBe(9n); // 9.13… → 9
    expect(() => interestUsdc6(1n, 1, -1)).toThrow();
  });
});

describe("sibling micro-loans", () => {
  const base = { lenderAgentId: 1, lenderScore: 760, borrowerAgentId: 2, borrowerScore: 620, principalUsdc6: 400_000n, openedAt: 1_000, termSec: YEAR };

  it("prices at the borrower's tier APR plus the lender's spread", () => {
    const loan = openLoan(base);
    expect([loan.aprBps, loan.maturity]).toEqual([800, 1_000 + YEAR]);
    expect(amountDueUsdc6(loan)).toBe(432_000n);
    expect(openLoan({ ...base, lenderSpreadBps: 250 }).aprBps).toBe(1_050);
  });

  it("refuses a non-Prime lender, a self-loan, and a principal past the borrower's line", () => {
    expect(() => openLoan({ ...base, lenderScore: 719 })).toThrow(/not Prime/);
    expect(() => openLoan({ ...base, borrowerAgentId: 1 })).toThrow(/itself/);
    expect(() => openLoan({ ...base, principalUsdc6: 500_001n })).toThrow(/line/);
    expect(() => openLoan({ ...base, borrowerScore: 499 })).toThrow(/D line 0/);
  });
});

describe("contagion", () => {
  const loan = openLoan({ lenderAgentId: 1, lenderScore: 740, borrowerAgentId: 2, borrowerScore: 620, principalUsdc6: 500_000n, openedAt: 0, termSec: 60 });

  it("dips the lender and tightens its spread in proportion to the write-off", () => {
    // AA line $1.50; writing off $0.50 is a third of it: −20 points, +167 bps.
    const e = ContagionEvent.parse(contagion(loan, 500_000n, 740));
    expect(e).toEqual({ borrowerAgentId: 2, lenderAgentId: 1, writtenOffUsdc: "500000", lenderScoreBefore: 740, lenderScoreAfter: 720, spreadTighteningBps: 167 });
  });

  it("caps at half a default when the write-off reaches the lender's whole line", () => {
    const e = contagion(loan, 9_000_000n, 740);
    expect([e.lenderScoreAfter, e.spreadTighteningBps]).toEqual([740 - CREDIT.DEFAULT_PENALTY / 2, 500]);
    expect(contagion(loan, 0n, 740).lenderScoreAfter).toBe(740);
  });
});
