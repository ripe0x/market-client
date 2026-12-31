import { respond } from "@/server/marketIndex/query";

export function GET(request: Request) {
  return respond(request, false, 11155111);
}
