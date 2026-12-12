import { decodePaymentSignatureHeader } from "@x402/core/http";
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";

/** The wallet that signed this x402 payment, and the EIP-3009 nonce that identifies it on chain. */
export function signedBy(header: string | undefined): { payer: Address | null; nonce: Hex | null } {
  if (!header) return { payer: null, nonce: null };
  try {
    const p = decodePaymentSignatureHeader(header) as { payload?: { authorization?: { from?: string; nonce?: string } } };
    const a = p.payload?.authorization;
    return {
      payer: a?.from && isAddress(a.from) ? getAddress(a.from) : null,
      nonce: a?.nonce && isHex(a.nonce) && a.nonce.length === 66 ? (a.nonce as Hex) : null,
    };
  } catch {
    return { payer: null, nonce: null };
  }
}
