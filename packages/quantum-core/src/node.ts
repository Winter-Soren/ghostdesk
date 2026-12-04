// Node entry (ceo-daemon, tests): loads the wasm bytes from disk.
import { readFileSync } from "node:fs";
import type { IQuantumCore } from "@ghostdesk/shared";
import * as wasm from "../wasm/quantum_core.js";
import { WasmQuantumCore } from "./core";

export { WasmQuantumCore, packPolicy } from "./core";

let core: IQuantumCore | undefined;

/** The real quantum core. Instantiates the wasm module once per process. Async to match the browser entry. */
export async function loadQuantumCore(): Promise<IQuantumCore> {
  if (!core) {
    wasm.initSync({ module: readFileSync(new URL("../wasm/quantum_core_bg.wasm", import.meta.url)) });
    core = new WasmQuantumCore(wasm);
  }
  return core;
}
