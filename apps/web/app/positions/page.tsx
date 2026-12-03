import { redirect } from "next/navigation";

// Positions is now Yours (design pass decision 4).
export default function Page() {
  redirect("/yours");
}
