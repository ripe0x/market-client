import { respond } from "@/server/marketIndex/query";

export function GET(request: Request) {
  return respond(request, true, 11155111);
}
