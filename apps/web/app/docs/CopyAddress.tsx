"use client";

import { useState } from "react";
import styles from "./Docs.module.css";

export function CopyAddress({ name, address }: { name: string; address: string }) {
  const [label, setLabel] = useState("Copy");
  return (
    <button
      type="button"
      className={styles.copy}
      aria-label={`Copy ${name} address`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(address);
          setLabel("Copied");
        } catch {
          setLabel("Select address to copy");
        }
        window.setTimeout(() => setLabel("Copy"), 2400);
      }}
    >
      <span aria-live="polite">{label}</span>
    </button>
  );
}
