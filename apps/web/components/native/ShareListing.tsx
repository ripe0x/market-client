"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { marketPath } from "@/lib/marketRelease";
import { useDeployment } from "./MarketLink";

export function ShareListing({ id }: { id: bigint }) {
  const d = useDeployment();
  const [message, setMessage] = useState("");
  async function share() {
    const url = new URL(marketPath(d, "/action/" + id), window.location.origin).href;
    setMessage("");
    if (navigator.share) {
      try {
        await navigator.share({ url });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied");
    } catch {
      setMessage(url);
    }
  }
  return (
    <>
      <Button variant="secondary" onClick={share}>Share listing</Button>
      {message && <span role="status" style={{ overflowWrap: "anywhere" }}>{message}</span>}
    </>
  );
}
