import Link from "next/link";
import { notFound } from "next/navigation";
import { DOCS } from "../pages";
import styles from "../Docs.module.css";

type Params = { params: Promise<{ slug?: string[] }> };

const find = async ({ params }: Params) => {
  const slug = (await params).slug?.join("/") ?? "";
  const i = DOCS.findIndex((d) => d.slug === slug);
  const doc = DOCS[i];
  if (!doc) notFound();
  return { i, doc };
};
const href = (slug: string) => (slug ? `/docs/${slug}` : "/docs");

export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug ? d.slug.split("/") : [] }));
}

export async function generateMetadata(p: Params) {
  return { title: `${(await find(p)).doc.title} · Market docs` };
}

export default async function Page(p: Params) {
  const { i, doc } = await find(p);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];
  return (
    <>
      <article className={styles.article}>
        <div className={styles.crumb}>{doc.group}</div>
        <h1 className={styles.title}>{doc.title}</h1>
        <div className={styles.lead}>{doc.lead}</div>
        {doc.sections.map((s) => (
          <section key={s.id} id={s.id} className={styles.section}>
            <h2>
              <a href={`#${s.id}`}>{s.title}</a>
            </h2>
            {s.body}
          </section>
        ))}
        <nav className={styles.pager} aria-label="Pages">
          {prev && (
            <Link href={href(prev.slug)}>
              <span>Previous</span>
              {prev.title}
            </Link>
          )}
          {next && (
            <Link href={href(next.slug)} className={styles.next}>
              <span>Next</span>
              {next.title}
            </Link>
          )}
        </nav>
      </article>
      <aside className={styles.toc} aria-label="On this page">
        <div className={styles.crumb}>On this page</div>
        {doc.sections.map((s) => (
          <a key={s.id} href={`#${s.id}`}>
            {s.title}
          </a>
        ))}
      </aside>
    </>
  );
}
