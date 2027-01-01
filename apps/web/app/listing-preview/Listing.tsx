"use client";

import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";
import print from "./print.jpg";
import unit from "./unit.svg";
import s from "./Listing.module.css";

const icons = {
  Action: "M12 3 22 8 12 13 2 8Z M2 12.5l10 5 10-5 M2 17l10 5 10-5",
  Sellers: "M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M1 20a7 6 0 0 1 14 0 M15 4a4 4 0 0 1 0 8 M17 14a7 6 0 0 1 6 6",
  "Highest offer": "M3 13 13 3h8v8L11 21z M17 7h.1",
  Activity: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2",
};

function Section({ name, value, children }: { name: keyof typeof icons; value?: string; children: ReactNode }) {
  return (
    <details open={name === "Action"} className={s.section}>
      <summary>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} /></svg>
        {name}<span>{value}</span>
      </summary>
      <dl>{children}</dl>
    </details>
  );
}

// Sample amounts in ten thousandths of an ETH.
const eth = (n: number) => (n / 10000).toFixed(4).replace(/0+$/, "") + " ETH";

export default function Listing() {
  const [canvas, setCanvas] = useState(false);
  return (
    <main className={s.preview}>
      <header>
        <strong><svg viewBox="0 0 22 22" aria-hidden="true"><path d="M1 1h20v20H1ZM1 21L21 1" /></svg>Market</strong>
        <nav aria-label="Preview listing">
          <button aria-pressed={!canvas} onClick={() => setCanvas(false)}>NFT</button>
          <button aria-pressed={canvas} onClick={() => setCanvas(true)}>Shared canvas</button>
        </nav>
        <span>Preview</span>
      </header>
      <Item key={String(canvas)} canvas={canvas} />
    </main>
  );
}

function Item({ canvas }: { canvas: boolean }) {
  const [count, setCount] = useState(1);
  const [mode, setMode] = useState<"Art" | "Buy" | "Buy and use" | "Make offer">("Art");
  const dialog = useRef<HTMLDialogElement>(null);
  function show(next: typeof mode) {
    setMode(next);
    dialog.current?.showModal();
  }
  const name = canvas ? "Repaint the shared canvas" : "Market Print #3";
  const offer = canvas ? "0.00008 ETH" : "0.015 ETH";
  const price = canvas ? 1 : 200;
  const art = <Image unoptimized src={canvas ? unit : print} alt={canvas ? "Generated Action unit" : name} />;
  return (
    <article>
      <button className={s.art} aria-label="Enlarge artwork" onClick={() => show("Art")}>{art}</button>
      <div>
        <span className={s.by}>{canvas ? "Created by 0x51c9…e07B" : "Market Prints"}</span>
        <h1>{name}</h1>
        {canvas && <p>Changes the color of the shared canvas.</p>}
        <div className={s.price}>
          <div>{canvas ? "Price per unit" : "Price"}<strong>{eth(price)}</strong></div>
          {canvas && <div className={s.step}>
            <button aria-label="Decrease quantity" disabled={count === 1} onClick={() => setCount(count - 1)}>−</button>
            <output>{count}</output>
            <button aria-label="Increase quantity" disabled={count === 12} onClick={() => setCount(count + 1)}>+</button>
          </div>}
        </div>
        <div className={s.actions}>
          <button onClick={() => show("Buy")}>{!canvas ? "Buy NFT" : count === 1 ? "Buy unit" : "Buy " + count + " units · " + eth(count)}</button>
          <button onClick={() => show("Make offer")}>Make offer</button>
        </div>
        {canvas && count <= 5 && <button className={s.use} onClick={() => show("Buy and use")}>Buy and use · {eth(count * 6)}</button>}
        <div className={s.ledger}>
          <Section name="Action" value={canvas ? "Contract call" : "NFT transfer"}>
            <dt>Call</dt><dd>
              <details>
                <summary>{canvas ? "paint(color)" : "safeTransferFrom(from, to, tokenId)"}</summary>
                <dl>
                  <dt>Target</dt><dd>{canvas ? "0x7c06…65Ff" : "0x3f1a…9c2E"}</dd>
                  {canvas ? <><dt>color</dt><dd>Number entered at use</dd></> :
                    <><dt>from</dt><dd>Action address</dd><dt>to</dt><dd>Unit holder</dd><dt>tokenId</dt><dd>3</dd></>}
                </dl>
              </details>
            </dd>
            <dt>Supply</dt><dd>{canvas ? "40 units" : "1 unit"}</dd>
            <dt>Use</dt><dd>{canvas ? "Reusable" : "Single use"}</dd>
            {canvas && <>
              <dt>At this price</dt><dd>12 available</dd>
              <dt>Per use</dt><dd>Up to 5 units</dd>
              <dt>Use cost</dt><dd>0.0005 ETH per unit</dd>
            </>}
            <dt>Expiry</dt><dd>{canvas ? "Mar 1, 2027" : "None"}</dd>
            {!canvas && <><dt>Custody</dt><dd>Verified</dd></>}
          </Section>
          {canvas && <Section name="Sellers" value="3">
            <dt>Lowest price</dt><dd>0.0001 ETH</dd><dt>Highest price</dt><dd>0.0004 ETH</dd>
          </Section>}
          <Section name="Highest offer" value={offer}>
            <dt>{canvas ? "Per unit" : "For NFT"}</dt><dd>{offer}</dd>
          </Section>
          <Section name="Activity">
            {canvas ? <><dt>Dec 31</dt><dd>2 bought</dd><dt>Dec 30</dt><dd>1 used</dd><dt>Dec 28</dt><dd>12 listed</dd></> :
              <><dt>Dec 28</dt><dd>Listed by 0x8b2d…41aa</dd></>}
          </Section>
        </div>
      </div>
      <dialog ref={dialog} aria-label={mode} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        {mode === "Art" ? <button onClick={() => dialog.current?.close()}>{art}</button> :
          <form method="dialog">
            <span>{mode} · Preview</span><h2>{name}</h2>
            {mode === "Make offer" ? <label>{canvas ? "ETH per unit" : "ETH"} <input inputMode="decimal" placeholder="0.00" /></label> :
              <dl>
                {canvas && <><dt>Units</dt><dd>{count}</dd></>}
                {mode === "Buy and use" && <><dt>Use cost</dt><dd>{eth(count * 5)}</dd></>}
                <dt>Total</dt><dd>{eth(count * (mode === "Buy and use" ? 6 : price))}</dd>
              </dl>}
            <button>Close</button>
          </form>}
      </dialog>
    </article>
  );
}
