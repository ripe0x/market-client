import type { ReactNode } from "react";

/** Local chains have no explorer, so the text stays plain there. */
export function TxLink({ chainId, hash, children }: { chainId: number; hash: string; children: ReactNode }) {
  if (chainId !== 1 && chainId !== 11155111) return <>{children}</>;
  return <a href={"https://evm.now/tx/" + hash + "?chainId=" + chainId} target="_blank" rel="noopener noreferrer">{children} ↗</a>;
}
