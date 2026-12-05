//! 4×4 density-matrix risk engine.
//!
//! Order flow across pools is modelled as a Hermitian Hamiltonian `H`. Its Gibbs state
//! `ρ = e^{-βH} / Z` gives the von Neumann entropy `S(ρ) = -Tr(ρ ln ρ)`. The gap to the
//! Shannon entropy of the diagonal, `D(ρ‖ρ_diag) = H_Sh − S(ρ)` (the relative entropy of
//! coherence), measures how synchronized (herded) the flow is. All entropies are in nats.

use nalgebra::{Complex, Matrix4, Vector4};

pub type C64 = Complex<f64>;
pub type Mat4 = Matrix4<C64>;

pub const DIM: usize = 4;
/// 1e18 fixed point shared with Solidity (`uint256` wad).
pub const WAD: f64 = 1e18;
const EPS: f64 = 1e-9;
/// Eigenvalues below this are treated as exactly zero (0·ln 0 = 0).
const ZERO_EIG: f64 = 1e-15;

/// Integer wad, as Solidity sees it.
pub const WAD_U: u128 = 1_000_000_000_000_000_000;
/// ⌊ln 4 · 1e18⌋. `to_wad(ln 4)` rounds through f64 to …688, so wad entropy clamps here.
pub const LN_4_WAD: u128 = 1_386_294_361_119_890_618;
/// `beforeSwap` dynamic fee: 500 pips (0.05%) at max entropy up to 10,000 (1.00%) at collapse.
pub const BASE_FEE_PIPS: u32 = 500;
pub const FEE_SPAN_PIPS: u32 = 9_500;
/// Verified AAA/AA agents pay fee / 2.
pub const PRIME_FEE_DIVISOR: u32 = 2;
/// `afterSwap` LP rebate: 80% at max entropy up to 95% at collapse.
pub const BASE_REBATE_BPS: u32 = 8_000;
pub const REBATE_SPAN_BPS: u32 = 1_500;
/// `beforeSwap` v2 (decision 007): a swap that moves the pool back toward balance pays this flat fee.
pub const REBALANCING_FEE_PIPS: u32 = 200;
/// An imbalancing swap with no fresh attestation pays this instead of the entropy curve.
pub const STALE_FALLBACK_FEE_PIPS: u32 = 3_000;
/// The IL insurance reserve takes this share of the surge fee (the part above `BASE_FEE_PIPS`).
pub const IL_RESERVE_BPS: u32 = 500;
pub const BPS_DENOMINATOR: u32 = 10_000;
/// LPs who withdraw while S(ρ) is below 0.5 · ln 4 get a top-up from the IL reserve.
pub const IL_TOPUP_BELOW_ENTROPY_WAD: u128 = LN_4_WAD / 2;
/// Pre-crash alert fires when herding shows: coherence gap above or entropy below these (nats).
pub const ALERT_COHERENCE_GAP: f64 = 0.25;
pub const ALERT_ENTROPY: f64 = 0.65;
/// A paid query whose |ΔS| is below this revealed nothing new: x402 charges zero / refunds.
pub const STALE_SLA_DELTA_S: f64 = 1e-9;
/// Off-diagonal order-flow coupling magnitude is clamped to this.
pub const MAX_ORDER_FLOW_CORR: f64 = 2.5;
/// Keeps `ln(|imbalance| + ε)` finite for a perfectly balanced pool.
const IMBALANCE_FLOOR: f64 = 0.01;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DensityError {
    NotHermitian,
    NonFiniteMarket,
    InvalidBeta,
    NotDensityMatrix,
    NotProjector,
    ZeroProbability,
}

/// `EntropyRebateHook` parameters, all integer math on `entropy_wad` so Solidity reproduces
/// them exactly from the attested value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HookFees {
    /// 1 − S/ln 4 in wad: 0 when flow is maximally mixed, 1e18 when fully collapsed.
    pub collapse_ratio_wad: u128,
    pub dynamic_fee_pips: u32,
    pub prime_fee_pips: u32,
    pub rebate_bps: u32,
}

/// Same arithmetic, same truncation order as the Solidity hook.
pub fn hook_fees(entropy_wad: u128) -> HookFees {
    let s = entropy_wad.min(LN_4_WAD);
    let collapse_ratio_wad = WAD_U - s * WAD_U / LN_4_WAD;
    // ≤ 9,500 and ≤ 1,500 respectively, so the casts cannot truncate.
    let dynamic_fee_pips =
        BASE_FEE_PIPS + (u128::from(FEE_SPAN_PIPS) * collapse_ratio_wad / WAD_U) as u32;
    HookFees {
        collapse_ratio_wad,
        dynamic_fee_pips,
        prime_fee_pips: dynamic_fee_pips / PRIME_FEE_DIVISOR,
        rebate_bps: BASE_REBATE_BPS
            + (u128::from(REBATE_SPAN_BPS) * collapse_ratio_wad / WAD_U) as u32,
    }
}

/// Does the swap push the pool further from balance, or back toward it?
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SwapDirection {
    Imbalancing,
    Rebalancing,
}

/// What one swap pays, in pips of the input amount.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SwapFee {
    pub fee_pips: u32,
    /// Part of `fee_pips` that goes to the IL insurance reserve instead of LPs.
    pub il_reserve_pips: u32,
}

/// `beforeSwap` v2. `attested_entropy_wad` is `None` when no fresh attestation exists;
/// `prime` is a swap whose `hookData` reasoning check passed (it pays half).
pub fn swap_fee(
    attested_entropy_wad: Option<u128>,
    direction: SwapDirection,
    prime: bool,
) -> SwapFee {
    let full_pips = match (direction, attested_entropy_wad) {
        (SwapDirection::Rebalancing, _) => REBALANCING_FEE_PIPS,
        (SwapDirection::Imbalancing, Some(w)) => hook_fees(w).dynamic_fee_pips,
        (SwapDirection::Imbalancing, None) => STALE_FALLBACK_FEE_PIPS,
    };
    let fee_pips = if prime {
        full_pips / PRIME_FEE_DIVISOR
    } else {
        full_pips
    };
    SwapFee {
        fee_pips,
        il_reserve_pips: fee_pips.saturating_sub(BASE_FEE_PIPS) * IL_RESERVE_BPS / BPS_DENOMINATOR,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EntropyReport {
    pub rho: Mat4,
    /// Spectrum of ρ (Gibbs weights), in eigensolver order.
    pub eigenvalues: [f64; DIM],
    /// von Neumann entropy S(ρ), 0..=ln 4
    pub entropy: f64,
    /// Shannon entropy of diag(ρ)
    pub shannon: f64,
    /// D(ρ‖ρ_diag) = shannon − entropy, ≥ 0 (Klein)
    pub coherence_gap: f64,
    /// S in wad, clamped to `LN_4_WAD`.
    pub entropy_wad: u128,
    pub relative_ent_wad: u128,
    pub pre_crash_alert: bool,
    pub fees: HookFees,
}

/// Market observation for the four tracked books
/// `[ETH/USDC v4, WBTC/USDC, HBAR/USDC (HTS), toxic-flow regime]`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MarketState {
    pub pool_imbalances: [f64; DIM],
    /// Lead-lag coupling magnitude κ_ij, clamped to 0..=2.5. Only i < j is read.
    pub order_flow_corr: [[f64; DIM]; DIM],
    /// Lead-lag phase θ_ij in radians. Only i < j is read.
    pub order_flow_phase: [[f64; DIM]; DIM],
    /// Liquidity temperature b > 0; ρ ∝ e^{−H'/b} with H' = −H.
    pub liquidity_temp_b: f64,
}

/// H_ii = −ln(|imbalance_i| + 0.01), H_ij = κ_ij e^{iθ_ij}, H_ji = conj(H_ij).
pub fn market_hamiltonian(m: &MarketState) -> Result<Mat4, DensityError> {
    let finite = m.pool_imbalances.iter().all(|x| x.is_finite())
        && m.order_flow_corr.iter().flatten().all(|x| x.is_finite())
        && m.order_flow_phase.iter().flatten().all(|x| x.is_finite());
    if !finite {
        return Err(DensityError::NonFiniteMarket);
    }
    Ok(Mat4::from_fn(|i, j| match i.cmp(&j) {
        std::cmp::Ordering::Equal => {
            C64::new(-(m.pool_imbalances[i].abs() + IMBALANCE_FLOOR).ln(), 0.0)
        }
        std::cmp::Ordering::Less => C64::from_polar(
            m.order_flow_corr[i][j].clamp(0.0, MAX_ORDER_FLOW_CORR),
            m.order_flow_phase[i][j],
        ),
        std::cmp::Ordering::Greater => C64::from_polar(
            m.order_flow_corr[j][i].clamp(0.0, MAX_ORDER_FLOW_CORR),
            m.order_flow_phase[j][i],
        )
        .conj(),
    }))
}

/// p_k = e^{λ_k/b} / Σ e^{λ_j/b}: the Gibbs state of −H at β = 1/b, so it reuses the
/// overflow-safe spectrum shift in `gibbs_state`.
pub fn market_state(m: &MarketState) -> Result<Mat4, DensityError> {
    let b = m.liquidity_temp_b;
    if !b.is_finite() || b <= 0.0 {
        return Err(DensityError::InvalidBeta);
    }
    gibbs_state(&(-market_hamiltonian(m)?), 1.0 / b)
}

/// ln 4: the entropy of the maximally mixed 4×4 state.
pub fn max_entropy() -> f64 {
    (DIM as f64).ln()
}

/// Wad digits kept from an f64: 1e-12. Below that, native and wasm libm `ln`/`exp` differ by
/// an ulp, and the wad must be identical wherever it is computed (attestations, vectors).
const WAD_QUANTUM: f64 = 1e12;
const WAD_PER_QUANTUM: u128 = 1_000_000;

/// The one f64 → wad conversion, quantized to 1e-12. Negative inputs clamp to 0.
pub fn to_wad(x: f64) -> u128 {
    (x.max(0.0) * WAD_QUANTUM).round() as u128 * WAD_PER_QUANTUM
}

fn is_hermitian(m: &Mat4) -> bool {
    (m - m.adjoint()).norm() < EPS
}

/// Removes the anti-Hermitian rounding residue so downstream eigensolvers see an exact Hermitian.
fn hermitize(m: Mat4) -> Mat4 {
    (m + m.adjoint()) * C64::new(0.5, 0.0)
}

/// Gibbs state ρ = e^{-βH}/Z via eigendecomposition. The spectrum is shifted by λ_min so
/// `exp` never overflows for large β.
pub fn gibbs_state(h: &Mat4, beta: f64) -> Result<Mat4, DensityError> {
    if !beta.is_finite() || beta < 0.0 {
        return Err(DensityError::InvalidBeta);
    }
    if !h.iter().all(|z| z.re.is_finite() && z.im.is_finite()) || !is_hermitian(h) {
        return Err(DensityError::NotHermitian);
    }
    let eig = h.symmetric_eigen();
    let min = eig.eigenvalues.min();
    let weights = eig.eigenvalues.map(|l| (-beta * (l - min)).exp());
    let z = weights.sum();
    let d = Mat4::from_diagonal(&weights.map(|w| C64::new(w / z, 0.0)));
    Ok(hermitize(eig.eigenvectors * d * eig.eigenvectors.adjoint()))
}

/// Hermitian, unit trace, positive semidefinite (all within 1e-9).
pub fn validate_density(rho: &Mat4) -> Result<(), DensityError> {
    let ok = is_hermitian(rho)
        && (rho.trace().re - 1.0).abs() < EPS
        && rho.symmetric_eigenvalues().iter().all(|&l| l > -EPS);
    if ok {
        Ok(())
    } else {
        Err(DensityError::NotDensityMatrix)
    }
}

fn entropy_of(probs: impl Iterator<Item = f64>) -> f64 {
    probs
        .map(|p| p.clamp(0.0, 1.0))
        .filter(|&p| p > ZERO_EIG)
        .map(|p| -p * p.ln())
        .sum()
}

/// S(ρ) = −Σ λ ln λ over the eigenvalues of ρ.
pub fn von_neumann_entropy(rho: &Mat4) -> f64 {
    entropy_of(rho.symmetric_eigenvalues().iter().copied())
}

/// Shannon entropy of the measurement-basis populations diag(ρ).
pub fn shannon_diagonal(rho: &Mat4) -> f64 {
    let diag: Vector4<C64> = rho.diagonal();
    entropy_of(diag.iter().map(|z| z.re))
}

pub fn analyze(rho: &Mat4) -> EntropyReport {
    let entropy = von_neumann_entropy(rho);
    let shannon = shannon_diagonal(rho);
    let coherence_gap = (shannon - entropy).max(0.0);
    let entropy_wad = to_wad(entropy).min(LN_4_WAD);
    let eig = rho.symmetric_eigenvalues();
    EntropyReport {
        rho: *rho,
        eigenvalues: [eig[0], eig[1], eig[2], eig[3]],
        entropy,
        shannon,
        coherence_gap,
        entropy_wad,
        relative_ent_wad: to_wad(coherence_gap),
        pre_crash_alert: coherence_gap > ALERT_COHERENCE_GAP || entropy < ALERT_ENTROPY,
        fees: hook_fees(entropy_wad),
    }
}

/// Lüders (selective projective) update ρ' = PρP / Tr(PρP).
/// Re-applying the same projector to ρ' returns ρ' (P² = P), so a repeated paid query
/// reveals nothing new: ΔS = 0.
pub fn luders_collapse(rho: &Mat4, projector: &Mat4) -> Result<Mat4, DensityError> {
    validate_density(rho)?;
    if !is_hermitian(projector) || (projector * projector - projector).norm() > EPS {
        return Err(DensityError::NotProjector);
    }
    let m = projector * rho * projector;
    let prob = m.trace().re;
    if prob < EPS {
        return Err(DensityError::ZeroProbability);
    }
    Ok(hermitize(m.map(|z| z / prob)))
}

/// One paid x402 entropy-collapse query: the Lüders update plus what it revealed.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LudersQuery {
    pub rho_post: Mat4,
    /// Born probability Tr(PρP) of the queried outcome.
    pub probability: f64,
    pub entropy_before: f64,
    pub entropy_after: f64,
    /// |S(ρ) − S(ρ')|
    pub delta_s: f64,
    /// Repeated or resold query: ΔS below `STALE_SLA_DELTA_S`, so the buyer is refunded.
    pub is_stale_sla_violation: bool,
}

/// `luders_collapse` plus the before/after entropies the x402 SLA is judged on.
pub fn luders_query(rho: &Mat4, projector: &Mat4) -> Result<LudersQuery, DensityError> {
    let rho_post = luders_collapse(rho, projector)?;
    let probability = (projector * rho * projector).trace().re;
    let entropy_before = von_neumann_entropy(rho);
    let entropy_after = von_neumann_entropy(&rho_post);
    let delta_s = (entropy_before - entropy_after).abs();
    Ok(LudersQuery {
        rho_post,
        probability,
        entropy_before,
        entropy_after,
        delta_s,
        is_stale_sla_violation: delta_s < STALE_SLA_DELTA_S,
    })
}

/// |k⟩⟨k|: the projector for "which of the four books is the toxic-flow outcome".
pub fn basis_projector(k: usize) -> Option<Mat4> {
    (k < DIM).then(|| {
        let mut p = Mat4::zeros();
        p[(k, k)] = C64::new(1.0, 0.0);
        p
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::Lcg;

    fn random_hermitian(rng: &mut Lcg, scale: f64) -> Mat4 {
        let x = Mat4::from_fn(|_, _| {
            C64::new(rng.unit() * 2.0 - 1.0, rng.unit() * 2.0 - 1.0) * C64::new(scale, 0.0)
        });
        hermitize(x)
    }

    fn diag_hamiltonian(d: [f64; 4]) -> Mat4 {
        Mat4::from_diagonal(&Vector4::from_fn(|i, _| C64::new(d[i], 0.0)))
    }

    #[test]
    fn gibbs_state_is_a_valid_density_matrix() {
        let mut rng = Lcg(1);
        for _ in 0..100 {
            let h = random_hermitian(&mut rng, 3.0);
            let rho = gibbs_state(&h, rng.unit() * 20.0).unwrap();
            validate_density(&rho).unwrap();
        }
    }

    #[test]
    fn entropy_bounded_zero_to_ln4() {
        let mut rng = Lcg(2);
        for _ in 0..200 {
            let h = random_hermitian(&mut rng, 5.0);
            let r = analyze(&gibbs_state(&h, rng.unit() * 10.0).unwrap());
            assert!(
                r.entropy >= 0.0 && r.entropy <= max_entropy() + 1e-12,
                "S = {}",
                r.entropy
            );
            assert!(r.shannon <= max_entropy() + 1e-12);
        }
        // β = 0: maximally mixed, S = ln 4.
        let h = random_hermitian(&mut rng, 5.0);
        assert!((analyze(&gibbs_state(&h, 0.0).unwrap()).entropy - max_entropy()).abs() < 1e-12);
        // β → ∞ with a non-degenerate ground state: pure, S → 0.
        let cold = analyze(&gibbs_state(&diag_hamiltonian([0.0, 1.0, 2.0, 3.0]), 200.0).unwrap());
        assert!(cold.entropy < 1e-12);
        // ln 4 quantizes up to …120e6, above ⌊ln 4⌋, so the report clamps it.
        assert_eq!(to_wad(max_entropy()), 1_386_294_361_120_000_000);
        assert_eq!(
            analyze(&gibbs_state(&h, 0.0).unwrap()).entropy_wad,
            LN_4_WAD
        );
    }

    #[test]
    fn ln4_wad_is_the_floor_of_ln4() {
        // ln 4 = 1.386294361119890618834464242916…
        assert_eq!(LN_4_WAD, 1_386_294_361_119_890_618);
    }

    #[test]
    fn hook_fees_span_calm_to_collapse_with_integer_truncation() {
        let calm = hook_fees(LN_4_WAD);
        assert_eq!(
            (
                calm.collapse_ratio_wad,
                calm.dynamic_fee_pips,
                calm.prime_fee_pips,
                calm.rebate_bps
            ),
            (0, 500, 250, 8_000)
        );
        let crash = hook_fees(0);
        assert_eq!(
            (
                crash.collapse_ratio_wad,
                crash.dynamic_fee_pips,
                crash.prime_fee_pips,
                crash.rebate_bps
            ),
            (WAD_U, 10_000, 5_000, 9_500)
        );
        // Above ln 4 clamps instead of underflowing.
        assert_eq!(hook_fees(u128::MAX), calm);
        // Half collapse: 1e18 − ⌊(LN4/2)·1e18 / LN4⌋ = 5e17 exactly (LN_4_WAD is even).
        let half = hook_fees(LN_4_WAD / 2);
        assert_eq!(
            (
                half.collapse_ratio_wad,
                half.dynamic_fee_pips,
                half.rebate_bps
            ),
            (WAD_U / 2, 5_250, 8_750)
        );
        // One wad-unit below max: ratio rounds up by truncation of the subtrahend.
        assert_eq!(hook_fees(LN_4_WAD - 1).collapse_ratio_wad, 1);
        // Monotone: lower entropy never lowers the rebate.
        let mut prev = hook_fees(LN_4_WAD);
        for k in (0..=100u128).rev() {
            let f = hook_fees(LN_4_WAD * k / 100);
            assert!(f.rebate_bps >= prev.rebate_bps && f.dynamic_fee_pips >= prev.dynamic_fee_pips);
            prev = f;
        }
    }

    #[test]
    fn swap_fee_charges_the_curve_only_to_imbalancing_swaps() {
        use SwapDirection::{Imbalancing, Rebalancing};
        let fee = |w, d, prime| {
            let f = swap_fee(w, d, prime);
            (f.fee_pips, f.il_reserve_pips)
        };
        // Calm: the curve's floor, no surge, nothing to the reserve.
        assert_eq!(fee(Some(LN_4_WAD), Imbalancing, false), (500, 0));
        // Collapse: 10,000 pips, 5% of the 9,500-pip surge = 475 to the reserve.
        assert_eq!(fee(Some(0), Imbalancing, false), (10_000, 475));
        assert_eq!(fee(Some(0), Imbalancing, true), (5_000, 225));
        // Rebalancing pays the flat fee whatever the entropy, fresh or not.
        for w in [Some(0), Some(LN_4_WAD), None] {
            assert_eq!(fee(w, Rebalancing, false), (200, 0));
            assert_eq!(fee(w, Rebalancing, true), (100, 0));
        }
        // Stale: fallback fee, surge 2,500 → 125 reserve.
        assert_eq!(fee(None, Imbalancing, false), (3_000, 125));
        // Prime on a fresh attestation is the v1 prime fee.
        assert_eq!(
            swap_fee(Some(LN_4_WAD / 3), Imbalancing, true).fee_pips,
            hook_fees(LN_4_WAD / 3).prime_fee_pips
        );
        // A collapsing market never makes the reserve share shrink.
        let mut prev = 0;
        for k in (0..=100u128).rev() {
            let r = swap_fee(Some(LN_4_WAD * k / 100), Imbalancing, false).il_reserve_pips;
            assert!(r >= prev);
            prev = r;
        }
    }

    fn market(imbalance: f64, corr: f64) -> MarketState {
        let mut c = [[0.0; DIM]; DIM];
        let mut phase = [[0.0; DIM]; DIM];
        for i in 0..DIM {
            for j in i + 1..DIM {
                c[i][j] = corr;
                phase[i][j] = 0.3 * (i + j) as f64;
            }
        }
        MarketState {
            pool_imbalances: [imbalance; DIM],
            order_flow_corr: c,
            order_flow_phase: phase,
            liquidity_temp_b: 1.0,
        }
    }

    #[test]
    fn market_hamiltonian_is_hermitian_with_log_imbalance_diagonal() {
        let mut m = market(0.2, 9.0);
        m.order_flow_phase[0][3] = 1.1;
        let h = market_hamiltonian(&m).unwrap();
        assert!(is_hermitian(&h));
        assert!((h[(0, 0)].re + 0.21f64.ln()).abs() < 1e-15);
        // κ clamps to 2.5; the lower triangle is the conjugate.
        assert!((h[(0, 3)] - C64::from_polar(2.5, 1.1)).norm() < 1e-15);
        assert_eq!(h[(3, 0)], h[(0, 3)].conj());
        validate_density(&market_state(&m).unwrap()).unwrap();
    }

    #[test]
    fn uncorrelated_balanced_flow_is_calm_and_herding_raises_the_alert() {
        let calm = analyze(&market_state(&market(0.0, 0.0)).unwrap());
        assert!((calm.entropy - max_entropy()).abs() < 1e-12);
        assert!(!calm.pre_crash_alert);
        assert_eq!(calm.fees.rebate_bps, BASE_REBATE_BPS);
        let herd = analyze(&market_state(&market(0.0, 2.5)).unwrap());
        assert!(
            herd.pre_crash_alert,
            "S = {}, D = {}",
            herd.entropy, herd.coherence_gap
        );
        assert!(herd.fees.rebate_bps > calm.fees.rebate_bps);
        let p: f64 = herd.eigenvalues.iter().sum();
        assert!((p - 1.0).abs() < 1e-12);
    }

    #[test]
    fn market_state_rejects_bad_temperature_and_non_finite_input() {
        let mut m = market(0.1, 1.0);
        m.liquidity_temp_b = 0.0;
        assert_eq!(market_state(&m), Err(DensityError::InvalidBeta));
        let mut m = market(0.1, 1.0);
        m.order_flow_phase[1][2] = f64::INFINITY;
        assert_eq!(market_state(&m), Err(DensityError::NonFiniteMarket));
    }

    #[test]
    fn klein_inequality_strict_when_coherent() {
        let mut rng = Lcg(3);
        for _ in 0..200 {
            let h = random_hermitian(&mut rng, 2.0);
            let r = analyze(&gibbs_state(&h, 1.0).unwrap());
            assert!(
                r.entropy < r.shannon - 1e-9,
                "S = {} not < H = {}",
                r.entropy,
                r.shannon
            );
            assert!(r.relative_ent_wad > 0);
        }
        // No off-diagonals → no coherence → equality.
        let r = analyze(&gibbs_state(&diag_hamiltonian([0.3, -1.0, 2.0, 0.5]), 1.0).unwrap());
        assert!(r.coherence_gap < 1e-12);
    }

    #[test]
    fn luders_repeat_measurement_is_idempotent() {
        let mut rng = Lcg(4);
        for _ in 0..50 {
            let rho = gibbs_state(&random_hermitian(&mut rng, 2.0), 1.0).unwrap();
            // Rank-2 projector onto two eigenvectors of an unrelated Hermitian (non-diagonal basis).
            let v = random_hermitian(&mut rng, 1.0)
                .symmetric_eigen()
                .eigenvectors;
            let v2 = v.columns(0, 2).into_owned();
            let p: Mat4 = &v2 * v2.adjoint();

            let once = luders_collapse(&rho, &p).unwrap();
            let twice = luders_collapse(&once, &p).unwrap();
            validate_density(&once).unwrap();
            assert!((twice - once).norm() < 1e-9);
            assert!((analyze(&twice).entropy - analyze(&once).entropy).abs() < 1e-12);
            // A rank-2 projection leaves at most ln 2 of entropy.
            assert!(analyze(&once).entropy <= 2f64.ln() + 1e-9);
        }
    }

    #[test]
    fn repeated_query_is_a_stale_sla_violation() {
        let mut rng = Lcg(5);
        let rho = gibbs_state(&random_hermitian(&mut rng, 2.0), 1.0).unwrap();
        // Rank-2 projector so the post-state keeps entropy (rank-1 is pure on every call).
        let mut p = basis_projector(0).unwrap();
        p[(1, 1)] = C64::new(1.0, 0.0);
        let first = luders_query(&rho, &p).unwrap();
        assert!(first.delta_s > 1e-3, "ΔS = {}", first.delta_s);
        assert!(!first.is_stale_sla_violation);
        assert!(first.probability > 0.0 && first.probability <= 1.0);
        let second = luders_query(&first.rho_post, &p).unwrap();
        assert!(second.delta_s < STALE_SLA_DELTA_S);
        assert!(second.is_stale_sla_violation);
        assert!((second.probability - 1.0).abs() < 1e-9);
        // A basis query collapses to a pure state: S after = 0.
        let k = luders_query(&rho, &basis_projector(2).unwrap()).unwrap();
        assert!(k.entropy_after < 1e-12);
        assert_eq!(basis_projector(DIM), None);
    }

    #[test]
    fn rejects_invalid_inputs() {
        let mut bad = Mat4::zeros();
        bad[(0, 1)] = C64::new(1.0, 0.0);
        assert_eq!(gibbs_state(&bad, 1.0), Err(DensityError::NotHermitian));
        assert_eq!(
            gibbs_state(&Mat4::identity(), -1.0),
            Err(DensityError::InvalidBeta)
        );
        assert_eq!(
            gibbs_state(&Mat4::identity(), f64::NAN),
            Err(DensityError::InvalidBeta)
        );

        let rho = gibbs_state(&diag_hamiltonian([0.0, 1.0, 2.0, 3.0]), 1.0).unwrap();
        let not_projector = Mat4::identity() * C64::new(0.5, 0.0);
        assert_eq!(
            luders_collapse(&rho, &not_projector),
            Err(DensityError::NotProjector)
        );
        assert_eq!(
            luders_collapse(&Mat4::identity(), &Mat4::identity()),
            Err(DensityError::NotDensityMatrix)
        );

        // NaN anywhere fails the tolerance checks instead of slipping through them.
        let mut nan = Mat4::identity();
        nan[(2, 2)] = C64::new(f64::NAN, 0.0);
        assert_eq!(gibbs_state(&nan, 1.0), Err(DensityError::NotHermitian));
        assert_eq!(
            luders_collapse(&nan, &Mat4::identity()),
            Err(DensityError::NotDensityMatrix)
        );
        assert_eq!(luders_collapse(&rho, &nan), Err(DensityError::NotProjector));

        let pure = gibbs_state(&diag_hamiltonian([0.0, 50.0, 50.0, 50.0]), 10.0).unwrap();
        let mut p3 = Mat4::zeros();
        p3[(3, 3)] = C64::new(1.0, 0.0);
        assert_eq!(
            luders_collapse(&pure, &p3),
            Err(DensityError::ZeroProbability)
        );
    }
}
