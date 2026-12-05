// Typed browser access to crates/quantum-core (wasm). The module is imported on first use, so
// server rendering never loads it; @ghostdesk/quantum-core fetches and caches the .wasm once.
import type { Hex, IQuantumCore, Matrix4, MarketState, MpsFeatures } from "@ghostdesk/shared";
import { leafPolicies } from "./sandbox/engine";

export const loadCore = (): Promise<IQuantumCore> => import("@ghostdesk/quantum-core").then((m) => m.loadQuantumCore());

/** Toeplitz extractor over captured green-channel frames; rejects low-entropy or saturated input. */
export const extractPhotonSeed = async (frames: Uint8Array) => (await loadCore()).extractPhotonSeed(frames);
/** Deterministic PHOTON.LAB_FRAMES-frame CMOS sample (demo-only seed) for when no camera is available. */
export const generateLabCmosFallbackFrames = async () => (await loadCore()).labCmosFrames();
export const computeDensityMatrix = async (market: MarketState) => (await loadCore()).marketEntropy(market);
export const ludersCollapse = async (rho: Matrix4, projector: Matrix4) => (await loadCore()).ludersCollapse(rho, projector);
export const evaluateMpsRisk = async (features: MpsFeatures) => (await loadCore()).mpsRisk(features);
export const verifyMpsAdherence = async (toxicityScore: number, bidAggression: number) => (await loadCore()).verifyMpsAdherence(toxicityScore, bidAggression);

/** 64-leaf WOTS+ sub-vault for `agentId` under the photon master seed. */
export const deriveWorkerVault = async (masterSeed: Hex, agentId: number, maxSpendUsdc: string, expiry: number) =>
  (await loadCore()).buildWotsVault(masterSeed, agentId, leafPolicies(maxSpendUsdc, expiry));
