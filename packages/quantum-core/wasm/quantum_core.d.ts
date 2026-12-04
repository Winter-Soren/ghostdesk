/* tslint:disable */
/* eslint-disable */

export class EntropyReport {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    coherenceGap: number;
    entropyWad: string;
    entropy: number;
    relativeEntWad: string;
    shannon: number;
}

export class MpsRisk {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    mpsCommitmentHash: string;
    toxicityScore: number;
}

export class PhotonSeed {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    fanoFactor: number;
    masterSeed: string;
    minEntropyBits: number;
}

export class WotsSignature {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    proof: string[];
    signature: string;
}

export class WotsVaultInfo {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    leaves: string[];
    root: string;
}

export function buildWotsVault(master_seed: Uint8Array | number[], agent_id: number, policies: Uint8Array | number[]): WotsVaultInfo;

/**
 * Gibbs state of `hamiltonian` at inverse temperature `beta`, then S(ρ), Shannon H, gap.
 */
export function entropy(hamiltonian: Float64Array | number[], beta: number): EntropyReport;

/**
 * Fails closed below `photon::MIN_ENTROPY_BITS`.
 */
export function extractPhotonSeed(samples: Uint8Array | number[]): PhotonSeed;

/**
 * Lüders update of the Gibbs state by `projector`, then its entropy report.
 */
export function ludersCollapse(hamiltonian: Float64Array | number[], beta: number, projector: Float64Array | number[]): EntropyReport;

/**
 * `features = [swapSizeNorm, poolImbalance, entropy (nats), coherenceGap (nats)]`.
 */
export function mpsRisk(features: Float64Array | number[]): MpsRisk;

export function wotsSign(master_seed: Uint8Array | number[], agent_id: number, policies: Uint8Array | number[], leaf_index: number, message: Uint8Array | number[]): WotsSignature;

/**
 * `proof` is the `TREE_HEIGHT` siblings concatenated, leaf level first.
 */
export function wotsVerify(root: Uint8Array | number[], agent_id: number, leaf_index: number, policy_bytes: Uint8Array | number[], message: Uint8Array | number[], signature: Uint8Array | number[], proof: Uint8Array | number[]): boolean;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_entropyreport_free: (a: number, b: number) => void;
    readonly __wbg_get_entropyreport_coherenceGap: (a: number) => number;
    readonly __wbg_get_entropyreport_entropy: (a: number) => number;
    readonly __wbg_get_entropyreport_entropyWad: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_relativeEntWad: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_shannon: (a: number) => number;
    readonly __wbg_get_mpsrisk_mpsCommitmentHash: (a: number) => [number, number];
    readonly __wbg_get_mpsrisk_toxicityScore: (a: number) => number;
    readonly __wbg_get_photonseed_fanoFactor: (a: number) => number;
    readonly __wbg_get_photonseed_masterSeed: (a: number) => [number, number];
    readonly __wbg_get_photonseed_minEntropyBits: (a: number) => number;
    readonly __wbg_get_wotssignature_proof: (a: number) => [number, number];
    readonly __wbg_get_wotssignature_signature: (a: number) => [number, number];
    readonly __wbg_get_wotsvaultinfo_leaves: (a: number) => [number, number];
    readonly __wbg_get_wotsvaultinfo_root: (a: number) => [number, number];
    readonly __wbg_mpsrisk_free: (a: number, b: number) => void;
    readonly __wbg_photonseed_free: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_coherenceGap: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_entropy: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_entropyWad: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_relativeEntWad: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_shannon: (a: number, b: number) => void;
    readonly __wbg_set_mpsrisk_mpsCommitmentHash: (a: number, b: number, c: number) => void;
    readonly __wbg_set_mpsrisk_toxicityScore: (a: number, b: number) => void;
    readonly __wbg_set_photonseed_fanoFactor: (a: number, b: number) => void;
    readonly __wbg_set_photonseed_masterSeed: (a: number, b: number, c: number) => void;
    readonly __wbg_set_photonseed_minEntropyBits: (a: number, b: number) => void;
    readonly __wbg_set_wotssignature_proof: (a: number, b: number, c: number) => void;
    readonly __wbg_set_wotssignature_signature: (a: number, b: number, c: number) => void;
    readonly __wbg_set_wotsvaultinfo_leaves: (a: number, b: number, c: number) => void;
    readonly __wbg_set_wotsvaultinfo_root: (a: number, b: number, c: number) => void;
    readonly __wbg_wotssignature_free: (a: number, b: number) => void;
    readonly __wbg_wotsvaultinfo_free: (a: number, b: number) => void;
    readonly buildWotsVault: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly entropy: (a: number, b: number, c: number) => [number, number, number];
    readonly extractPhotonSeed: (a: number, b: number) => [number, number, number];
    readonly ludersCollapse: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly mpsRisk: (a: number, b: number) => [number, number, number];
    readonly wotsSign: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
    readonly wotsVerify: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
