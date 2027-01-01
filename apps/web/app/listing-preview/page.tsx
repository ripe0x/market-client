import { notFound } from "next/navigation";
import Listing from "./Listing";

export const metadata = { title: "Market listing preview", robots: { index: false } };

export default function Page() {
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_LISTING_PREVIEW !== "1") notFound();
  return <Listing />;
}
