// The live workers, capped at BUDGET.MAX_CONCURRENT_WORKERS (AGENTS.md §3.7).
import { BUDGET } from "@ghostdesk/shared";
import type { WorkerRuntime } from "./worker";

export class FleetFullError extends Error {
  readonly code = "FLEET_FULL";
}

export class Fleet {
  readonly workers = new Map<number, WorkerRuntime>();

  hasRoom(): boolean {
    return this.workers.size < BUDGET.MAX_CONCURRENT_WORKERS;
  }

  add(worker: WorkerRuntime): void {
    if (this.workers.has(worker.id.agentId)) return;
    if (!this.hasRoom()) throw new FleetFullError(`fleet: ${BUDGET.MAX_CONCURRENT_WORKERS} workers already live`);
    this.workers.set(worker.id.agentId, worker);
  }

  remove(agentId: number): void {
    this.workers.delete(agentId);
  }
}
