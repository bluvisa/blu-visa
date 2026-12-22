import { redirect } from "next/navigation";

import { requireServiceManager } from "@/lib/services/guard";

export const metadata = {
  title: "Add New Route | Blu Visa",
};

export const instant = false;

// Services are created from a route (Route Workspace or Add New Route) so the
// route identity and initial requirement working copy are created together.
export default async function NewServicePage() {
  await requireServiceManager();
  redirect("/routes/new");
}
