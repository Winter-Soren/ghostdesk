//! Release-mode timings for the README tracker: `cargo run --release -p quantum-core --example bench`
use quantum_core::{density, keccak256, mps, photon, wots};
use std::hint::black_box;
use std::time::Instant;

fn time<T>(label: &str, unit: &str, iters: u32, mut f: impl FnMut() -> T) {
    let start = Instant::now();
    for _ in 0..iters {
        black_box(f());
    }
    let per = start.elapsed().as_secs_f64() / f64::from(iters);
    let (v, u) = if unit == "ms" {
        (per * 1e3, "ms")
    } else {
        (per * 1e6, "µs")
    };
    println!("{label:<42} {v:>10.2} {u}  (n={iters})");
}

fn main() {
    let h = density::Mat4::from_fn(|i, j| {
        let (a, b) = (i as f64, j as f64);
        density::C64::new((a + b).cos(), if i == j { 0.0 } else { (a - b) * 0.3 })
    });
    let rho = density::gibbs_state(&h, 1.0).unwrap();
    let mut p = density::Mat4::zeros();
    p[(0, 0)] = density::C64::new(1.0, 0.0);
    p[(1, 1)] = density::C64::new(1.0, 0.0);
    let mut corr = [[0.0; 4]; 4];
    let mut phase = [[0.0; 4]; 4];
    for i in 0..4 {
        for j in i + 1..4 {
            corr[i][j] = 0.3;
            phase[i][j] = 0.2;
        }
    }
    let market = density::MarketState {
        pool_imbalances: [0.3, 0.1, 0.05, 0.2],
        order_flow_corr: corr,
        order_flow_phase: phase,
        liquidity_temp_b: 1.0,
    };
    time(
        "density: market H → ρ + S + D + hook fees",
        "µs",
        20_000,
        || density::analyze(&density::market_state(&market).unwrap()),
    );
    time(
        "density: gibbs + S(ρ) + H_Sh + D(ρ‖ρ_diag)",
        "µs",
        20_000,
        || density::analyze(&density::gibbs_state(&h, 1.0).unwrap()),
    );
    time("density: Lüders query (ΔS + SLA)", "µs", 20_000, || {
        density::luders_query(&rho, &p).unwrap()
    });
    time(
        "mps: 2-site χ=4 forward + commitment",
        "µs",
        20_000,
        || mps::mps_risk([0.4, 0.3, 1.0, 0.2]).unwrap(),
    );

    let frame: Vec<u8> = (0..32 * 32u32)
        .map(|i| keccak256(&[&i.to_be_bytes()])[0])
        .collect();
    time(
        "photon: 32×32 frame → Toeplitz masterSeed",
        "µs",
        20_000,
        || photon::extract_seed(&frame).unwrap(),
    );
    let lab = photon::lab_cmos_frames();
    time(
        "photon: 30 frames → temporal Fano + seed",
        "µs",
        2_000,
        || photon::extract_seed(&lab).unwrap(),
    );

    let seed = keccak256(&[b"bench"]);
    let policies = vec![
        wots::LeafPolicy {
            max_spend_usdc: 1,
            allowed_target: [0; 20],
            expiry: 1
        };
        wots::LEAVES
    ];
    time("wots+: build 64-leaf vault", "ms", 20, || {
        wots::WotsVault::build(&seed, 1, &policies).unwrap()
    });
    let vault = wots::WotsVault::build(&seed, 1, &policies).unwrap();
    let msg = keccak256(&[b"msg"]);
    let sig = vault.sign(5, &msg).unwrap();
    time("wots+: sign one leaf (+proof)", "ms", 200, || {
        vault.sign(5, &msg).unwrap()
    });
    time("wots+: verify (sig + 6-sibling proof)", "ms", 200, || {
        wots::verify(&vault.root(), 1, 5, &policies[5], &msg, &sig)
    });
}
