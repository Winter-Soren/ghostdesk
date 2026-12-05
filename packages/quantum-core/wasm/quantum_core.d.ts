/* tslint:disable */
/* eslint-disable */

export class EntropyReport {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    coherenceGap: number;
    collapseRatioWad: string;
    dynamicFeePips: number;
    get eigenvalues(): Float64Array;
    set eigenvalues(value: Float64Array | number[]);
    entropyWad: string;
    entropy: number;
    preCrashAlert: boolean;
    primeFeePips: number;
    rebateBps: number;
    relativeEntWad: string;
    get rho(): Float64Array;
    set rho(value: Float64Array | number[]);
    shannon: number;
}

/**
 * What one Lüders query revealed; the post-state's full report comes from `analyzeDensity(rhoPost)`.
 */
export class LudersQuery {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    deltaS: number;
    entropyBefore: number;
    isStaleSlaViolation: boolean;
    probability: number;
    get rhoPost(): Float64Array;
    set rhoPost(value: Float64Array | number[]);
}

export class MpsRisk {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    mpsCommitmentHash: string;
    recommendedAction: string;
    toxicityScore: number;
}

export class PhotonSeed {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    fanoFactor: number;
    frameCount: number;
    get histogram(): Uint32Array;
    set histogram(value: Uint32Array | number[]);
    masterSeed: string;
    meanBrightness: number;
    minEntropyBits: number;
}

/**
 * `beforeSwap` v2 fee for one swap, in pips.
 */
export class SwapFee {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    feePips: number;
    ilReservePips: number;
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

/**
 * Entropy report of a caller-supplied density matrix (validated first).
 */
export function analyzeDensity(rho: Float64Array | number[]): EntropyReport;

export function buildWotsVault(master_seed: Uint8Array, agent_id: number, policies: Uint8Array | number[]): WotsVaultInfo;

/**
 * Gibbs state of `hamiltonian` at inverse temperature `beta`, then S(ρ), Shannon H, gap.
 */
export function entropy(hamiltonian: Float64Array | number[], beta: number): EntropyReport;

/**
 * Fails closed on saturated exposure or below `photon::MIN_ENTROPY_BITS`.
 */
export function extractPhotonSeed(samples: Uint8Array | number[]): PhotonSeed;

export function labCmosFrames(): Uint8Array;

/**
 * Lüders update of `rho` by `projector`, with ΔS and the stale-SLA flag.
 */
export function ludersQuery(rho: Float64Array | number[], projector: Float64Array | number[]): LudersQuery;

/**
 * ρ from market observation: `imbalances` 4, `corr` and `phase` 4×4 real, `liquidity_temp_b` > 0.
 */
export function marketEntropy(imbalances: Float64Array | number[], corr: Float64Array | number[], phase: Float64Array | number[], liquidity_temp_b: number): EntropyReport;

/**
 * `features = [swapSizeNorm, poolImbalance, entropy (nats), coherenceGap (nats)]`.
 */
export function mpsRisk(features: Float64Array | number[]): MpsRisk;

/**
 * `attested_entropy_wad` is a decimal wad string, or `undefined` when no fresh attestation exists.
 */
export function swapFee(attested_entropy_wad: string | null | undefined, rebalancing: boolean, prime: boolean): SwapFee;

export function verifyMpsAdherence(toxicity_score: number, executed_bid_aggression: number): boolean;

export function wotsSign(master_seed: Uint8Array, agent_id: number, policies: Uint8Array | number[], leaf_index: number, message: Uint8Array | number[]): WotsSignature;

/**
 * `proof` is the `TREE_HEIGHT` siblings concatenated, leaf level first.
 */
export function wotsVerify(root: Uint8Array | number[], agent_id: number, leaf_index: number, policy_bytes: Uint8Array | number[], message: Uint8Array | number[], signature: Uint8Array | number[], proof: Uint8Array | number[]): boolean;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_entropyreport_free: (a: number, b: number) => void;
    readonly __wbg_get_entropyreport_coherenceGap: (a: number) => number;
    readonly __wbg_get_entropyreport_collapseRatioWad: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_dynamicFeePips: (a: number) => number;
    readonly __wbg_get_entropyreport_eigenvalues: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_entropy: (a: number) => number;
    readonly __wbg_get_entropyreport_entropyWad: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_preCrashAlert: (a: number) => number;
    readonly __wbg_get_entropyreport_primeFeePips: (a: number) => number;
    readonly __wbg_get_entropyreport_rebateBps: (a: number) => number;
    readonly __wbg_get_entropyreport_relativeEntWad: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_rho: (a: number) => [number, number];
    readonly __wbg_get_entropyreport_shannon: (a: number) => number;
    readonly __wbg_get_ludersquery_deltaS: (a: number) => number;
    readonly __wbg_get_ludersquery_entropyBefore: (a: number) => number;
    readonly __wbg_get_ludersquery_isStaleSlaViolation: (a: number) => number;
    readonly __wbg_get_ludersquery_probability: (a: number) => number;
    readonly __wbg_get_ludersquery_rhoPost: (a: number) => [number, number];
    readonly __wbg_get_mpsrisk_mpsCommitmentHash: (a: number) => [number, number];
    readonly __wbg_get_mpsrisk_recommendedAction: (a: number) => [number, number];
    readonly __wbg_get_mpsrisk_toxicityScore: (a: number) => number;
    readonly __wbg_get_photonseed_fanoFactor: (a: number) => number;
    readonly __wbg_get_photonseed_frameCount: (a: number) => number;
    readonly __wbg_get_photonseed_histogram: (a: number) => [number, number];
    readonly __wbg_get_photonseed_masterSeed: (a: number) => [number, number];
    readonly __wbg_get_photonseed_meanBrightness: (a: number) => number;
    readonly __wbg_get_photonseed_minEntropyBits: (a: number) => number;
    readonly __wbg_get_swapfee_feePips: (a: number) => number;
    readonly __wbg_get_swapfee_ilReservePips: (a: number) => number;
    readonly __wbg_get_wotssignature_proof: (a: number) => [number, number];
    readonly __wbg_get_wotssignature_signature: (a: number) => [number, number];
    readonly __wbg_get_wotsvaultinfo_leaves: (a: number) => [number, number];
    readonly __wbg_get_wotsvaultinfo_root: (a: number) => [number, number];
    readonly __wbg_ludersquery_free: (a: number, b: number) => void;
    readonly __wbg_mpsrisk_free: (a: number, b: number) => void;
    readonly __wbg_photonseed_free: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_coherenceGap: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_collapseRatioWad: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_dynamicFeePips: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_eigenvalues: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_entropy: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_entropyWad: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_preCrashAlert: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_primeFeePips: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_rebateBps: (a: number, b: number) => void;
    readonly __wbg_set_entropyreport_relativeEntWad: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_rho: (a: number, b: number, c: number) => void;
    readonly __wbg_set_entropyreport_shannon: (a: number, b: number) => void;
    readonly __wbg_set_ludersquery_deltaS: (a: number, b: number) => void;
    readonly __wbg_set_ludersquery_entropyBefore: (a: number, b: number) => void;
    readonly __wbg_set_ludersquery_isStaleSlaViolation: (a: number, b: number) => void;
    readonly __wbg_set_ludersquery_probability: (a: number, b: number) => void;
    readonly __wbg_set_ludersquery_rhoPost: (a: number, b: number, c: number) => void;
    readonly __wbg_set_mpsrisk_mpsCommitmentHash: (a: number, b: number, c: number) => void;
    readonly __wbg_set_mpsrisk_recommendedAction: (a: number, b: number, c: number) => void;
    readonly __wbg_set_mpsrisk_toxicityScore: (a: number, b: number) => void;
    readonly __wbg_set_photonseed_fanoFactor: (a: number, b: number) => void;
    readonly __wbg_set_photonseed_frameCount: (a: number, b: number) => void;
    readonly __wbg_set_photonseed_histogram: (a: number, b: number, c: number) => void;
    readonly __wbg_set_photonseed_masterSeed: (a: number, b: number, c: number) => void;
    readonly __wbg_set_photonseed_meanBrightness: (a: number, b: number) => void;
    readonly __wbg_set_photonseed_minEntropyBits: (a: number, b: number) => void;
    readonly __wbg_set_swapfee_feePips: (a: number, b: number) => void;
    readonly __wbg_set_swapfee_ilReservePips: (a: number, b: number) => void;
    readonly __wbg_set_wotssignature_proof: (a: number, b: number, c: number) => void;
    readonly __wbg_set_wotssignature_signature: (a: number, b: number, c: number) => void;
    readonly __wbg_set_wotsvaultinfo_leaves: (a: number, b: number, c: number) => void;
    readonly __wbg_set_wotsvaultinfo_root: (a: number, b: number, c: number) => void;
    readonly __wbg_swapfee_free: (a: number, b: number) => void;
    readonly __wbg_wotssignature_free: (a: number, b: number) => void;
    readonly __wbg_wotsvaultinfo_free: (a: number, b: number) => void;
    readonly analyzeDensity: (a: number, b: number) => [number, number, number];
    readonly buildWotsVault: (a: number, b: number, c: any, d: number, e: number, f: number) => [number, number, number];
    readonly entropy: (a: number, b: number, c: number) => [number, number, number];
    readonly extractPhotonSeed: (a: number, b: number) => [number, number, number];
    readonly labCmosFrames: () => [number, number];
    readonly ludersQuery: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly marketEntropy: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number];
    readonly mpsRisk: (a: number, b: number) => [number, number, number];
    readonly swapFee: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly verifyMpsAdherence: (a: number, b: number) => number;
    readonly wotsSign: (a: number, b: number, c: any, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number];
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
