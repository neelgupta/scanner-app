import { redirect } from "next/navigation";

/** The server's home page is the admin panel. */
export default function Home() {
  redirect("/admin");
}
