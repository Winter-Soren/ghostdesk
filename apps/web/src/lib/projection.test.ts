import { X402_ROUTES } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { SANDBOX_ROUTES } from "./params";
import { paymentKind } from "./projection";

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
