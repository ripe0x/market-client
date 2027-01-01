import { ethereum } from "@/lib/mainnet";

export function GET() {
  if (!ethereum || ethereum.version !== "1.1.0" || ethereum.rehearsal) return new Response(null, { status: 404 });
  return Response.json(ethereum);
}
