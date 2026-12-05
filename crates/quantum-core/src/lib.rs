//! ghost-desk `quantum-core`: pure math, no I/O, no Web3/Hedera/ENS.
//!
//! Every public function takes and returns plain numbers and byte arrays, so the
//! `wasm` bindings (browser and Node, see `src/wasm.rs`) stay thin wrappers.

pub mod backrun;
pub mod density;
pub mod mps;
pub mod photon;
#[cfg(feature = "wasm")]
pub mod wasm;
pub mod wots;

use sha3::{Digest, Keccak256};

/// Keccak-256 over the concatenation of `parts` (Ethereum's `keccak256(abi.encodePacked(...))`).
pub fn keccak256(parts: &[&[u8]]) -> [u8; 32] {
    let mut k = Keccak256::new();
    for p in parts {
        k.update(p);
    }
    k.finalize().into()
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

/// Deterministic, non-cryptographic generators for test inputs and the lab CMOS sample.
pub(crate) mod testutil {
    /// Deterministic PCG-style generator. Never use for keys or seeds.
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
