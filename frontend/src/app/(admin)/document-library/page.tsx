import { DocumentLibraryView } from "@/components/admin/document-library/document-library-view";
import { requireDocumentLibraryManager } from "@/lib/services/guard";
import { loadDocumentLibrary } from "@/lib/services/document-library-data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Document Library | Blu Visa",
};

export const instant = false;

export default async function DocumentLibraryPage() {
  const admin = await requireDocumentLibraryManager();
  const state = await loadDocumentLibrary(admin, createSupabaseAdminClient());

  return <DocumentLibraryView state={state} />;
}
