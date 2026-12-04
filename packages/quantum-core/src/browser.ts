// Browser entry (apps/web): the bundler serves quantum_core_bg.wasm next to the glue code.
import type { IQuantumCore } from "@ghostdesk/shared";
import * as wasm from "../wasm/quantum_core.js";
import { WasmQuantumCore } from "./core";

export { WasmQuantumCore, packPolicy } from "./core";

let core: Promise<IQuantumCore> | undefined;

/** The real quantum core. Fetches and instantiates the wasm module once per page. */
export function loadQuantumCore(): Promise<IQuantumCore> {
  core ??= wasm.default().then(
    () => new WasmQuantumCore(wasm),
    (error: unknown) => {
      core = undefined; // let the next call retry a failed fetch instead of caching the failure
      throw error;
    },
  );
  return core;
}
