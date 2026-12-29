import { respond } from "../../query";

export function GET(request: Request) {
  return respond(request, true);
}
