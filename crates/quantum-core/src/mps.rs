//! Pure-Rust 2-site Matrix Product State risk policy (bond dimension χ = 4, 24 parameters).
//!
//! Site 1 embeds the market features `[1, swapSizeNorm, poolImbalance]`, and site 2 embeds
//! the quantum features `[1, S/ln4, D/ln4]`. With A (3×χ) and B (χ×3), the contraction is
//! `y = φ₁ᵀ · A · B · φ₂`, and `toxicityScore = round(100 · σ(y))`.
//!
//! `mpsCommitmentHash = keccak256(abi.encode(int256[24] params, uint256[4] featuresWad, uint256 toxicityScore))`
//! binds the exact policy and inputs, so a Solidity verifier can recompute it.

use crate::density::{max_entropy, to_wad};
use sha3::{Digest, Keccak256};
use std::sync::OnceLock;

pub const BOND_DIM: usize = 4;
pub const PHYS_DIM: usize = 3;
pub const N_PARAMS: usize = 2 * PHYS_DIM * BOND_DIM;
pub const N_FEATURES: usize = 4;
pub const TOXICITY_MAX: u8 = 100;
/// Toxicity at or above this halts the worker and routes the max (95%) rebate.
pub const HALT_TOXICITY: u8 = 75;
/// Toxicity at or above this (and below `HALT_TOXICITY`) allows hedging only.
pub const HEDGE_TOXICITY: u8 = 45;
const WAD: f64 = 1e18;
const WAD_U: u64 = 1_000_000_000_000_000_000;

/// Policy v1 in wad. A is row-major [phys][bond]; B is row-major [bond][phys].
/// A·B weights entropy negatively (herding ⇒ low S ⇒ toxic) and size, imbalance and coherence positively.
#[rustfmt::skip]
pub const PARAMS_WAD: [i64; N_PARAMS] = [
    // A
    WAD_I,  0,      0,      WAD_I / 2,
    0,      WAD_I,  0,      -WAD_I / 4,
    0,      0,      WAD_I,  WAD_I / 4,
    // B
    300_000_000_000_000_000,   -2_900_000_000_000_000_000, 1_900_000_000_000_000_000,
    2_600_000_000_000_000_000, -550_000_000_000_000_000,   1_550_000_000_000_000_000,
    1_900_000_000_000_000_000, -450_000_000_000_000_000,   950_000_000_000_000_000,
    400_000_000_000_000_000,   -200_000_000_000_000_000,   200_000_000_000_000_000,
];
const WAD_I: i64 = WAD_U as i64;

/// Deterministic action band for a toxicity score; the policy a worker must follow.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MpsAction {
    HaltAndRebate95,
    HedgeOnly,
    AllowAggressive,
}

impl MpsAction {
    pub fn for_toxicity(score: u8) -> Self {
        if score >= HALT_TOXICITY {
            Self::HaltAndRebate95
        } else if score >= HEDGE_TOXICITY {
            Self::HedgeOnly
        } else {
            Self::AllowAggressive
        }
    }

    /// Largest bid aggression (0..=1) the band permits.
    pub fn max_bid_aggression(self) -> f64 {
        match self {
            Self::HaltAndRebate95 => 0.15,
            Self::HedgeOnly => 0.50,
            Self::AllowAggressive => 1.00,
        }
    }

    /// Wire name shared with TS (`MPS_ACTIONS` in `constants.ts`).
    pub fn as_str(self) -> &'static str {
        match self {
            Self::HaltAndRebate95 => "HALT_AND_REBATE_95",
            Self::HedgeOnly => "HEDGE_ONLY",
            Self::AllowAggressive => "ALLOW_AGGRESSIVE",
        }
    }
}

/// Process-verified credit check: did the executed bid stay within the band the MPS
/// prescribed? Non-finite or out-of-range aggression fails closed.
pub fn verify_mps_adherence(toxicity_score: u8, executed_bid_aggression: f64) -> bool {
    (0.0..=1.0).contains(&executed_bid_aggression)
        && executed_bid_aggression <= MpsAction::for_toxicity(toxicity_score).max_bid_aggression()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MpsError {
    NonFiniteFeature(usize),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MpsRisk {
    pub toxicity_score: u8,
    pub action: MpsAction,
    pub commitment_hash: [u8; 32],
    /// The normalized, clamped features actually contracted (wad, 0..=1e18).
    pub features_wad: [u64; N_FEATURES],
    pub logit: f64,
}

fn param(i: usize) -> f64 {
    PARAMS_WAD[i] as f64 / WAD
}

/// `features = [swapSizeNorm (0..1), poolImbalance (0..1), entropy (nats), coherenceGap (nats)]`.
/// Entropy and gap are divided by ln 4, and everything is clamped to [0, 1].
pub fn mps_risk(features: [f64; N_FEATURES]) -> Result<MpsRisk, MpsError> {
    if let Some(i) = features.iter().position(|x| !x.is_finite()) {
        return Err(MpsError::NonFiniteFeature(i));
    }
    let ln4 = max_entropy();
    let norm = [
        features[0],
        features[1],
        features[2] / ln4,
        features[3] / ln4,
    ];
    // ≤ 1e18 after the clamp, so it fits u64.
    let features_wad = norm.map(|x| to_wad(x.clamp(0.0, 1.0)) as u64);
    // Contract exactly the committed (wad-rounded) values.
    let f = features_wad.map(|w| w as f64 / WAD);
    let phi1 = [1.0, f[0], f[1]];
    let phi2 = [1.0, f[2], f[3]];

    let a = |i: usize, k: usize| param(i * BOND_DIM + k);
    let b = |k: usize, j: usize| param(PHYS_DIM * BOND_DIM + k * PHYS_DIM + j);
    let logit: f64 = (0..BOND_DIM)
        .map(|k| {
            let left: f64 = (0..PHYS_DIM).map(|i| phi1[i] * a(i, k)).sum();
            let right: f64 = (0..PHYS_DIM).map(|j| b(k, j) * phi2[j]).sum();
            left * right
        })
        .sum();
    let toxicity_score = (f64::from(TOXICITY_MAX) / (1.0 + (-logit).exp())).round() as u8;

    Ok(MpsRisk {
        toxicity_score,
        action: MpsAction::for_toxicity(toxicity_score),
        commitment_hash: commitment(&features_wad, toxicity_score),
        features_wad,
        logit,
    })
}

fn int256(x: i64) -> [u8; 32] {
    let mut w = if x < 0 { [0xff; 32] } else { [0; 32] };
    w[24..].copy_from_slice(&x.to_be_bytes());
    w
}

fn uint256(x: u64) -> [u8; 32] {
    let mut w = [0u8; 32];
    w[24..].copy_from_slice(&x.to_be_bytes());
    w
}

/// Keccak state after absorbing the constant `int256[24]` params prefix (768 of 928 bytes),
/// built once and cloned per call.
fn params_prefix() -> &'static Keccak256 {
    static PREFIX: OnceLock<Keccak256> = OnceLock::new();
    PREFIX.get_or_init(|| {
        let mut k = Keccak256::new();
        PARAMS_WAD.iter().for_each(|&p| k.update(int256(p)));
        k
    })
}

fn commitment(features_wad: &[u64; N_FEATURES], toxicity: u8) -> [u8; 32] {
    let mut k = params_prefix().clone();
    features_wad.iter().for_each(|&f| k.update(uint256(f)));
    k.update(uint256(u64::from(toxicity)));
    k.finalize().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    const LN4: f64 = std::f64::consts::LN_2 * 2.0;

    #[test]
    fn policy_has_24_params_and_bond_dim_4() {
        assert_eq!(N_PARAMS, 24);
        assert_eq!(BOND_DIM, 4);
    }

    #[test]
    fn calm_flow_is_low_toxicity_and_herding_is_high() {
        let calm = mps_risk([0.1, 0.1, 0.95 * LN4, 0.02 * LN4]).unwrap();
        let herd = mps_risk([0.9, 0.8, 0.2 * LN4, 0.6 * LN4]).unwrap();
        assert!(calm.toxicity_score < 20, "calm = {}", calm.toxicity_score);
        assert!(herd.toxicity_score > 90, "herd = {}", herd.toxicity_score);
        // Falling entropy alone raises toxicity.
        let lo_s = mps_risk([0.5, 0.5, 0.1, 0.1]).unwrap();
        let hi_s = mps_risk([0.5, 0.5, 1.3, 0.1]).unwrap();
        assert!(lo_s.toxicity_score > hi_s.toxicity_score);
    }

    #[test]
    fn commitment_is_deterministic_and_input_bound() {
        let a = mps_risk([0.4, 0.3, 1.0, 0.2]).unwrap();
        assert_eq!(a, mps_risk([0.4, 0.3, 1.0, 0.2]).unwrap());
        assert_ne!(
            a.commitment_hash,
            mps_risk([0.4, 0.3, 1.0, 0.21]).unwrap().commitment_hash
        );
    }

    #[test]
    fn clamps_out_of_range_and_rejects_non_finite() {
        let r = mps_risk([5.0, -1.0, 9.0, -3.0]).unwrap();
        assert_eq!(r.features_wad, [WAD_U, 0, WAD_U, 0]);
        assert_eq!(
            mps_risk([0.0, f64::NAN, 0.0, 0.0]),
            Err(MpsError::NonFiniteFeature(1))
        );
    }

    #[test]
    fn cached_prefix_commitment_matches_one_shot_abi_encode() {
        let r = mps_risk([0.4, 0.3, 1.0, 0.2]).unwrap();
        let mut buf = Vec::new();
        PARAMS_WAD
            .iter()
            .for_each(|&p| buf.extend_from_slice(&int256(p)));
        r.features_wad
            .iter()
            .for_each(|&f| buf.extend_from_slice(&uint256(f)));
        buf.extend_from_slice(&uint256(u64::from(r.toxicity_score)));
        assert_eq!(buf.len(), (N_PARAMS + N_FEATURES + 1) * 32);
        assert_eq!(r.commitment_hash, crate::keccak256(&[&buf]));
    }

    #[test]
    fn action_bands_switch_at_45_and_75() {
        use MpsAction::*;
        let bands = [
            (0, AllowAggressive),
            (44, AllowAggressive),
            (45, HedgeOnly),
            (74, HedgeOnly),
            (75, HaltAndRebate95),
            (100, HaltAndRebate95),
        ];
        for (score, action) in bands {
            assert_eq!(MpsAction::for_toxicity(score), action, "score {score}");
        }
        let herd = mps_risk([0.9, 0.8, 0.2 * LN4, 0.6 * LN4]).unwrap();
        assert_eq!(herd.action, HaltAndRebate95);
    }

    #[test]
    fn adherence_caps_bid_aggression_per_band() {
        assert!(verify_mps_adherence(80, 0.15));
        assert!(!verify_mps_adherence(80, 0.150_001));
        assert!(verify_mps_adherence(50, 0.5));
        assert!(!verify_mps_adherence(50, 0.51));
        assert!(verify_mps_adherence(10, 1.0));
        assert!(verify_mps_adherence(10, 0.0));
        for bad in [-0.01, 1.01, f64::NAN, f64::INFINITY] {
            assert!(!verify_mps_adherence(10, bad), "{bad}");
        }
    }

    #[test]
    fn int256_abi_encoding_sign_extends() {
        assert_eq!(int256(-1), [0xff; 32]);
        assert_eq!(int256(1)[31], 1);
        assert_eq!(int256(1)[..31], [0u8; 31]);
    }
}
