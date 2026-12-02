"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Button } from "@/components/ui";
import { Empty } from "./states";

/** Full-page state for screens that need a wallet. `to` finishes the sentence "To …". */
export function ConnectWallet({ to }: { to: string }) {
  const { openConnectModal } = useConnectModal();
  return (
    <Empty
      title="Connect your wallet"
      note={`To ${to}.`}
      action={
        <Button variant="secondary" onClick={openConnectModal}>
          Connect
        </Button>
      }
    />
  );
}
