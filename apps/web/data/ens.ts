"use client";

import { useQuery } from "@tanstack/react-query";
import { getAddress } from "viem";

// Lookups requested in the same tick go out as one /api/ens request of up to 50 addresses.
let queue = new Map<string, ((name: string | null) => void)[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const batch = queue;
  queue = new Map();
  const keys = [...batch.keys()];
  for (let i = 0; i < keys.length; i += 50) {
    const part = keys.slice(i, i + 50);
    fetch(`/api/ens?${part.map((a) => `a=${a}`).join("&")}`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((names: Record<string, string | null>) => {
        for (const a of part) for (const done of batch.get(a)!) done(names[a] ?? null);
      });
  }
}

function lookup(address: string): Promise<string | null> {
  const a = getAddress(address);
  return new Promise((done) => {
    queue.set(a, [...(queue.get(a) ?? []), done]);
    timer ??= setTimeout(flush, 10);
  });
}

/** The address's primary ENS name, or null; cached for the session. */
export function useEnsName(address: string | undefined | null): string | null {
  return (
    useQuery({
      queryKey: ["ens", address?.toLowerCase()],
      queryFn: () => lookup(address!),
      enabled: !!address,
      staleTime: 3600_000,
      gcTime: 24 * 3600_000,
    }).data ?? null
  );
}
