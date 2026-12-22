import { redirect } from "next/navigation";

import { requireServiceManager } from "@/lib/services/guard";

export const metadata = {
  title: "Edit Service | Blu Visa",
};

export const instant = false;

type EditServicePageProps = {
  params: Promise<{ id: string }>;
};

// Legacy fee-edit route. The service workspace replaces it and keeps the same
// URL pattern at /services/[id].
export default async function EditServicePage({ params }: EditServicePageProps) {
  await requireServiceManager();
  const { id } = await params;
  redirect(`/services/${id}`);
}
