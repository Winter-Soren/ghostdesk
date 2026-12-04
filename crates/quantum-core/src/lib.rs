//! ghost-desk `quantum-core`: pure math, no I/O, no Web3/Hedera/ENS.
//!
//! Every public function takes and returns plain numbers and byte arrays, so the
//! `wasm-pack` (browser) and `napi-rs` (Node) bindings in M1.5 stay thin wrappers.

pub mod density;
pub mod mps;
pub mod photon;
pub mod wots;

use tiny_keccak::{Hasher, Keccak};

/// Keccak-256 over the concatenation of `parts` (Ethereum's `keccak256(abi.encodePacked(...))`).
pub fn keccak256(parts: &[&[u8]]) -> [u8; 32] {
    let mut k = Keccak::v256();
    for p in parts {
        k.update(p);
    }
    let mut out = [0u8; 32];
    k.finalize(&mut out);
    out
}

/// `0x`-prefixed lowercase hex.
pub fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(2 + bytes.len() * 2);
    s.push_str("0x");
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

#[cfg(test)]
pub(crate) mod testutil {
    /// Deterministic PCG-style generator for reproducible "random" test inputs.
    pub struct Lcg(pub u64);
    impl Lcg {
        pub fn next_u64(&mut self) -> u64 {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            self.0 ^ (self.0 >> 29)
        }
        pub fn unit(&mut self) -> f64 {
            (self.next_u64() >> 11) as f64 / (1u64 << 53) as f64
        }
    }
}
