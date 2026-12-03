import { redirect } from "next/navigation";

// A reserved action lives at /o/[address] with every other order.
export default async function Page({ params }: { params: Promise<{ order: string }> }) {
  redirect(`/o/${(await params).order}`);
}
