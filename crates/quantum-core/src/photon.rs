//! CMOS photon shot-noise seed extractor (Photon Genesis).
//!
//! Raw sensor samples → empirical Fano factor (shot noise ⇒ ≈ 1) and a NIST SP 800-90B
//! Most-Common-Value min-entropy estimate → XOR-fold into one 2048-bit block → a
//! 256 × 2048 binary Toeplitz matrix-vector product (mod 2) → a 32-byte `masterSeed`.
//! Fails closed if the block carries less than `MIN_ENTROPY_BITS`.

use crate::keccak256;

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

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PhotonError {
    TooFewSamples { got: usize, need: usize },
    InsufficientEntropy { bits: f64 },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PhotonSeed {
    pub master_seed: [u8; SEED_BYTES],
    pub fano_factor: f64,
    /// MCV min-entropy per 8-bit sample.
    pub min_entropy_per_sample: f64,
    /// Credited min-entropy of the 2048-bit extractor input.
    pub min_entropy_bits: f64,
}

pub fn fano_factor(samples: &[u8]) -> f64 {
    let n = samples.len() as f64;
    let mean = samples.iter().map(|&s| f64::from(s)).sum::<f64>() / n;
    if mean <= 0.0 {
        return 0.0;
    }
    let var = samples
        .iter()
        .map(|&s| (f64::from(s) - mean).powi(2))
        .sum::<f64>()
        / n;
    var / mean
}

/// NIST SP 800-90B §6.3.1 Most Common Value estimate, in bits per sample.
pub fn mcv_min_entropy(samples: &[u8]) -> f64 {
    let mut hist = [0usize; 256];
    samples.iter().for_each(|&s| hist[s as usize] += 1);
    let n = samples.len() as f64;
    let p = *hist.iter().max().unwrap_or(&0) as f64 / n;
    let p_upper = (p + MCV_Z * (p * (1.0 - p) / (n - 1.0)).sqrt()).min(1.0);
    -p_upper.log2()
}

pub fn extract_seed(samples: &[u8]) -> Result<PhotonSeed, PhotonError> {
    if samples.len() < BLOCK_BYTES {
        return Err(PhotonError::TooFewSamples {
            got: samples.len(),
            need: BLOCK_BYTES,
        });
    }
    let h = mcv_min_entropy(samples);
    // Each block byte XORs ≥ 1 independent sample, which never lowers its min-entropy,
    // so we credit only one sample's worth per byte.
    let bits = BLOCK_BYTES as f64 * h;
    if bits.is_nan() || bits < MIN_ENTROPY_BITS {
        return Err(PhotonError::InsufficientEntropy { bits });
    }
    let mut block = [0u8; BLOCK_BYTES];
    for (i, &s) in samples.iter().enumerate() {
        block[i % BLOCK_BYTES] ^= s;
    }
    Ok(PhotonSeed {
        master_seed: toeplitz_extract(&block),
        fano_factor: fano_factor(samples),
        min_entropy_per_sample: h,
        min_entropy_bits: bits,
    })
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
            .map(|i| if i % 3 == 0 { 10 } else { 11 })
            .collect();
        assert!(matches!(
            extract_seed(&two_level),
            Err(PhotonError::InsufficientEntropy { .. })
        ));
        assert_eq!(
            extract_seed(&[1u8; 10]),
            Err(PhotonError::TooFewSamples { got: 10, need: 256 })
        );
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
