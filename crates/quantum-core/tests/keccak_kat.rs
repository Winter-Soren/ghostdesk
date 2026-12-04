use quantum_core::{keccak256, to_hex};

#[test]
fn keccak256_matches_ethereum_empty_hash() {
    assert_eq!(
        to_hex(&keccak256(&[])),
        "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"
    );
    assert_eq!(keccak256(&[b"ab", b"c"]), keccak256(&[b"abc"]));
}
