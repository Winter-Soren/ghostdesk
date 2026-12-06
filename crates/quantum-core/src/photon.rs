//! CMOS photon shot-noise seed extractor (Photon Genesis).
//!
//! Raw sensor samples (one or more 32×32 green-channel frames) → saturation check →
//! empirical Fano factor (shot noise ⇒ ≈ 1) and a NIST SP 800-90B
//! Most-Common-Value min-entropy estimate → XOR-fold into one 2048-bit block → a
//! 256 × 2048 binary Toeplitz matrix-vector product (mod 2) → a 32-byte `masterSeed`.
//! Fails closed if the block carries less than `MIN_ENTROPY_BITS`, or if the raw samples
//! fail the SP 800-90B §4.4 continuous health tests (a stuck or biased sensor).

use crate::keccak256;
use crate::testutil::Lcg;

pub const TOEPLITZ_ROWS: usize = 256;
pub const TOEPLITZ_COLS: usize = 2048;
pub const SEED_BYTES: usize = TOEPLITZ_ROWS / 8;
pub const BLOCK_BYTES: usize = TOEPLITZ_COLS / 8;
/// 256 output bits + 2·64 bits of leftover-hash-lemma security margin.
pub const MIN_ENTROPY_BITS: f64 = 384.0;
/// z-score for the 99% upper confidence bound in the MCV estimator.
const MCV_Z: f64 = 2.576;
/// Public Toeplitz seed: 256 + 2048 − 1 = 2303 bits, expanded from this tag.
const TOEPLITZ_TAG: &[u8] = b"GHOSTDESK_TOEPLITZ_V1";
const TOEPLITZ_SEED_BYTES: usize = (TOEPLITZ_ROWS + TOEPLITZ_COLS).div_ceil(8);
/// SP 800-90B §4.4 health-test false-positive rate α = 2^-20, as −log2 α.
const HEALTH_ALPHA_BITS: f64 = 20.0;
/// §4.4.2 Adaptive Proportion Test window for non-binary samples.
pub const APT_WINDOW: usize = 512;
/// One 32×32 green-channel frame.
pub const FRAME_PIXELS: usize = 32 * 32;
/// Mean brightness outside this range means the sensor is crushed or blown out, where
/// clipping hides the shot noise.
pub const MIN_MEAN_BRIGHTNESS: f64 = 15.0;
pub const MAX_MEAN_BRIGHTNESS: f64 = 240.0;
pub const HISTOGRAM_BINS: usize = 16;
/// Frames in the deterministic lab CMOS fallback (≈ 1 s at 30 fps).
pub const LAB_FRAMES: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PhotonError {
    TooFewSamples {
        got: usize,
        need: usize,
    },
    Saturated {
        mean_brightness: f64,
    },
    InsufficientEntropy {
        bits: f64,
    },
    /// §4.4.1: one value repeated `run` times in a row, at or past `cutoff` (stuck pixel).
    RepetitionCount {
        run: usize,
        cutoff: usize,
    },
    /// §4.4.2: one value filled `count` of a 512-sample window, at or past `cutoff` (bias).
    AdaptiveProportion {
        count: usize,
        cutoff: usize,
    },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PhotonSeed {
    pub master_seed: [u8; SEED_BYTES],
    pub fano_factor: f64,
    /// MCV min-entropy per 8-bit sample.
    pub min_entropy_per_sample: f64,
    /// Credited min-entropy of the 2048-bit extractor input.
    pub min_entropy_bits: f64,
    /// Whole 32×32 frames in the input; 0 for a raw sample buffer.
    pub frame_count: usize,
    pub mean_brightness: f64,
    /// Sample counts per 16-level brightness bin, for the Photon Genesis modal.
    pub histogram: [u32; HISTOGRAM_BINS],
}

/// Σs, exact: u8 sums stay far below 2^53, so `as f64` loses nothing.
fn sum(samples: &[u8]) -> u64 {
    samples.iter().map(|&s| u64::from(s)).sum()
}

/// Spatial σ²/μ (population variance) of one buffer.
pub fn fano_factor(samples: &[u8]) -> f64 {
    let (n, s) = (samples.len() as u64, sum(samples));
    if s == 0 {
        return 0.0;
    }
    let q: u64 = samples.iter().map(|&x| u64::from(x).pow(2)).sum();
    // σ²/μ = (n·Σs² − (Σs)²) / (n·Σs) from exact moments; n·Σs² passes u64 above ~16M samples.
    let (n, s, q) = (u128::from(n), u128::from(s), u128::from(q));
    (n * q - s * s) as f64 / (n * s) as f64
}

/// Mean over pixels of each pixel's temporal σ²/μ across frames: shot noise is Poisson per
/// pixel, so this is ≈ 1 regardless of scene. `None` for fewer than two whole frames.
pub fn temporal_fano_factor(samples: &[u8]) -> Option<f64> {
    let frames = samples.len() / FRAME_PIXELS;
    if frames < 2 || !samples.len().is_multiple_of(FRAME_PIXELS) {
        return None;
    }
    // Frame-major accumulation keeps reads sequential; u64 moments are exact.
    let (mut s, mut q) = ([0u64; FRAME_PIXELS], [0u64; FRAME_PIXELS]);
    for frame in samples.as_chunks::<FRAME_PIXELS>().0 {
        for (px, &v) in frame.iter().enumerate() {
            s[px] += u64::from(v);
            q[px] += u64::from(v).pow(2);
        }
    }
    let n = frames as u64;
    let (total, lit) = s.iter().zip(&q).filter(|&(&s, _)| s > 0).fold(
        (0.0, 0usize),
        // Sample variance over mean: (n·Σv² − (Σv)²) / ((n − 1)·Σv).
        |(total, lit), (&s, &q)| {
            (
                total + (n * q - s * s) as f64 / ((n - 1) * s) as f64,
                lit + 1,
            )
        },
    );
    Some(if lit == 0 { 0.0 } else { total / lit as f64 })
}

/// How many samples take each byte value: one pass feeds the mean, MCV and histogram.
fn byte_counts(samples: &[u8]) -> [usize; 256] {
    let mut counts = [0usize; 256];
    samples.iter().for_each(|&s| counts[usize::from(s)] += 1);
    counts
}

/// NIST SP 800-90B §6.3.1 Most Common Value estimate, in bits per sample, from `byte_counts`.
pub fn mcv_min_entropy(counts: &[usize; 256]) -> f64 {
    let n = counts.iter().sum::<usize>() as f64;
    let p = *counts.iter().max().unwrap_or(&0) as f64 / n;
    let p_upper = (p + MCV_Z * (p * (1.0 - p) / (n - 1.0)).sqrt()).min(1.0);
    -p_upper.log2()
}

/// §4.4.1 cutoff C = 1 + ⌈−log2 α / H⌉ for `h` bits of min-entropy per sample.
fn repetition_cutoff(h: f64) -> usize {
    1 + (HEALTH_ALPHA_BITS / h).ceil() as usize
}

/// §4.4.2 cutoff C = 1 + CRITBINOM(W, 2^−H, 1 − α): the smallest k whose binomial CDF
/// reaches 1 − α, from the pmf recurrence. Needs `h` > 0, which the entropy check ensures.
fn adaptive_proportion_cutoff(h: f64) -> usize {
    let p = (-h).exp2();
    let target = 1.0 - (-HEALTH_ALPHA_BITS).exp2();
    let mut pmf = (1.0 - p).powi(APT_WINDOW as i32);
    let (mut cdf, mut k) = (pmf, 0);
    while cdf < target && k < APT_WINDOW {
        pmf *= (APT_WINDOW - k) as f64 / (k + 1) as f64 * p / (1.0 - p);
        k += 1;
        cdf += pmf;
    }
    1 + k
}

/// §4.4.1 Repetition Count over one noise-source output sequence.
fn repetition_count(seq: impl Iterator<Item = u8>, cutoff: usize) -> Result<(), PhotonError> {
    let (mut prev, mut run) = (None, 0);
    for s in seq {
        run = if prev == Some(s) { run + 1 } else { 1 };
        prev = Some(s);
        if run >= cutoff {
            return Err(PhotonError::RepetitionCount { run, cutoff });
        }
    }
    Ok(())
}

/// SP 800-90B §4.4.1 Repetition Count and §4.4.2 Adaptive Proportion tests, with cutoffs
/// from the MCV estimate `h`. For whole frames the repetition test runs along each pixel's
/// samples over time: that pixel's photon count is the noise source. Neighbouring pixels
/// share values in any real camera (demosaicing and denoising interpolate them), so a run
/// along a row is the image pipeline, not a stuck sensor.
fn health_tests(samples: &[u8], h: f64) -> Result<(), PhotonError> {
    let cutoff = repetition_cutoff(h);
    let frames = samples.len() / FRAME_PIXELS;
    if frames >= 2 && samples.len().is_multiple_of(FRAME_PIXELS) {
        for px in 0..FRAME_PIXELS {
            repetition_count(samples[px..].iter().step_by(FRAME_PIXELS).copied(), cutoff)?;
        }
    } else {
        repetition_count(samples.iter().copied(), cutoff)?;
    }
    let cutoff = adaptive_proportion_cutoff(h);
    for window in samples.as_chunks::<APT_WINDOW>().0 {
        let count = window.iter().filter(|&&s| s == window[0]).count();
        if count >= cutoff {
            return Err(PhotonError::AdaptiveProportion { count, cutoff });
        }
    }
    Ok(())
}

pub fn extract_seed(samples: &[u8]) -> Result<PhotonSeed, PhotonError> {
    if samples.len() < BLOCK_BYTES {
        return Err(PhotonError::TooFewSamples {
            got: samples.len(),
            need: BLOCK_BYTES,
        });
    }
    let counts = byte_counts(samples);
    // u64: wasm32's 32-bit usize would wrap Σ v·count past ~16.8M samples and fake the mean.
    let total: u64 = (0u64..).zip(counts).map(|(v, c)| v * c as u64).sum();
    let mean_brightness = total as f64 / samples.len() as f64;
    if !(MIN_MEAN_BRIGHTNESS..=MAX_MEAN_BRIGHTNESS).contains(&mean_brightness) {
        return Err(PhotonError::Saturated { mean_brightness });
    }
    let h = mcv_min_entropy(&counts);
    // Each block byte XORs ≥ 1 independent sample, which never lowers its min-entropy,
    // so we credit only one sample's worth per byte.
    let bits = BLOCK_BYTES as f64 * h;
    if bits.is_nan() || bits < MIN_ENTROPY_BITS {
        return Err(PhotonError::InsufficientEntropy { bits });
    }
    health_tests(samples, h)?;
    let mut block = [0u8; BLOCK_BYTES];
    for chunk in samples.chunks(BLOCK_BYTES) {
        block.iter_mut().zip(chunk).for_each(|(b, &s)| *b ^= s);
    }
    let bin_width = 256 / HISTOGRAM_BINS;
    let histogram =
        std::array::from_fn(|b| counts[b * bin_width..][..bin_width].iter().sum::<usize>() as u32);
    let frame_count = if samples.len().is_multiple_of(FRAME_PIXELS) {
        samples.len() / FRAME_PIXELS
    } else {
        0
    };
    Ok(PhotonSeed {
        master_seed: toeplitz_extract(&block),
        fano_factor: temporal_fano_factor(samples).unwrap_or_else(|| fano_factor(samples)),
        min_entropy_per_sample: h,
        min_entropy_bits: bits,
        frame_count,
        mean_brightness,
        histogram,
    })
}

/// Deterministic "Use Lab CMOS Sample" input: `LAB_FRAMES` frames of Poisson shot noise
/// (mid exposure, λ = 60 photo-electrons) plus Gaussian read noise (σ = 2 DN). Public and
/// reproducible, so seeds from it are demo-only, never for real funds.
pub fn lab_cmos_frames() -> Vec<u8> {
    const LAMBDA: f64 = 60.0;
    const READ_NOISE: f64 = 2.0;
    let mut rng = Lcg(0x6c61_625f_636d_6f73); // "lab_cmos"
    let floor = (-LAMBDA).exp();
    (0..LAB_FRAMES * FRAME_PIXELS)
        .map(|_| {
            // Knuth Poisson, then Box–Muller read noise.
            let (mut k, mut p) = (0u32, 1.0);
            loop {
                p *= rng.unit();
                if p <= floor {
                    break;
                }
                k += 1;
            }
            let (u1, u2) = (rng.unit().max(f64::MIN_POSITIVE), rng.unit());
            let noise = READ_NOISE * (-2.0 * u1.ln()).sqrt() * (std::f64::consts::TAU * u2).cos();
            (f64::from(k) + noise).round().clamp(0.0, 255.0) as u8
        })
        .collect()
}

fn toeplitz_seed() -> [u8; TOEPLITZ_SEED_BYTES] {
    let mut out = [0u8; TOEPLITZ_SEED_BYTES];
    for (counter, chunk) in out.chunks_mut(32).enumerate() {
        let h = keccak256(&[TOEPLITZ_TAG, &(counter as u32).to_be_bytes()]);
        chunk.copy_from_slice(&h[..chunk.len()]);
    }
    out
}

const X_WORDS: usize = TOEPLITZ_COLS / 64;
const T_WORDS: usize = TOEPLITZ_SEED_BYTES / 8;
const _: () = assert!(T_WORDS * 64 >= TOEPLITZ_ROWS + TOEPLITZ_COLS - 1);

fn be_words<const W: usize>(bytes: &[u8]) -> [u64; W] {
    let (chunks, _) = bytes.as_chunks::<8>();
    std::array::from_fn(|w| u64::from_be_bytes(chunks[w]))
}

/// The public Toeplitz seed as MSB-first u64 words, expanded once per process.
fn toeplitz_words() -> &'static [u64; T_WORDS] {
    static T: std::sync::OnceLock<[u64; T_WORDS]> = std::sync::OnceLock::new();
    T.get_or_init(|| be_words(&toeplitz_seed()))
}

/// y = T·x over GF(2), where T[i][j] = t[i − j + 2047] (constant along diagonals).
///
/// With x reversed (xr[k] = x[2047 − k]), row i is parity(xr AND t[i .. i + 2048]), so each
/// output bit is 32 word ANDs over a bit-shifted window of t instead of 2048 single-bit reads.
pub fn toeplitz_extract(input: &[u8; BLOCK_BYTES]) -> [u8; SEED_BYTES] {
    let t = toeplitz_words();
    let x: [u64; X_WORDS] = be_words(input);
    let xr: [u64; X_WORDS] = std::array::from_fn(|m| x[X_WORDS - 1 - m].reverse_bits());
    let mut out = [0u8; SEED_BYTES];
    for i in 0..TOEPLITZ_ROWS {
        let (base, s) = (i / 64, i % 64);
        let acc = xr.iter().enumerate().fold(0u64, |acc, (m, &xm)| {
            let w = base + m;
            // s = 0 would make `>> 64` overflow, so that case takes the word as is.
            let window = if s == 0 {
                t[w]
            } else {
                (t[w] << s) | (t[w + 1] >> (64 - s))
            };
            acc ^ (xm & window)
        });
        out[i / 8] |= ((acc.count_ones() & 1) as u8) << (7 - i % 8);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::Lcg;

    fn bit(bytes: &[u8], k: usize) -> u8 {
        (bytes[k / 8] >> (7 - k % 8)) & 1
    }

    /// The definition, bit by bit: the reference the word-level version must match.
    fn toeplitz_naive(input: &[u8; BLOCK_BYTES]) -> [u8; SEED_BYTES] {
        let t = toeplitz_seed();
        let mut out = [0u8; SEED_BYTES];
        for i in 0..TOEPLITZ_ROWS {
            let y = (0..TOEPLITZ_COLS)
                .filter(|&j| bit(input, j) == 1)
                .fold(0u8, |acc, j| acc ^ bit(&t, i + TOEPLITZ_COLS - 1 - j));
            out[i / 8] |= y << (7 - i % 8);
        }
        out
    }

    #[test]
    fn word_level_toeplitz_matches_bitwise_definition() {
        let mut rng = Lcg(11);
        for _ in 0..20 {
            let mut x = [0u8; BLOCK_BYTES];
            x.iter_mut().for_each(|b| *b = rng.next_u64() as u8);
            assert_eq!(toeplitz_extract(&x), toeplitz_naive(&x));
        }
        for x in [
            [0xffu8; BLOCK_BYTES],
            [0x80; BLOCK_BYTES],
            [0x01; BLOCK_BYTES],
        ] {
            assert_eq!(toeplitz_extract(&x), toeplitz_naive(&x));
        }
    }

    /// Synthetic shot noise: Poisson(λ) photon counts per pixel (Knuth).
    fn poisson_frame(seed: u64, len: usize, lambda: f64) -> Vec<u8> {
        let mut rng = Lcg(seed);
        let l = (-lambda).exp();
        (0..len)
            .map(|_| {
                let (mut k, mut p) = (0u32, 1.0);
                loop {
                    p *= rng.unit();
                    if p <= l {
                        break;
                    }
                    k += 1;
                }
                k.min(255) as u8
            })
            .collect()
    }

    #[test]
    fn shot_noise_frame_yields_seed_with_fano_near_one() {
        let frame = poisson_frame(7, 32 * 32, 50.0);
        let s = extract_seed(&frame).unwrap();
        assert!(
            (0.8..1.2).contains(&s.fano_factor),
            "fano = {}",
            s.fano_factor
        );
        assert!(s.min_entropy_bits >= MIN_ENTROPY_BITS);
        assert_eq!(s, extract_seed(&frame).unwrap());
        assert_ne!(
            s.master_seed,
            extract_seed(&poisson_frame(8, 32 * 32, 50.0))
                .unwrap()
                .master_seed
        );
    }

    #[test]
    fn fails_closed_on_low_entropy_frames() {
        assert!(matches!(
            extract_seed(&[42u8; 1024]),
            Err(PhotonError::InsufficientEntropy { .. })
        ));
        let two_level: Vec<u8> = (0..1024)
            .map(|i| if i % 3 == 0 { 100 } else { 101 })
            .collect();
        assert!(matches!(
            extract_seed(&two_level),
            Err(PhotonError::InsufficientEntropy { .. })
        ));
        assert_eq!(
            extract_seed(&[1u8; 10]),
            Err(PhotonError::TooFewSamples { got: 10, need: 256 })
        );
        // One sample short of a block fails; exactly one block of shot noise is enough.
        let block = poisson_frame(4, BLOCK_BYTES, 60.0);
        assert_eq!(
            extract_seed(&block[1..]),
            Err(PhotonError::TooFewSamples {
                got: BLOCK_BYTES - 1,
                need: BLOCK_BYTES
            })
        );
        assert!(extract_seed(&block).is_ok());
    }

    #[test]
    fn fails_closed_on_crushed_or_blown_out_exposure() {
        // Noisy but clipped: mean ≈ 5 (crushed) and ≈ 250 (blown out).
        let dark = poisson_frame(3, 2048, 5.0);
        let bright: Vec<u8> = dark.iter().map(|&s| 255 - s).collect();
        for frame in [dark, bright] {
            assert!(matches!(
                extract_seed(&frame),
                Err(PhotonError::Saturated { .. })
            ));
        }
    }

    #[test]
    fn health_test_cutoffs_match_sp800_90b() {
        // §4.4.1 example: H = 2 bits → C = 1 + ⌈20/2⌉ = 11.
        assert_eq!(repetition_cutoff(2.0), 11);
        // §4.4.2 Table 2 (W = 512, α = 2^-20), rechecked with an exact big-int binomial.
        for (h, table) in [(1.0, 311), (2.0, 177), (4.0, 62), (8.0, 13)] {
            assert_eq!(adaptive_proportion_cutoff(h), table, "H = {h}");
        }
    }

    #[test]
    fn health_tests_reject_a_stuck_pixel_run_and_a_biased_window() {
        let frames = lab_cmos_frames();
        let h = mcv_min_entropy(&byte_counts(&frames));
        assert_eq!(health_tests(&frames, h), Ok(()));

        // One pixel stuck at 77 across `cutoff` frames.
        let mut stuck = frames.clone();
        let cutoff = repetition_cutoff(h);
        (0..cutoff).for_each(|f| stuck[f * FRAME_PIXELS + 300] = 77);
        assert!(matches!(
            extract_seed(&stuck),
            Err(PhotonError::RepetitionCount { .. })
        ));

        // Every other sample of one window equals its first: no long run, but far too common.
        let mut biased = frames.clone();
        let first = biased[APT_WINDOW];
        biased[APT_WINDOW..2 * APT_WINDOW]
            .iter_mut()
            .step_by(2)
            .for_each(|s| *s = first);
        assert!(matches!(
            extract_seed(&biased),
            Err(PhotonError::AdaptiveProportion { .. })
        ));
    }

    #[test]
    fn equal_neighbours_in_a_frame_are_not_a_stuck_pixel() {
        // A camera's denoiser flattens runs of equal pixels along a row; over time each
        // pixel still varies, so the repetition test must pass where row order would fail.
        let mut smoothed = lab_cmos_frames();
        let cutoff = repetition_cutoff(mcv_min_entropy(&byte_counts(&smoothed)));
        for frame in smoothed.chunks_mut(FRAME_PIXELS) {
            let v = frame[0];
            frame[..cutoff].fill(v);
        }
        assert_eq!(extract_seed(&smoothed).err(), None);
        // A single frame has no time axis, so it keeps the sensor-order test: a flat row fails.
        let mut one = smoothed[..FRAME_PIXELS].to_vec();
        let v = one[0];
        one[..32].fill(v);
        assert!(matches!(
            extract_seed(&one),
            Err(PhotonError::RepetitionCount { .. }) | Err(PhotonError::InsufficientEntropy { .. })
        ));
    }

    #[test]
    fn lab_cmos_sample_is_shot_noise_limited_and_deterministic() {
        let frames = lab_cmos_frames();
        assert_eq!(frames.len(), LAB_FRAMES * FRAME_PIXELS);
        assert_eq!(frames, lab_cmos_frames());
        let s = extract_seed(&frames).unwrap();
        assert_eq!(s.frame_count, LAB_FRAMES);
        // Var = λ + σ² over mean λ: (60 + 4) / 60 ≈ 1.07.
        assert!(
            (0.95..1.2).contains(&s.fano_factor),
            "fano = {}",
            s.fano_factor
        );
        assert!((55.0..65.0).contains(&s.mean_brightness));
        assert_eq!(s.histogram.iter().sum::<u32>() as usize, frames.len());
        assert!(s.min_entropy_bits >= MIN_ENTROPY_BITS);
    }

    /// The textbook two-pass float definitions the integer-moment versions must match.
    fn fano_reference(v: &[f64], sample_variance: bool) -> Option<f64> {
        let n = v.len() as f64;
        let mean = v.iter().sum::<f64>() / n;
        let dof = if sample_variance { n - 1.0 } else { n };
        (mean > 0.0).then(|| v.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / dof / mean)
    }

    #[test]
    fn integer_moment_fano_matches_two_pass_definition() {
        for frames in [lab_cmos_frames(), poisson_frame(5, 2 * FRAME_PIXELS, 3.0)] {
            let all: Vec<f64> = frames.iter().map(|&s| f64::from(s)).collect();
            let spatial = fano_reference(&all, false).unwrap();
            assert!((fano_factor(&frames) - spatial).abs() < 1e-9 * spatial);
            let per_pixel: Vec<f64> = (0..FRAME_PIXELS)
                .filter_map(|px| {
                    let v: Vec<f64> = all.iter().skip(px).step_by(FRAME_PIXELS).copied().collect();
                    fano_reference(&v, true)
                })
                .collect();
            let temporal = per_pixel.iter().sum::<f64>() / per_pixel.len() as f64;
            assert!((temporal_fano_factor(&frames).unwrap() - temporal).abs() < 1e-9 * temporal);
        }
        assert_eq!(fano_factor(&[0; 8]), 0.0);
        // n·Σs² ≈ 2.6e19 here, past u64: σ²/μ of a 254/255 alternation is 0.25 / 254.5.
        let bright: Vec<u8> = (0..20_000_000).map(|i| 254 + (i % 2) as u8).collect();
        assert!((fano_factor(&bright) - 0.25 / 254.5).abs() < 1e-12);
        assert_eq!(temporal_fano_factor(&[0; 2 * FRAME_PIXELS]), Some(0.0));
    }

    #[test]
    fn temporal_fano_ignores_fixed_pattern_scene_structure() {
        // Each pixel has its own brightness (a scene), plus per-frame Poisson noise:
        // spatial variance is dominated by the scene, temporal stays ≈ 1.
        let mut rng = Lcg(21);
        let scene: Vec<f64> = (0..FRAME_PIXELS)
            .map(|_| 30.0 + rng.unit() * 150.0)
            .collect();
        let frames: Vec<u8> = (0..LAB_FRAMES)
            .flat_map(|f| {
                scene
                    .iter()
                    .enumerate()
                    .map(move |(i, &l)| poisson_frame((f * FRAME_PIXELS + i) as u64, 1, l)[0])
                    .collect::<Vec<_>>()
            })
            .collect();
        let t = temporal_fano_factor(&frames).unwrap();
        assert!((0.8..1.2).contains(&t), "temporal = {t}");
        assert!(fano_factor(&frames) > 10.0);
        assert_eq!(temporal_fano_factor(&frames[..FRAME_PIXELS]), None);
    }

    #[test]
    fn toeplitz_is_linear_over_gf2() {
        let mut rng = Lcg(9);
        let mut a = [0u8; BLOCK_BYTES];
        let mut b = [0u8; BLOCK_BYTES];
        a.iter_mut().for_each(|x| *x = rng.next_u64() as u8);
        b.iter_mut().for_each(|x| *x = rng.next_u64() as u8);
        let ab: [u8; BLOCK_BYTES] = std::array::from_fn(|i| a[i] ^ b[i]);
        let (ta, tb, tab) = (
            toeplitz_extract(&a),
            toeplitz_extract(&b),
            toeplitz_extract(&ab),
        );
        assert_eq!(
            tab,
            std::array::from_fn::<u8, SEED_BYTES, _>(|i| ta[i] ^ tb[i])
        );
        assert_eq!(toeplitz_extract(&[0u8; BLOCK_BYTES]), [0u8; SEED_BYTES]);
    }
}
