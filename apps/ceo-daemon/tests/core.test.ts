import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Secret } from "@ghostdesk/hedera-economy";
import { deployments, type WsEvent } from "@ghostdesk/shared";
import { Router } from "express";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { WsBus } from "../src/bus";
import { loadDaemonConfig } from "../src/config";
import { seal, stateDbKey, unseal } from "../src/sealed";
import { createDaemonServer, WS_PATH } from "../src/server";
import { Store } from "../src/store";
import { TEST_ENV, TEST_EVM_KEY } from "./fixtures";

describe("daemon config", () => {
  it("loads every subsystem from one env", () => {
    const c = loadDaemonConfig(TEST_ENV);
    expect([c.port, c.publicUrl, c.hedera.network, c.ens.profile, c.evm.chainId, c.llm]).toEqual([4000, "https://desk.example", "testnet", "sepolia", 84_532, null]);
  });

  it("pins the deployments.json HCS topic, unless GHOSTDESK_SCRATCH asks for a fresh ledger", () => {
    expect(loadDaemonConfig(TEST_ENV).hedera.hcsTopicId).toBe(deployments.hedera.testnet.hcsTopicId);
    expect(loadDaemonConfig({ ...TEST_ENV, GHOSTDESK_SCRATCH: "1" }).hedera.hcsTopicId).toBeNull();
    expect(loadDaemonConfig({ ...TEST_ENV, GHOSTDESK_SCRATCH: "0" }).hedera.hcsTopicId).toBe(deployments.hedera.testnet.hcsTopicId);
  });

  it("fails at boot naming every bad variable across subsystems, never a value", () => {
    const { CEO_HEDERA_ACCOUNT_ID: _, ENS_RPC_URL: __, ...env } = TEST_ENV;
    const run = () => loadDaemonConfig({ ...env, CEO_EVM_PRIVATE_KEY: "zz" });
    expect(run).toThrow(/CEO_EVM_PRIVATE_KEY/);
    expect(run).toThrow(/CEO_HEDERA_ACCOUNT_ID/);
    expect(run).toThrow(/ENS_RPC_URL/);
    expect(() => loadDaemonConfig({ ...TEST_ENV, EVM_CHAIN_ID: "1" })).toThrow(/EVM_CHAIN_ID 1/);
    try {
      loadDaemonConfig({ ...TEST_ENV, ENS_CHAIN_ID: "x" });
    } catch (e) {
      expect((e as Error).message).not.toContain(TEST_EVM_KEY.slice(2));
      expect((e as Error).message).not.toContain("test-hedera-key");
    }
  });
});

describe("sealed worker keys (AES-256-GCM)", () => {
  const key = stateDbKey(TEST_EVM_KEY);

  it("round-trips, and refuses a wrong key, a wrong row or a flipped bit", () => {
    const sealed = seal(key, "worker-secret", "worker_accounts/1");
    expect(unseal(key, sealed, "worker_accounts/1")).toBe("worker-secret");
    expect(() => unseal(stateDbKey(`0x${"11".repeat(32)}`), sealed, "worker_accounts/1")).toThrow();
    expect(() => unseal(key, sealed, "worker_accounts/2")).toThrow();
    const raw = Buffer.from(sealed, "base64");
    raw[raw.length - 1] = (raw[raw.length - 1] ?? 0) ^ 1;
    expect(() => unseal(key, raw.toString("base64"), "worker_accounts/1")).toThrow();
  });

  it("stores a worker key only sealed, and gives it back as a Secret", async () => {
    const store = new Store(":memory:", key);
    const accounts = store.workerAccounts();
    await accounts.put({ agentId: 7, privateKey: new Secret("worker-secret"), publicKeyDer: "der", evmAddress: "0xabc", accountId: null, seedTxId: null });
    await accounts.put({ agentId: 7, privateKey: new Secret("worker-secret"), publicKeyDer: "der", evmAddress: "0xabc", accountId: "0.0.9", seedTxId: "tx" });
    const dump = JSON.stringify(store.db.prepare("SELECT * FROM worker_accounts").all());
    expect(dump).not.toContain("worker-secret");
    const back = await accounts.get(7);
    expect(back?.privateKey.reveal()).toBe("worker-secret");
    expect([back?.accountId, String(back?.privateKey)]).toEqual(["0.0.9", "[redacted]"]);
    expect(await accounts.get(8)).toBeNull();
  });

  it("journals by key, last write wins", async () => {
    const store = new Store(":memory:", key);
    expect(await store.get("k")).toBeNull();
    await store.put("k", "a");
    await store.put("k", "b");
    expect(await store.get("k")).toBe("b");
  });

  it("opens a fresh firm, preserves the previous database, and remembers the new firm across startup", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ghostdesk-test-"));
    const path = join(dir, "state.db");
    const original = new Store(path, key);
    try {
      await original.put("hcs:topic", "0.0.500");
      await original.put("genesis/leafExpiry", "1000");
      expect(await original.activeFirm()).toBe(original);
      const next = original.newFirm();
      try {
        expect(await next.store.get("genesis/leafExpiry")).toBeNull();
        expect(await next.store.get("hcs:topic")).toBeNull();
        await next.store.put("hcs:topic", "0.0.501");
        await original.activateFirm(next.id);
      } finally {
        next.store.close();
      }
      const restored = new Store(path, key);
      const active = await restored.activeFirm();
      try {
        expect(await restored.get("hcs:topic")).toBe("0.0.500");
        expect(await restored.get("genesis/leafExpiry")).toBe("1000");
        expect(await active.get("hcs:topic")).toBe("0.0.501");
        expect(await active.get("genesis/leafExpiry")).toBeNull();
      } finally {
        active.close();
        restored.close();
      }
    } finally {
      original.close();
      rmSync(dir, { recursive: true });
    }
  });
});

describe("server: gateway mount, /health and the WsEvent stream", () => {
  const budget: WsEvent = { type: "BUDGET_MODE", mode: "NORMAL", spentUsd: 0.25 };

  it("replays past events to a late browser, streams new ones, and refuses invalid events", async () => {
    const bus = new WsBus();
    bus.publish(budget);
    expect(() => bus.publish({ type: "BUDGET_MODE", mode: "PANIC" } as never)).toThrow();
    const gateway = Router().get("/api/x402/ping", (_req, res) => void res.json({ mounted: true }));
    const server = createDaemonServer({ bus, routers: [gateway], health: () => ({ mode: "NORMAL" }), corsOrigin: "*" });
    await new Promise<void>((r) => server.listen(0, r));
    const base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect(await (await fetch(`http://${base}/health`)).json()).toEqual({ ok: true, mode: "NORMAL" });
      expect(await (await fetch(`http://${base}/api/x402/ping`)).json()).toEqual({ mounted: true });
      const ws = new WebSocket(`ws://${base}${WS_PATH}`);
      const got: WsEvent[] = [];
      await new Promise<void>((resolve) => {
        ws.on("message", (m) => {
          got.push(JSON.parse(String(m)));
          if (got.length === 1) bus.publish({ ...budget, spentUsd: 1 });
          if (got.length === 2) resolve();
        });
      });
      ws.close();
      expect(got.map((e) => e.type === "BUDGET_MODE" && e.spentUsd)).toEqual([0.25, 1]);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("closes connected watches with a service-restart code before stopping HTTP", async () => {
    const server = createDaemonServer({ bus: new WsBus(), routers: [], health: () => ({}), corsOrigin: "*" });
    await new Promise<void>((r) => server.listen(0, r));
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}${WS_PATH}`);
    try {
      await new Promise<void>((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
      const closed = new Promise<number>((resolve) => ws.once("close", resolve));
      server.closeEventStream();
      expect(await closed).toBe(1012);
    } finally {
      ws.terminate();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
