import { notFound } from "next/navigation";

// Fixed-price purchases are off the site for this release; the views stay in the codebase.
export default function Layout(): never {
  notFound();
}
