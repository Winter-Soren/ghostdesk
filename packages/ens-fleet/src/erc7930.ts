// ERC-7930 interoperable addresses, the form ENSIP-25 and ENSIP-31 records use for "this contract on that chain".
import { getAddress, type Hex } from "viem";

const VERSION = "0001";
const CHAIN_TYPE_EIP155 = "0000";
const EVM_ADDRESS_BYTES = "14";

/** `0x0001 0000 <chainRefLen> <chainRef> 14 <address>`, chainRef the minimal big-endian chain id. */
export function evmInteropAddress(chainId: number, address: Hex): Hex {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error(`erc7930: bad chain id ${chainId}`);
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = `0${ref}`;
  const refLen = (ref.length / 2).toString(16).padStart(2, "0");
  return `0x${VERSION}${CHAIN_TYPE_EIP155}${refLen}${ref}${EVM_ADDRESS_BYTES}${getAddress(address).slice(2).toLowerCase()}`;
}
