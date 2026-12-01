"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { shortAddress } from "@market/protocol";
import styles from "./WalletButton.module.css";

// 42px, bg #fff, text #000, mono 500 14px. Connected shows 0x7a…e41 and opens the RainbowKit
// account modal (copy, recent transactions, disconnect); disconnected opens the connect modal;
// wrong network opens the chain modal.
export function WalletButton() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openConnectModal, openChainModal, mounted }) => {
        const ready = mounted;
        const connected = ready && account && chain;
        return (
          <div aria-hidden={!ready} className={ready ? undefined : styles.hidden}>
            {!connected ? (
              <button type="button" className={styles.button} onClick={openConnectModal} data-interactive>
                Connect
              </button>
            ) : chain.unsupported ? (
              <button type="button" className={styles.button} onClick={openChainModal} data-interactive>
                Wrong network
              </button>
            ) : (
              <button type="button" className={styles.button} onClick={openAccountModal} data-interactive>
                {shortAddress(account.address, 4, 3)}
              </button>
            )}
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}
