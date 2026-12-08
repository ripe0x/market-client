"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { shortAddress } from "@market/protocol";
import { useWaitingCount } from "@/components/views/YoursView";
import chrome from "./Chrome.module.css";
import styles from "./WalletButton.module.css";

// 42px, bg #fff, text #000, mono 500 14px. Disconnected opens the connect modal; wrong network
// opens the chain modal. Connected shows 0x7a…e41 with the waiting count and opens a menu:
// Yours, and Account (the RainbowKit modal: copy, recent transactions, disconnect).
export function WalletButton() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openConnectModal, openChainModal, mounted }) => {
        const connected = mounted && account && chain;
        return (
          <div aria-hidden={!mounted} className={mounted ? styles.wrap : styles.hidden}>
            {!connected ? (
              <button type="button" className={styles.button} onClick={openConnectModal} data-interactive>
                Connect
              </button>
            ) : chain.unsupported ? (
              <button type="button" className={styles.button} onClick={openChainModal} data-interactive>
                Wrong network
              </button>
            ) : (
              <AccountMenu label={shortAddress(account.address, 4, 3)} openAccountModal={openAccountModal} />
            )}
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}

function AccountMenu({ label, openAccountModal }: { label: string; openAccountModal: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const n = useWaitingCount();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const count = n > 0 && <span className={chrome.count} aria-label={`${n} waiting for you`}>{n}</span>;
  return (
    <div ref={ref} className={styles.menuWrap}>
      <button
        type="button"
        className={styles.button}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        data-interactive
      >
        {label}
        {count}
      </button>
      {open && (
        <div role="menu" className={styles.menu}>
          <Link role="menuitem" href="/yours" className={styles.item} onClick={() => setOpen(false)}>
            Yours{count}
          </Link>
          <button
            role="menuitem"
            type="button"
            className={styles.item}
            onClick={() => {
              setOpen(false);
              openAccountModal();
            }}
          >
            Account
          </button>
        </div>
      )}
    </div>
  );
}
