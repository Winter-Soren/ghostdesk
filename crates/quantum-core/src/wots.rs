//! Keccak-256 WOTS+ one-time signatures over a 64-leaf policy-bound Merkle tree.
//!
//! - w = 16, n = 32 bytes, L1 = 64 message digits, L2 = 3 checksum digits, L = 67 chains,
//!   so a signature is 67 × 32 = 2,144 bytes.
//! - Chain step: `keccak256(x ‖ uint32 agentId ‖ uint16 leafIndex ‖ uint8 chainIndex ‖ uint8 step)`.
//! - Leaf: `keccak256(abi.encode(bytes32 wotsPkHash, uint256 agentId, uint256 leafIndex,
//!   uint256 maxSpendUsdc, address allowedTarget, uint256 expiry))`.
//! - Secrets: `leafSeed = keccak256(masterSeed ‖ uint32 agentId ‖ uint16 leafIndex)`,
//!   `sk[c] = keccak256(leafSeed ‖ uint8 c)`.
//! - Parent: `keccak256(min(a, b) ‖ max(a, b))`, OpenZeppelin `MerkleProof` sorted-pair
//!   hashing, so `MerkleProof.verify(proof, root, leaf)` checks a proof with no index bits.
//!
//! Each leaf is one-time: signing two messages with one leaf leaks key material.
//! `QAgentMerkleVault` burns a leaf on first use and freezes on replay.

use crate::keccak256;
use zeroize::Zeroize;

pub const N: usize = 32;
pub const W: u8 = 16;
pub const LOG_W: usize = 4;
pub const L1: usize = 64;
pub const L2: usize = 3;
pub const L: usize = L1 + L2;
pub const SIG_BYTES: usize = L * N;
pub const TREE_HEIGHT: usize = 6;
pub const LEAVES: usize = 1 << TREE_HEIGHT;

pub type Hash = [u8; N];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LeafPolicy {
    pub max_spend_usdc: u128,
    pub allowed_target: [u8; 20],
    pub expiry: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WotsSignature {
    pub signature: Vec<u8>,
    pub proof: [Hash; TREE_HEIGHT],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WotsError {
    WrongPolicyCount(usize),
    LeafOutOfRange(usize),
}

pub fn chain_hash(x: &Hash, agent_id: u32, leaf_index: u16, chain_index: u8, step: u8) -> Hash {
    keccak256(&[
        x,
        &agent_id.to_be_bytes(),
        &leaf_index.to_be_bytes(),
        &[chain_index],
        &[step],
    ])
}

fn chain(
    mut x: Hash,
    from: u8,
    steps: u8,
    agent_id: u32,
    leaf_index: u16,
    chain_index: u8,
) -> Hash {
    for s in from..from + steps {
        x = chain_hash(&x, agent_id, leaf_index, chain_index, s);
    }
    x
}

/// 64 base-16 message digits (high nibble first) followed by 3 checksum digits of Σ(15 − d).
pub fn message_digits(msg: &Hash) -> [u8; L] {
    let mut d = [0u8; L];
    for (i, byte) in msg.iter().enumerate() {
        d[2 * i] = byte >> LOG_W;
        d[2 * i + 1] = byte & 0x0f;
    }
    let checksum: u32 = d[..L1].iter().map(|&x| u32::from(W - 1 - x)).sum();
    for k in 0..L2 {
        d[L1 + k] = ((checksum >> (LOG_W * (L2 - 1 - k))) & 0x0f) as u8;
    }
    d
}

/// Per-leaf secret seed; wiped on drop so no copy outlives the call.
struct LeafSeed(Hash);

impl Drop for LeafSeed {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

impl LeafSeed {
    fn new(master_seed: &Hash, agent_id: u32, leaf_index: u16) -> Self {
        Self(keccak256(&[
            master_seed,
            &agent_id.to_be_bytes(),
            &leaf_index.to_be_bytes(),
        ]))
    }

    fn secret(&self, chain_index: u8) -> Hash {
        keccak256(&[&self.0, &[chain_index]])
    }
}

/// keccak256 of the 67 concatenated chain ends.
pub fn wots_pk_hash(seed: &Hash, agent_id: u32, leaf_index: u16) -> Hash {
    let leaf_seed = LeafSeed::new(seed, agent_id, leaf_index);
    let mut pk = Vec::with_capacity(SIG_BYTES);
    for c in 0..L as u8 {
        let mut sk = leaf_seed.secret(c);
        pk.extend_from_slice(&chain(sk, 0, W - 1, agent_id, leaf_index, c));
        sk.zeroize();
    }
    keccak256(&[&pk])
}

pub fn wots_sign(seed: &Hash, agent_id: u32, leaf_index: u16, msg: &Hash) -> Vec<u8> {
    let leaf_seed = LeafSeed::new(seed, agent_id, leaf_index);
    let mut sig = Vec::with_capacity(SIG_BYTES);
    for (c, &d) in message_digits(msg).iter().enumerate() {
        let c = c as u8;
        let mut sk = leaf_seed.secret(c);
        sig.extend_from_slice(&chain(sk, 0, d, agent_id, leaf_index, c));
        sk.zeroize();
    }
    sig
}

/// Completes each chain from the signature; `None` if the signature has the wrong length.
pub fn wots_pk_hash_from_sig(
    sig: &[u8],
    agent_id: u32,
    leaf_index: u16,
    msg: &Hash,
) -> Option<Hash> {
    if sig.len() != SIG_BYTES {
        return None;
    }
    let mut pk = Vec::with_capacity(SIG_BYTES);
    for (c, (&d, part)) in message_digits(msg)
        .iter()
        .zip(sig.as_chunks::<N>().0)
        .enumerate()
    {
        pk.extend_from_slice(&chain(*part, d, W - 1 - d, agent_id, leaf_index, c as u8));
    }
    Some(keccak256(&[&pk]))
}

fn word(x: u128) -> [u8; 32] {
    let mut w = [0u8; 32];
    w[16..].copy_from_slice(&x.to_be_bytes());
    w
}

pub fn leaf_hash(pk_hash: &Hash, agent_id: u32, leaf_index: u16, policy: &LeafPolicy) -> Hash {
    let mut target = [0u8; 32];
    target[12..].copy_from_slice(&policy.allowed_target);
    keccak256(&[
        pk_hash,
        &word(u128::from(agent_id)),
        &word(u128::from(leaf_index)),
        &word(policy.max_spend_usdc),
        &target,
        &word(u128::from(policy.expiry)),
    ])
}

/// OpenZeppelin `Hashes.commutativeKeccak256`: the smaller hash goes first.
pub fn merkle_parent(a: &Hash, b: &Hash) -> Hash {
    if a <= b {
        keccak256(&[a, b])
    } else {
        keccak256(&[b, a])
    }
}

/// The 64 leaves are independent (≈ 1,072 keccaks each), so native builds spread them over
/// all cores. wasm32 has no `std::thread`, so it stays sequential.
fn leaf_hashes(seed: &Hash, agent_id: u32, policies: &[LeafPolicy]) -> Vec<Hash> {
    let leaf = |i: usize| {
        let idx = i as u16;
        leaf_hash(
            &wots_pk_hash(seed, agent_id, idx),
            agent_id,
            idx,
            &policies[i],
        )
    };
    #[cfg(not(target_arch = "wasm32"))]
    {
        let threads = std::thread::available_parallelism().map_or(1, |n| n.get().min(LEAVES));
        let per = LEAVES.div_ceil(threads);
        let mut out = vec![[0u8; N]; LEAVES];
        // Chunks whose thread the OS refused; filled on this thread instead of panicking.
        let mut unspawned = Vec::new();
        std::thread::scope(|s| {
            for (c, chunk) in out.chunks_mut(per).enumerate() {
                let fill = move || {
                    for (k, h) in chunk.iter_mut().enumerate() {
                        *h = leaf(c * per + k);
                    }
                };
                if std::thread::Builder::new().spawn_scoped(s, fill).is_err() {
                    unspawned.push(c);
                }
            }
        });
        for c in unspawned {
            for (i, h) in out.iter_mut().enumerate().skip(c * per).take(per) {
                *h = leaf(i);
            }
        }
        out
    }
    #[cfg(target_arch = "wasm32")]
    (0..LEAVES).map(leaf).collect()
}

/// A worker's 64-leaf vault. Holds the master seed, so it lives only inside ceo-daemon state
/// and wipes the seed when dropped.
pub struct WotsVault {
    master_seed: Hash,
    agent_id: u32,
    /// layers[0] = leaves, layers[TREE_HEIGHT] = [root]
    layers: Vec<Vec<Hash>>,
}

impl Drop for WotsVault {
    fn drop(&mut self) {
        self.master_seed.zeroize();
    }
}

impl WotsVault {
    pub fn build(
        master_seed: &Hash,
        agent_id: u32,
        policies: &[LeafPolicy],
    ) -> Result<Self, WotsError> {
        if policies.len() != LEAVES {
            return Err(WotsError::WrongPolicyCount(policies.len()));
        }
        let mut layers = vec![leaf_hashes(master_seed, agent_id, policies)];
        while layers.last().is_some_and(|l| l.len() > 1) {
            let next = layers[layers.len() - 1]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|[l, r]| merkle_parent(l, r))
                .collect();
            layers.push(next);
        }
        Ok(Self {
            master_seed: *master_seed,
            agent_id,
            layers,
        })
    }

    pub fn root(&self) -> Hash {
        self.layers[TREE_HEIGHT][0]
    }

    pub fn leaves(&self) -> &[Hash] {
        &self.layers[0]
    }

    pub fn proof(&self, leaf_index: usize) -> Result<[Hash; TREE_HEIGHT], WotsError> {
        if leaf_index >= LEAVES {
            return Err(WotsError::LeafOutOfRange(leaf_index));
        }
        Ok(std::array::from_fn(|level| {
            self.layers[level][(leaf_index >> level) ^ 1]
        }))
    }

    pub fn sign(&self, leaf_index: usize, msg: &Hash) -> Result<WotsSignature, WotsError> {
        let proof = self.proof(leaf_index)?;
        Ok(WotsSignature {
            signature: wots_sign(&self.master_seed, self.agent_id, leaf_index as u16, msg),
            proof,
        })
    }
}

/// What `WotsVerifier.sol` does: rebuild the pk from the signature, bind it to the policy,
/// and fold the proof to the root (`MerkleProof.verify`).
pub fn verify(
    root: &Hash,
    agent_id: u32,
    leaf_index: usize,
    policy: &LeafPolicy,
    msg: &Hash,
    sig: &WotsSignature,
) -> bool {
    if leaf_index >= LEAVES {
        return false;
    }
    let Some(pk_hash) = wots_pk_hash_from_sig(&sig.signature, agent_id, leaf_index as u16, msg)
    else {
        return false;
    };
    let leaf = leaf_hash(&pk_hash, agent_id, leaf_index as u16, policy);
    sig.proof
        .iter()
        .fold(leaf, |node, sibling| merkle_parent(&node, sibling))
        == *root
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::to_hex;
    use serde_json::json;

    const AGENT: u32 = 7;
    const LEAF: usize = 5;

    fn fixture() -> (Hash, Vec<LeafPolicy>, Hash) {
        let seed = keccak256(&[b"ghostdesk:wots-test-vector:v1"]);
        let target: [u8; 20] = keccak256(&[b"ghostdesk:test-target"])[12..]
            .try_into()
            .unwrap();
        let policies = (0..LEAVES)
            .map(|i| LeafPolicy {
                max_spend_usdc: 5_000_000 + i as u128,
                allowed_target: target,
                expiry: 1_900_000_000 + i as u64,
            })
            .collect();
        (seed, policies, keccak256(&[b"ghostdesk:test-intent"]))
    }

    #[test]
    fn params_match_shared_constants() {
        assert_eq!(
            (W, L1, L2, L, SIG_BYTES, TREE_HEIGHT, LEAVES),
            (16, 64, 3, 67, 2144, 6, 64)
        );
    }

    #[test]
    fn checksum_digits_cover_extremes() {
        assert_eq!(message_digits(&[0u8; 32])[L1..], [0x3, 0xc, 0x0]); // 64·15 = 960 = 0x3c0
        assert_eq!(message_digits(&[0xff; 32])[L1..], [0, 0, 0]);
    }

    #[test]
    fn merkle_parent_is_commutative_sorted_pair() {
        let (a, b) = (keccak256(&[b"a"]), keccak256(&[b"b"]));
        let (lo, hi) = if a < b { (a, b) } else { (b, a) };
        assert_eq!(merkle_parent(&a, &b), merkle_parent(&b, &a));
        assert_eq!(merkle_parent(&a, &b), keccak256(&[&lo, &hi]));
    }

    #[test]
    fn wots_sign_verify_roundtrip() {
        let (seed, policies, msg) = fixture();
        let vault = WotsVault::build(&seed, AGENT, &policies).unwrap();
        let sig = vault.sign(LEAF, &msg).unwrap();
        assert_eq!(sig.signature.len(), SIG_BYTES);
        assert!(verify(
            &vault.root(),
            AGENT,
            LEAF,
            &policies[LEAF],
            &msg,
            &sig
        ));

        // Every binding is enforced: message, policy, leaf index, agent, signature bytes.
        assert!(!verify(
            &vault.root(),
            AGENT,
            LEAF,
            &policies[LEAF],
            &[1u8; 32],
            &sig
        ));
        let mut loose = policies[LEAF];
        loose.max_spend_usdc += 1;
        assert!(!verify(&vault.root(), AGENT, LEAF, &loose, &msg, &sig));
        assert!(!verify(
            &vault.root(),
            AGENT,
            LEAF + 1,
            &policies[LEAF + 1],
            &msg,
            &sig
        ));
        assert!(!verify(
            &vault.root(),
            AGENT + 1,
            LEAF,
            &policies[LEAF],
            &msg,
            &sig
        ));
        let mut tampered = sig.clone();
        tampered.signature[100] ^= 1;
        assert!(!verify(
            &vault.root(),
            AGENT,
            LEAF,
            &policies[LEAF],
            &msg,
            &tampered
        ));
        let mut bad_proof = sig.clone();
        bad_proof.proof[TREE_HEIGHT - 1][0] ^= 1;
        assert!(!verify(
            &vault.root(),
            AGENT,
            LEAF,
            &policies[LEAF],
            &msg,
            &bad_proof
        ));
        tampered.signature.truncate(SIG_BYTES - 1);
        assert!(!verify(
            &vault.root(),
            AGENT,
            LEAF,
            &policies[LEAF],
            &msg,
            &tampered
        ));
        assert!(!verify(
            &vault.root(),
            AGENT,
            LEAVES,
            &policies[LEAF],
            &msg,
            &sig
        ));
    }

    #[test]
    fn every_leaf_proof_reaches_the_root() {
        let (seed, policies, msg) = fixture();
        let vault = WotsVault::build(&seed, AGENT, &policies).unwrap();
        for i in [0, 1, 31, 32, 62, 63] {
            assert!(verify(
                &vault.root(),
                AGENT,
                i,
                &policies[i],
                &msg,
                &vault.sign(i, &msg).unwrap()
            ));
        }
        assert_eq!(
            WotsVault::build(&seed, AGENT, &policies[..63]).err(),
            Some(WotsError::WrongPolicyCount(63))
        );
        assert_eq!(
            vault.sign(64, &msg).err(),
            Some(WotsError::LeafOutOfRange(64))
        );
    }

    /// Writes the cross-language fixture that `WotsVerifier.sol` (M2.3) must match byte-for-byte.
    #[test]
    fn writes_wots_test_vector() {
        let (seed, policies, msg) = fixture();
        let vault = WotsVault::build(&seed, AGENT, &policies).unwrap();
        let sig = vault.sign(LEAF, &msg).unwrap();
        assert!(verify(
            &vault.root(),
            AGENT,
            LEAF,
            &policies[LEAF],
            &msg,
            &sig
        ));
        let p = &policies[LEAF];
        let pk_hash = wots_pk_hash(&seed, AGENT, LEAF as u16);
        let chain_in = keccak256(&[b"ghostdesk:chain-input"]);
        // A second, independent leaf: valid execution after leaf 5 is burned, and the
        // fixture for replaying a burned leaf (clone freeze).
        const LEAF1: usize = 1;
        let sig1 = vault.sign(LEAF1, &msg).unwrap();
        assert!(verify(
            &vault.root(),
            AGENT,
            LEAF1,
            &policies[LEAF1],
            &msg,
            &sig1
        ));
        let p1 = &policies[LEAF1];

        let vector = json!({
            "description": "ghost-desk WOTS+ cross-verification vector. Generated by crates/quantum-core `writes_wots_test_vector`; do not edit by hand. Public test seed only.",
            "params": { "w": W, "l1": L1, "l2": L2, "l": L, "n": N, "sigBytes": SIG_BYTES, "treeHeight": TREE_HEIGHT, "leaves": LEAVES },
            "encoding": {
                "chainHash": "keccak256(x || uint32 agentId || uint16 leafIndex || uint8 chainIndex || uint8 step)",
                "messageDigits": "64 nibbles of message (high first) || 3 nibbles of sum(15 - d) (high first)",
                "secrets": "leafSeed = keccak256(masterSeed || uint32 agentId || uint16 leafIndex); sk_c = keccak256(leafSeed || uint8 c)",
                "wotsPkHash": "keccak256(pk_0 || ... || pk_66)",
                "leaf": "keccak256(abi.encode(bytes32 wotsPkHash, uint256 agentId, uint256 leafIndex, uint256 maxSpendUsdc, address allowedTarget, uint256 expiry))",
                "node": "keccak256(min(a, b) || max(a, b)), OpenZeppelin MerkleProof sorted-pair hashing",
                "proof": "siblings from leaf level to just below the root; MerkleProof.verify(proof, root, leaf)"
            },
            "chainHashExample": {
                "input": to_hex(&chain_in), "agentId": AGENT, "leafIndex": LEAF, "chainIndex": 3, "step": 9,
                "output": to_hex(&chain_hash(&chain_in, AGENT, LEAF as u16, 3, 9))
            },
            "masterSeed": to_hex(&seed),
            "agentId": AGENT,
            "root": to_hex(&vault.root()),
            "leafIndex": LEAF,
            "policy": { "maxSpendUsdc": p.max_spend_usdc.to_string(), "allowedTarget": to_hex(&p.allowed_target), "expiry": p.expiry },
            "message": to_hex(&msg),
            "messageDigits": message_digits(&msg).to_vec(),
            "wotsPkHash": to_hex(&pk_hash),
            "leaf": to_hex(&vault.leaves()[LEAF]),
            "signature": to_hex(&sig.signature),
            "proof": sig.proof.iter().map(|h| to_hex(h)).collect::<Vec<_>>(),
            "leaves": vault.leaves().iter().map(|h| to_hex(h)).collect::<Vec<_>>(),
            "sigLeaf1": {
                "leafIndex": LEAF1,
                "policy": { "maxSpendUsdc": p1.max_spend_usdc.to_string(), "allowedTarget": to_hex(&p1.allowed_target), "expiry": p1.expiry },
                "message": to_hex(&msg),
                "wotsPkHash": to_hex(&wots_pk_hash(&seed, AGENT, LEAF1 as u16)),
                "leaf": to_hex(&vault.leaves()[LEAF1]),
                "signature": to_hex(&sig1.signature),
                "proof": sig1.proof.iter().map(|h| to_hex(h)).collect::<Vec<_>>()
            }
        });
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../packages/shared/wots-test-vector.json"
        );
        std::fs::write(path, serde_json::to_string_pretty(&vector).unwrap() + "\n").unwrap();
    }
}
