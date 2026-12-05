import { X402_ROUTES } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { SANDBOX_ROUTES } from "./params";
import { applyEvent, emptyProjection, paymentKind } from "./projection";

describe("paymentKind", () => {
  it("names each route, and a zero-charge entropy query as a Lüders SLA refund", () => {
    expect(paymentKind(X402_ROUTES.ENTROPY_COLLAPSE, 5000n)).toBe("X402_QUANTUM_HIRE");
    expect(paymentKind(X402_ROUTES.ENTROPY_COLLAPSE, 0n)).toBe("LUDERS_REFUND");
    expect(paymentKind(X402_ROUTES.HEARTBEAT, 1000n)).toBe("X402_HEARTBEAT");
    expect(paymentKind("/api/x402/broker-g2/signal", 2000n)).toBe("X402_EXTERNAL_SALE");
    expect(paymentKind(SANDBOX_ROUTES.CREDIT_DRAW, 1n)).toBe("MICRO_LOAN");
    expect(paymentKind(SANDBOX_ROUTES.CREDIT_REPAY, 1n)).toBe("LOAN_REPAY");
  });

  it("does not take a malformed signal label for an external sale", () => {
    expect(paymentKind("/api/x402/Bad Label/signal", 1n)).toBe("X402_PAYMENT");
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

  it("shows the Lüders SLA as refunded only for a stale query", () => {
    expect(applyEvent(spawned, { type: "LUDERS_QUERY", agentId: 3, deltaS: 0, isStaleSlaViolation: true }).sla).toBe("AUTO_REFUND");
    expect(applyEvent(spawned, { type: "LUDERS_QUERY", agentId: 3, deltaS: 0.4, isStaleSlaViolation: false }).sla).toBe("FRESH");
  });

  it("tracks the IL insurance reserve", () => {
    expect(applyEvent(spawned, { type: "IL_RESERVE", ts: 1, reserveUsdc: "42000" }).ilReserve6).toBe(42_000n);
  });
});
