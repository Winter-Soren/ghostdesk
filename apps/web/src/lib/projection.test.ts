import { X402_ROUTES } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import type { HcsLedgerMessage } from "@ghostdesk/shared";
import { SANDBOX_ROUTES } from "./params";
import { applyEvent, emptyProjection, loanKey, paymentKind } from "./projection";

describe("paymentKind", () => {
  it("names each route", () => {
    expect(paymentKind(X402_ROUTES.ENTROPY_COLLAPSE)).toBe("X402_QUANTUM_HIRE");
    expect(paymentKind(X402_ROUTES.HEARTBEAT)).toBe("X402_HEARTBEAT");
    expect(paymentKind("/api/x402/broker-g2/signal")).toBe("X402_EXTERNAL_SALE");
    expect(paymentKind(SANDBOX_ROUTES.ROYALTY)).toBe("MITOSIS_ROYALTY");
  });

  it("does not take a malformed signal label for an external sale", () => {
    expect(paymentKind("/api/x402/Bad Label/signal")).toBe("X402_PAYMENT");
  });
});

describe("applyEvent: spec v2 live events", () => {
  const genome = {
    version: 1, role: "BACKRUN", label: "arb", generation: 0, parentAgentId: null,
    params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "50000", heartbeatMs: 60000 },
  } as const;
  const spawned = applyEvent(emptyProjection(), {
    type: "AGENT_SPAWNED", agentId: 3, ensName: "arb.ghostdesk.eth", genome, vaultRoot: `0x${"11".repeat(32)}`,
  });

  it("takes the daemon's balance as Hedera USDC plus the vault share", () => {
    const p = applyEvent(spawned, { type: "AGENT_BALANCE", agentId: 3, hederaUsdc: "1500000", vaultUsdc: "250000" });
    expect(p.agents[3]?.balance6).toBe(1_750_000n);
  });

  it("ignores a balance for an agent it has not seen", () => {
    const p = applyEvent(spawned, { type: "AGENT_BALANCE", agentId: 99, hederaUsdc: "1", vaultUsdc: "0" });
    expect(p.agents[99]).toBeUndefined();
  });

  it("shows the Lüders SLA as refunded only for a stale query, with its ΔS", () => {
    expect(applyEvent(spawned, { type: "LUDERS_QUERY", agentId: 3, deltaS: 0, isStaleSlaViolation: true }).sla).toBe("AUTO_REFUND");
    expect(applyEvent(spawned, { type: "LUDERS_QUERY", agentId: 3, deltaS: 0.4, isStaleSlaViolation: false })).toMatchObject({ sla: "FRESH", deltaS: 0.4 });
  });

  it("marks the daemon's tier-D guillotine as a default", () => {
    expect(applyEvent(spawned, { type: "GUILLOTINE", agentId: 3, reason: "CREDIT_D" }).agents[3]?.status).toBe("DEFAULTED");
    expect(applyEvent(spawned, { type: "GUILLOTINE", agentId: 3, reason: "DRAWDOWN" }).agents[3]?.status).toBe("TERMINATED");
  });

  it("tracks the IL insurance reserve", () => {
    expect(applyEvent(spawned, { type: "IL_RESERVE", ts: 1, reserveUsdc: "42000" }).ilReserve6).toBe(42_000n);
  });
});

describe("applyEvent: spec v2 ledger rows", () => {
  const hcs = (message: HcsLedgerMessage) => ({ type: "HCS_MESSAGE" as const, sequence: 0, message });
  const base = { v: 1 as const, ts: 100 };
  const genome = (label: string) => ({
    version: 1, role: "BACKRUN", label, generation: 0, parentAgentId: null,
    params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "50000", heartbeatMs: 60000 },
  } as const);
  const fleet = [
    { type: "AGENT_SPAWNED" as const, agentId: 3, ensName: "lender.ghostdesk.eth", genome: genome("lender"), vaultRoot: `0x${"11".repeat(32)}` as const },
    { type: "AGENT_SPAWNED" as const, agentId: 4, ensName: "degen.ghostdesk.eth", genome: genome("degen"), vaultRoot: `0x${"11".repeat(32)}` as const },
    hcs({ ...base, agentId: 4, type: "SPAWN", ensName: "degen.ghostdesk.eth", hederaAccount: "0.0.44", genome: genome("degen") }),
  ].reduce(applyEvent, emptyProjection());
  const opened = applyEvent(fleet, hcs({ ...base, agentId: 4, type: "LOAN_OPENED", lenderAgentId: 3, principalUsdc: "400000", aprBps: 150, maturity: 160, scheduleId: "0.0.900", hederaTx: "0.0.2@1.000000001" }));

  it("moves a loan's principal lender → borrower and opens the line", () => {
    expect(opened.loans[loanKey(3, 4)]).toBe(400_000n);
    expect([opened.agents[3]?.balance6, opened.agents[4]?.balance6]).toEqual([-400_000n, 400_000n]);
    expect(opened.tape[0]).toMatchObject({ kind: "MICRO_LOAN", agentId: 3, toAgentId: 4, pnl6: -400_000n });
  });

  it("closes the line on repayment", () => {
    const repaid = applyEvent(opened, hcs({ ...base, agentId: 4, type: "LOAN_REPAID", lenderAgentId: 3, scheduleId: "0.0.900", repaidUsdc: "406000", hederaTx: "0.0.2@1.000000002" }));
    expect(repaid.loans[loanKey(3, 4)]).toBe(0n);
    expect(repaid.tape[0]).toMatchObject({ kind: "LOAN_REPAY", agentId: 4, toAgentId: 3 });
  });

  it("logs a default, then writes the debt off at the lender as contagion", () => {
    const defaulted = [
      hcs({ ...base, agentId: 4, type: "LOAN_DEFAULTED", lenderAgentId: 3, scheduleId: "0.0.900", outstandingUsdc: "400000" }),
      hcs({ ...base, agentId: 4, type: "CONTAGION", lenderAgentId: 3, writtenOffUsdc: "400000", lenderScoreBefore: 800, lenderScoreAfter: 792, spreadTighteningBps: 67 }),
    ].reduce(applyEvent, opened);
    expect(defaulted.tape.slice(0, 2).map((r) => r.kind)).toEqual(["CONTAGION", "LOAN_DEFAULT"]);
    expect(defaulted.contagion).toEqual([{ lenderId: 3, borrowerId: 4, badDebt6: 400_000n, ts: 100 }]);
    expect(defaulted.loans[loanKey(3, 4)]).toBe(0n);
  });

  it("counts the firewall's blocked proposals for the HUD", () => {
    const blocked = hcs({ ...base, agentId: 4, type: "HALLUCINATION_BLOCKED", brain: "SYSTEM_TWO", failedChecks: ["ROI_GATE"] });
    expect([blocked, blocked].reduce(applyEvent, fleet).hallucinationsBlocked).toBe(2);
  });

  it("credits a Lüders refund back to the payer", () => {
    const refunded = applyEvent(fleet, hcs({ ...base, agentId: 1, type: "LUDERS_REFUND", route: X402_ROUTES.ENTROPY_COLLAPSE, payer: "0.0.44", refundedUsdc: "5000", deltaS: 0, hederaTx: null }));
    expect(refunded.agents[4]?.balance6).toBe(5_000n);
    expect(refunded).toMatchObject({ sla: "AUTO_REFUND" });
    expect(refunded.tape[0]).toMatchObject({ kind: "LUDERS_REFUND", agentId: 4, toAgentId: 1, pnl6: 5_000n });
  });
});
