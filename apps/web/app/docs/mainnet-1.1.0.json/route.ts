import { ethereum } from "@/lib/mainnet";

export function GET() {
  if (!ethereum || ethereum.rehearsal) return new Response(null, { status: 404 });
  return Response.json(ethereum);
}
