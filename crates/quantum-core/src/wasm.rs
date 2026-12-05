//! JS bindings for `wasm-pack` (feature `wasm`). Thin by design: the TS adapter in
//! `packages/quantum-core` parses untrusted input with the shared Zod schemas and passes
//! fixed-size byte arrays here; this module only checks lengths and maps errors.
//!
//! Wire formats:
//! - a 4×4 complex matrix is 32 `f64`s, row-major `[re, im]` pairs (out as well as in);
//! - a 4×4 real matrix is 16 `f64`s, row-major;
//! - a leaf policy is `POLICY_BYTES`: `uint128 maxSpendUsdc ‖ address allowedTarget ‖ uint64 expiry`, big-endian;
//! - hashes and signatures go out as `0x` hex, wad values as decimal strings.

use crate::density::{self, C64, MarketState, Mat4};
use crate::wots::{self, Hash, LEAVES, LeafPolicy, TREE_HEIGHT, WotsVault};
use crate::{mps, photon, to_hex};
use wasm_bindgen::prelude::*;
use zeroize::Zeroize;

/// Bytes per packed leaf policy: 16 + 20 + 8.
pub const POLICY_BYTES: usize = 44;

#[wasm_bindgen(getter_with_clone)]
pub struct EntropyReport {
    pub rho: Vec<f64>,
    pub eigenvalues: Vec<f64>,
    pub entropy: f64,
    pub shannon: f64,
    #[wasm_bindgen(js_name = coherenceGap)]
    pub coherence_gap: f64,
    #[wasm_bindgen(js_name = entropyWad)]
    pub entropy_wad: String,
    #[wasm_bindgen(js_name = relativeEntWad)]
    pub relative_ent_wad: String,
    #[wasm_bindgen(js_name = preCrashAlert)]
    pub pre_crash_alert: bool,
    #[wasm_bindgen(js_name = collapseRatioWad)]
    pub collapse_ratio_wad: String,
    #[wasm_bindgen(js_name = dynamicFeePips)]
    pub dynamic_fee_pips: u32,
    #[wasm_bindgen(js_name = primeFeePips)]
    pub prime_fee_pips: u32,
    #[wasm_bindgen(js_name = rebateBps)]
    pub rebate_bps: u32,
}

/// `beforeSwap` v2 fee for one swap, in pips.
#[wasm_bindgen]
pub struct SwapFee {
    #[wasm_bindgen(js_name = feePips)]
    pub fee_pips: u32,
    #[wasm_bindgen(js_name = ilReservePips)]
    pub il_reserve_pips: u32,
}

/// What one Lüders query revealed; the post-state's full report comes from `analyzeDensity(rhoPost)`.
#[wasm_bindgen(getter_with_clone)]
pub struct LudersQuery {
    #[wasm_bindgen(js_name = rhoPost)]
    pub rho_post: Vec<f64>,
    pub probability: f64,
    #[wasm_bindgen(js_name = entropyBefore)]
    pub entropy_before: f64,
    #[wasm_bindgen(js_name = deltaS)]
    pub delta_s: f64,
    #[wasm_bindgen(js_name = isStaleSlaViolation)]
    pub is_stale_sla_violation: bool,
}

#[wasm_bindgen(getter_with_clone)]
pub struct MpsRisk {
    #[wasm_bindgen(js_name = toxicityScore)]
    pub toxicity_score: u8,
    #[wasm_bindgen(js_name = recommendedAction)]
    pub recommended_action: String,
    #[wasm_bindgen(js_name = mpsCommitmentHash)]
    pub mps_commitment_hash: String,
}

#[wasm_bindgen(getter_with_clone)]
pub struct PhotonSeed {
    #[wasm_bindgen(js_name = masterSeed)]
    pub master_seed: String,
    #[wasm_bindgen(js_name = fanoFactor)]
    pub fano_factor: f64,
    #[wasm_bindgen(js_name = minEntropyBits)]
    pub min_entropy_bits: f64,
    #[wasm_bindgen(js_name = frameCount)]
    pub frame_count: usize,
    #[wasm_bindgen(js_name = meanBrightness)]
    pub mean_brightness: f64,
    pub histogram: Vec<u32>,
}

#[wasm_bindgen(getter_with_clone)]
pub struct WotsVaultInfo {
    pub root: String,
    pub leaves: Vec<String>,
}

#[wasm_bindgen(getter_with_clone)]
pub struct WotsSignature {
    pub signature: String,
    pub proof: Vec<String>,
}

fn err(context: &str, e: impl core::fmt::Debug) -> JsError {
    JsError::new(&format!("quantum-core {context}: {e:?}"))
}

fn matrix(values: &[f64], what: &str) -> Result<Mat4, JsError> {
    if values.len() != 2 * density::DIM * density::DIM {
        return Err(err(
            what,
            format!("expected 32 f64 (4×4 re/im), got {}", values.len()),
        ));
    }
    Ok(Mat4::from_row_iterator(
        values
            .as_chunks::<2>()
            .0
            .iter()
            .map(|[re, im]| C64::new(*re, *im)),
    ))
}

fn flat(m: &Mat4) -> Vec<f64> {
    // nalgebra iterates column-major; the wire format is row-major.
    m.transpose().iter().flat_map(|z| [z.re, z.im]).collect()
}

fn real4x4(values: &[f64], what: &str) -> Result<[[f64; 4]; 4], JsError> {
    let (rows, rest) = values.as_chunks::<4>();
    match <[[f64; 4]; 4]>::try_from(rows) {
        Ok(m) if rest.is_empty() => Ok(m),
        _ => Err(err(
            what,
            format!("expected 16 f64 (4×4), got {}", values.len()),
        )),
    }
}

fn hash(bytes: &[u8], what: &str) -> Result<Hash, JsError> {
    bytes
        .try_into()
        .map_err(|_| err(what, format!("expected 32 bytes, got {}", bytes.len())))
}

fn policy(bytes: &[u8; POLICY_BYTES]) -> LeafPolicy {
    let (spend, rest) = bytes.split_at(16);
    let (target, expiry) = rest.split_at(20);
    // The three slices are 16, 20 and 8 bytes by construction of the 44-byte array.
    LeafPolicy {
        max_spend_usdc: u128::from_be_bytes(spend.try_into().expect("16 bytes")),
        allowed_target: target.try_into().expect("20 bytes"),
        expiry: u64::from_be_bytes(expiry.try_into().expect("8 bytes")),
    }
}

fn policies(bytes: &[u8]) -> Result<Vec<LeafPolicy>, JsError> {
    if bytes.len() != LEAVES * POLICY_BYTES {
        return Err(err(
            "policies",
            format!(
                "expected {LEAVES} × {POLICY_BYTES} bytes, got {}",
                bytes.len()
            ),
        ));
    }
    Ok(bytes
        .as_chunks::<POLICY_BYTES>()
        .0
        .iter()
        .map(policy)
        .collect())
}

fn report(rho: &Mat4) -> EntropyReport {
    let r = density::analyze(rho);
    EntropyReport {
        rho: flat(rho),
        eigenvalues: r.eigenvalues.to_vec(),
        entropy: r.entropy,
        shannon: r.shannon,
        coherence_gap: r.coherence_gap,
        entropy_wad: r.entropy_wad.to_string(),
        relative_ent_wad: r.relative_ent_wad.to_string(),
        pre_crash_alert: r.pre_crash_alert,
        collapse_ratio_wad: r.fees.collapse_ratio_wad.to_string(),
        dynamic_fee_pips: r.fees.dynamic_fee_pips,
        prime_fee_pips: r.fees.prime_fee_pips,
        rebate_bps: r.fees.rebate_bps,
    }
}

/// Gibbs state of `hamiltonian` at inverse temperature `beta`, then S(ρ), Shannon H, gap.
#[wasm_bindgen]
pub fn entropy(hamiltonian: &[f64], beta: f64) -> Result<EntropyReport, JsError> {
    let h = matrix(hamiltonian, "hamiltonian")?;
    let rho = density::gibbs_state(&h, beta).map_err(|e| err("gibbs", e))?;
    Ok(report(&rho))
}

/// ρ from market observation: `imbalances` 4, `corr` and `phase` 4×4 real, `liquidity_temp_b` > 0.
#[wasm_bindgen(js_name = marketEntropy)]
pub fn market_entropy(
    imbalances: &[f64],
    corr: &[f64],
    phase: &[f64],
    liquidity_temp_b: f64,
) -> Result<EntropyReport, JsError> {
    let market = MarketState {
        pool_imbalances: imbalances.try_into().map_err(|_| {
            err(
                "market",
                format!("expected 4 imbalances, got {}", imbalances.len()),
            )
        })?,
        order_flow_corr: real4x4(corr, "orderFlowCorr")?,
        order_flow_phase: real4x4(phase, "orderFlowPhase")?,
        liquidity_temp_b,
    };
    let rho = density::market_state(&market).map_err(|e| err("market", e))?;
    Ok(report(&rho))
}

/// Entropy report of a caller-supplied density matrix (validated first).
#[wasm_bindgen(js_name = analyzeDensity)]
pub fn analyze_density(rho: &[f64]) -> Result<EntropyReport, JsError> {
    let rho = matrix(rho, "rho")?;
    density::validate_density(&rho).map_err(|e| err("rho", e))?;
    Ok(report(&rho))
}

/// `attested_entropy_wad` is a decimal wad string, or `undefined` when no fresh attestation exists.
#[wasm_bindgen(js_name = swapFee)]
pub fn swap_fee(
    attested_entropy_wad: Option<String>,
    rebalancing: bool,
    prime: bool,
) -> Result<SwapFee, JsError> {
    let wad = attested_entropy_wad
        .map(|w| w.parse::<u128>())
        .transpose()
        .map_err(|e| err("swapFee", e))?;
    let direction = if rebalancing {
        density::SwapDirection::Rebalancing
    } else {
        density::SwapDirection::Imbalancing
    };
    let f = density::swap_fee(wad, direction, prime);
    Ok(SwapFee {
        fee_pips: f.fee_pips,
        il_reserve_pips: f.il_reserve_pips,
    })
}

/// Lüders update of `rho` by `projector`, with ΔS and the stale-SLA flag.
#[wasm_bindgen(js_name = ludersQuery)]
pub fn luders_query(rho: &[f64], projector: &[f64]) -> Result<LudersQuery, JsError> {
    let q = density::luders_query(&matrix(rho, "rho")?, &matrix(projector, "projector")?)
        .map_err(|e| err("luders", e))?;
    Ok(LudersQuery {
        rho_post: flat(&q.rho_post),
        probability: q.probability,
        entropy_before: q.entropy_before,
        delta_s: q.delta_s,
        is_stale_sla_violation: q.is_stale_sla_violation,
    })
}

/// `features = [swapSizeNorm, poolImbalance, entropy (nats), coherenceGap (nats)]`.
#[wasm_bindgen(js_name = mpsRisk)]
pub fn mps_risk(features: &[f64]) -> Result<MpsRisk, JsError> {
    let f: [f64; mps::N_FEATURES] = features.try_into().map_err(|_| {
        err(
            "mps",
            format!(
                "expected {} features, got {}",
                mps::N_FEATURES,
                features.len()
            ),
        )
    })?;
    let r = mps::mps_risk(f).map_err(|e| err("mps", e))?;
    Ok(MpsRisk {
        toxicity_score: r.toxicity_score,
        recommended_action: r.action.as_str().to_owned(),
        mps_commitment_hash: to_hex(&r.commitment_hash),
    })
}

#[wasm_bindgen(js_name = verifyMpsAdherence)]
pub fn verify_mps_adherence(toxicity_score: u8, executed_bid_aggression: f64) -> bool {
    mps::verify_mps_adherence(toxicity_score, executed_bid_aggression)
}

/// Fails closed on saturated exposure or below `photon::MIN_ENTROPY_BITS`.
#[wasm_bindgen(js_name = extractPhotonSeed)]
pub fn extract_photon_seed(samples: &[u8]) -> Result<PhotonSeed, JsError> {
    let s = photon::extract_seed(samples).map_err(|e| err("photon", e))?;
    Ok(PhotonSeed {
        master_seed: to_hex(&s.master_seed),
        fano_factor: s.fano_factor,
        min_entropy_bits: s.min_entropy_bits,
        frame_count: s.frame_count,
        mean_brightness: s.mean_brightness,
        histogram: s.histogram.to_vec(),
    })
}

#[wasm_bindgen(js_name = labCmosFrames)]
pub fn lab_cmos_frames() -> Vec<u8> {
    photon::lab_cmos_frames()
}

/// Wipes `seed` before returning: `&mut [u8]` makes wasm-bindgen copy the zeros back into the
/// caller's `Uint8Array`, so neither the wasm heap nor the JS buffer keeps the seed.
fn vault(seed: &mut [u8], agent_id: u32, packed_policies: &[u8]) -> Result<WotsVault, JsError> {
    let parsed = hash(seed, "masterSeed");
    seed.zeroize();
    let mut master_seed = parsed?;
    let vault = WotsVault::build(&master_seed, agent_id, &policies(packed_policies)?);
    master_seed.zeroize();
    vault.map_err(|e| err("wots", e))
}

#[wasm_bindgen(js_name = buildWotsVault)]
pub fn build_wots_vault(
    master_seed: &mut [u8],
    agent_id: u32,
    policies: &[u8],
) -> Result<WotsVaultInfo, JsError> {
    let v = vault(master_seed, agent_id, policies)?;
    Ok(WotsVaultInfo {
        root: to_hex(&v.root()),
        leaves: v.leaves().iter().map(|h| to_hex(h)).collect(),
    })
}

#[wasm_bindgen(js_name = wotsSign)]
pub fn wots_sign(
    master_seed: &mut [u8],
    agent_id: u32,
    policies: &[u8],
    leaf_index: usize,
    message: &[u8],
) -> Result<WotsSignature, JsError> {
    let sig = vault(master_seed, agent_id, policies)?
        .sign(leaf_index, &hash(message, "message")?)
        .map_err(|e| err("wots", e))?;
    Ok(WotsSignature {
        signature: to_hex(&sig.signature),
        proof: sig.proof.iter().map(|h| to_hex(h)).collect(),
    })
}

/// `proof` is the `TREE_HEIGHT` siblings concatenated, leaf level first.
#[wasm_bindgen(js_name = wotsVerify)]
pub fn wots_verify(
    root: &[u8],
    agent_id: u32,
    leaf_index: usize,
    policy_bytes: &[u8],
    message: &[u8],
    signature: &[u8],
    proof: &[u8],
) -> Result<bool, JsError> {
    let leaf_policy: &[u8; POLICY_BYTES] = policy_bytes
        .try_into()
        .map_err(|_| err("policy", format!("expected {POLICY_BYTES} bytes")))?;
    let (chunks, rest) = proof.as_chunks::<32>();
    let siblings: [Hash; TREE_HEIGHT] = match chunks.try_into() {
        Ok(s) if rest.is_empty() => s,
        _ => return Err(err("proof", format!("expected {TREE_HEIGHT} × 32 bytes"))),
    };
    let sig = wots::WotsSignature {
        signature: signature.to_vec(),
        proof: siblings,
    };
    Ok(wots::verify(
        &hash(root, "root")?,
        agent_id,
        leaf_index,
        &policy(leaf_policy),
        &hash(message, "message")?,
        &sig,
    ))
}
