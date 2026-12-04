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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DensityError {
    NotHermitian,
    InvalidBeta,
    NotDensityMatrix,
    NotProjector,
    ZeroProbability,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EntropyReport {
    /// von Neumann entropy S(ρ), 0..=ln 4
    pub entropy: f64,
    /// Shannon entropy of diag(ρ)
    pub shannon: f64,
    /// D(ρ‖ρ_diag) = shannon − entropy, ≥ 0 (Klein)
    pub coherence_gap: f64,
    pub entropy_wad: u128,
    pub relative_ent_wad: u128,
}

/// ln 4: the entropy of the maximally mixed 4×4 state.
pub fn max_entropy() -> f64 {
    (DIM as f64).ln()
}

/// The one f64 → wad conversion. Negative inputs clamp to 0.
pub fn to_wad(x: f64) -> u128 {
    (x.max(0.0) * WAD).round() as u128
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
    EntropyReport {
        entropy,
        shannon,
        coherence_gap,
        entropy_wad: to_wad(entropy),
        relative_ent_wad: to_wad(coherence_gap),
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
        assert_eq!(to_wad(max_entropy()), 1_386_294_361_119_890_688);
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

        let pure = gibbs_state(&diag_hamiltonian([0.0, 50.0, 50.0, 50.0]), 10.0).unwrap();
        let mut p3 = Mat4::zeros();
        p3[(3, 3)] = C64::new(1.0, 0.0);
        assert_eq!(
            luders_collapse(&pure, &p3),
            Err(DensityError::ZeroProbability)
        );
    }
}
