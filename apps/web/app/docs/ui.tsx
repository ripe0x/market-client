import Link from "next/link";
import styles from "./Docs.module.css";

/** One documentation page: sections become the "On this page" list. */
export type Section = { id: string; title: string; body: React.ReactNode };
export type Doc = { slug: string; title: string; group: string; lead: React.ReactNode; sections: Section[] };

/** Inline code. */
export const C = ({ children }: { children: React.ReactNode }) => <code className={styles.inline}>{children}</code>;

export function Code({ children, lang = "solidity" }: { children: string; lang?: string }) {
  return (
    <figure className={styles.code}>
      <figcaption className={styles.codeLang}>{lang}</figcaption>
      <pre>
        <code>{children.trim()}</code>
      </pre>
    </figure>
  );
}

export function Note({ kind = "info", children }: { kind?: "info" | "warn"; children: React.ReactNode }) {
  return (
    <aside className={`${styles.note} ${kind === "warn" ? styles.warn : ""}`}>
      <span className={styles.noteMark} aria-hidden>
        {kind === "warn" ? "!" : "i"}
      </span>
      <div>{children}</div>
    </aside>
  );
}

export function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A function, event or error entry in a contract reference. */
export function Fn({
  sig,
  who,
  children,
  reverts,
}: {
  sig: string;
  who?: string;
  children: React.ReactNode;
  reverts?: string[];
}) {
  return (
    <div className={styles.fn}>
      <pre className={styles.sig}>
        <code>{sig}</code>
      </pre>
      {who && <div className={styles.who}>{who}</div>}
      <div className={styles.fnBody}>{children}</div>
      {reverts && reverts.length > 0 && (
        <div className={styles.reverts}>
          Reverts: {reverts.map((r, i) => <span key={r}>{i > 0 && ", "}<C>{r}</C></span>)}
        </div>
      )}
    </div>
  );
}

export const A = ({ href, children }: { href: string; children: React.ReactNode }) =>
  process.env.NEXT_PUBLIC_MARKET_V1 === "1" && process.env.NEXT_PUBLIC_DOCS_ONLY === "1" &&
  href.startsWith("/") && !href.startsWith("/docs") ? (
    <strong>{children}</strong>
  ) : href.startsWith("http") ? (
    <a href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>
  ) : (
    <Link href={href}>{children}</Link>
  );
