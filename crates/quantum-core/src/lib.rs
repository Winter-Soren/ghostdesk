//! ghost-desk `quantum-core`: pure math, no I/O, no Web3/Hedera/ENS.
//!
//! Every public function takes and returns plain numbers and byte arrays, so the
//! `wasm-pack` (browser) and `napi-rs` (Node) bindings in M1.5 stay thin wrappers.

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
