"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Briefcase,
  Building2,
  Camera,
  Car,
  CreditCard,
  FileCheck,
  FileText,
  Globe,
  GraduationCap,
  HeartPulse,
  Home,
  IdCard,
  Pencil,
  Plane,
  Stamp,
  Users,
  type LucideIcon,
} from "lucide-react";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectNative } from "@/components/ui/select-native";
import {
  createDocumentCategoryAction,
  createDocumentTypeAction,
  setDocumentCategoryActiveAction,
  setDocumentTypeActiveAction,
  updateDocumentCategoryAction,
  updateDocumentTypeAction,
} from "@/lib/services/document-library-actions";
import {
  DOCUMENT_ICON_OPTIONS,
  sortDocumentCategories,
  type DocumentType,
} from "@/lib/services/document-library-rules";
import { formatServiceTimestamp } from "@/lib/services/service-rules";
import type {
  DocumentCategoryRecord,
  DocumentLibraryMutationResult,
  DocumentLibraryState,
  DocumentTypeRecord,
} from "@/lib/services/types";
import { cn } from "@/lib/utils";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

const TEXTAREA_CLASS =
  "min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30";

const ICON_COMPONENTS: Record<string, LucideIcon> = {
  IdCard,
  Camera,
  Plane,
  Building2,
  Banknote,
  Briefcase,
  FileText,
  Home,
  CreditCard,
  Users,
  HeartPulse,
  GraduationCap,
  Car,
  Globe,
  FileCheck,
  Stamp,
};

function DocumentTypeIcon({
  icon,
  className,
}: {
  icon: string | null | undefined;
  className?: string;
}) {
  const Icon = icon ? (ICON_COMPONENTS[icon] ?? FileText) : FileText;
  return <Icon aria-hidden="true" className={className} />;
}

function iconLabel(icon: string | null | undefined): string {
  if (!icon) return "No icon";
  return (
    DOCUMENT_ICON_OPTIONS.find((option) => option.value === icon)?.label ??
    icon
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      data-document-status={isActive ? "active" : "inactive"}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold",
        isActive
          ? "bg-primary/10 text-brand-navy"
          : "bg-muted text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          isActive ? "bg-primary" : "bg-muted-foreground/60",
        )}
      />
      {isActive ? "Active" : "Inactive"}
    </span>
  );
}

function StatusActionButton({
  entityKey,
  isActive,
  label,
  action,
}: {
  entityKey: string;
  isActive: boolean;
  label: string;
  action: (input: { key: string; isActive: boolean }) => Promise<DocumentLibraryMutationResult>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    if (pending) return;
    setPending(true);
    setMessage(null);
    setError(null);
    try {
      const result = await action({ key: entityKey, isActive: !isActive });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(result.message);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-w-[5.5rem] flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => void handleClick()}
        aria-label={`${isActive ? "Deactivate" : "Activate"} ${label}`}
      >
        {pending
          ? isActive
            ? "Deactivating..."
            : "Activating..."
          : isActive
            ? "Deactivate"
            : "Activate"}
      </Button>
      {message ? (
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="max-w-[14rem] text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CategoryForm({
  mode,
  category,
  onCancel,
  onSuccess,
}: {
  mode: "create" | "edit";
  category?: DocumentCategoryRecord;
  onCancel?: () => void;
  onSuccess: () => void;
}) {
  const router = useRouter();
  const [key, setKey] = useState(category?.key ?? "");
  const [nameEn, setNameEn] = useState(category?.nameEn ?? "");
  const [nameAr, setNameAr] = useState(category?.nameAr ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const idPrefix = mode === "create" ? "new-category" : `edit-category-${category?.key ?? "row"}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage(null);
    setError(null);
    setFieldErrors({});
    try {
      const result =
        mode === "create"
          ? await createDocumentCategoryAction({ key, nameEn, nameAr })
          : await updateDocumentCategoryAction({ key, nameEn, nameAr });
      if (!result.ok) {
        setError(result.message);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      setMessage(result.message);
      if (mode === "create") {
        setKey("");
        setNameEn("");
        setNameAr("");
      }
      router.refresh();
      onSuccess();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-key`}>Category key</Label>
          <Input
            id={`${idPrefix}-key`}
            name="key"
            type="text"
            autoComplete="off"
            maxLength={60}
            placeholder="identity_documents"
            value={key}
            disabled={mode === "edit" || pending}
            onChange={(event) => setKey(event.target.value)}
            aria-invalid={Boolean(fieldErrors.key)}
            aria-describedby={
              fieldErrors.key ? `${idPrefix}-key-error` : undefined
            }
          />
          <FieldError id={`${idPrefix}-key-error`} message={fieldErrors.key} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-name-en`}>Name (English)</Label>
          <Input
            id={`${idPrefix}-name-en`}
            name="nameEn"
            type="text"
            autoComplete="off"
            maxLength={150}
            value={nameEn}
            onChange={(event) => setNameEn(event.target.value)}
            aria-invalid={Boolean(fieldErrors.nameEn)}
            aria-describedby={
              fieldErrors.nameEn ? `${idPrefix}-name-en-error` : undefined
            }
          />
          <FieldError
            id={`${idPrefix}-name-en-error`}
            message={fieldErrors.nameEn}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-name-ar`}>Name (Arabic)</Label>
          <Input
            id={`${idPrefix}-name-ar`}
            name="nameAr"
            type="text"
            autoComplete="off"
            maxLength={150}
            dir="rtl"
            lang="ar"
            value={nameAr}
            onChange={(event) => setNameAr(event.target.value)}
            aria-invalid={Boolean(fieldErrors.nameAr)}
            aria-describedby={
              fieldErrors.nameAr ? `${idPrefix}-name-ar-error` : undefined
            }
          />
          <FieldError
            id={`${idPrefix}-name-ar-error`}
            message={fieldErrors.nameAr}
          />
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>
            {mode === "create"
              ? "Could not add category"
              : "Could not update category"}
          </AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {message ? (
        <p role="status" className="text-xs font-medium text-muted-foreground">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {mode === "edit" && onCancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={pending}>
          {pending
            ? mode === "create"
              ? "Adding..."
              : "Saving..."
            : mode === "create"
              ? "Add category"
              : "Save category"}
        </Button>
      </div>
    </form>
  );
}

export function DocumentTypeForm({
  mode,
  documentType,
  categories,
  onCancel,
  onSuccess,
}: {
  mode: "create" | "edit";
  documentType?: DocumentTypeRecord;
  categories: readonly DocumentCategoryRecord[];
  onCancel?: () => void;
  onSuccess: () => void;
}) {
  const router = useRouter();
  const [key, setKey] = useState(documentType?.key ?? "");
  const [nameEn, setNameEn] = useState(documentType?.nameEn ?? "");
  const [nameAr, setNameAr] = useState(documentType?.nameAr ?? "");
  const [categoryKey, setCategoryKey] = useState(
    documentType?.categoryKey ?? "",
  );
  const [descriptionEn, setDescriptionEn] = useState(
    documentType?.descriptionEn ?? "",
  );
  const [descriptionAr, setDescriptionAr] = useState(
    documentType?.descriptionAr ?? "",
  );
  const [icon, setIcon] = useState(documentType?.icon ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const idPrefix =
    mode === "create"
      ? "new-document-type"
      : `edit-document-type-${documentType?.key ?? "row"}`;

  const sortedCategories = sortDocumentCategories(categories);
  const currentCategory = sortedCategories.find(
    (category) => category.key === categoryKey,
  );
  const categoryOptions = sortedCategories.filter(
    (category) =>
      category.isActive ||
      (mode === "edit" && category.key === documentType?.categoryKey),
  );
  const iconOptions = DOCUMENT_ICON_OPTIONS.some(
    (option) => option.value === icon,
  )
    ? DOCUMENT_ICON_OPTIONS
    : icon
      ? [...DOCUMENT_ICON_OPTIONS, { value: icon, label: icon }]
      : DOCUMENT_ICON_OPTIONS;
  const hasActiveCategory = sortedCategories.some(
    (category) => category.isActive,
  );
  const canSubmit = mode === "edit" || hasActiveCategory;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage(null);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        key,
        nameEn,
        nameAr,
        categoryKey,
        descriptionEn,
        descriptionAr,
        icon,
      };
      const result =
        mode === "create"
          ? await createDocumentTypeAction(input)
          : await updateDocumentTypeAction(input);
      if (!result.ok) {
        setError(result.message);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      setMessage(result.message);
      if (mode === "create") {
        setKey("");
        setNameEn("");
        setNameAr("");
        setCategoryKey("");
        setDescriptionEn("");
        setDescriptionAr("");
        setIcon("");
      }
      router.refresh();
      onSuccess();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-key`}>Document type key</Label>
          <Input
            id={`${idPrefix}-key`}
            name="key"
            type="text"
            autoComplete="off"
            maxLength={60}
            placeholder="bank_statement"
            value={key}
            disabled={mode === "edit" || pending}
            onChange={(event) => setKey(event.target.value)}
            aria-invalid={Boolean(fieldErrors.key)}
            aria-describedby={
              fieldErrors.key ? `${idPrefix}-key-error` : undefined
            }
          />
          <FieldError id={`${idPrefix}-key-error`} message={fieldErrors.key} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-category`}>Category</Label>
          <SelectNative
            id={`${idPrefix}-category`}
            name="categoryKey"
            value={categoryKey}
            onChange={(event) => setCategoryKey(event.target.value)}
            aria-invalid={Boolean(fieldErrors.categoryKey)}
            aria-describedby={
              fieldErrors.categoryKey
                ? `${idPrefix}-category-error`
                : undefined
            }
          >
            <option value="">Select document category</option>
            {categoryOptions.map((category) => (
              <option key={category.key} value={category.key}>
                {category.nameEn}
                {category.isActive ? "" : " (Inactive)"}
              </option>
            ))}
            {categoryKey &&
            !currentCategory &&
            mode === "edit" ? (
              <option value={categoryKey}>{categoryKey} (Unknown category)</option>
            ) : null}
          </SelectNative>
          {mode === "edit" && currentCategory && !currentCategory.isActive ? (
            <p className="text-xs text-muted-foreground">
              This category is inactive. The document type can keep its current
              category, but a different category must be active.
            </p>
          ) : null}
          <FieldError
            id={`${idPrefix}-category-error`}
            message={fieldErrors.categoryKey}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-name-en`}>Name (English)</Label>
          <Input
            id={`${idPrefix}-name-en`}
            name="nameEn"
            type="text"
            autoComplete="off"
            maxLength={150}
            value={nameEn}
            onChange={(event) => setNameEn(event.target.value)}
            aria-invalid={Boolean(fieldErrors.nameEn)}
            aria-describedby={
              fieldErrors.nameEn ? `${idPrefix}-name-en-error` : undefined
            }
          />
          <FieldError
            id={`${idPrefix}-name-en-error`}
            message={fieldErrors.nameEn}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-name-ar`}>Name (Arabic)</Label>
          <Input
            id={`${idPrefix}-name-ar`}
            name="nameAr"
            type="text"
            autoComplete="off"
            maxLength={150}
            dir="rtl"
            lang="ar"
            value={nameAr}
            onChange={(event) => setNameAr(event.target.value)}
            aria-invalid={Boolean(fieldErrors.nameAr)}
            aria-describedby={
              fieldErrors.nameAr ? `${idPrefix}-name-ar-error` : undefined
            }
          />
          <FieldError
            id={`${idPrefix}-name-ar-error`}
            message={fieldErrors.nameAr}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-description-en`}>
            Description (English)
          </Label>
          <textarea
            id={`${idPrefix}-description-en`}
            name="descriptionEn"
            value={descriptionEn}
            onChange={(event) => setDescriptionEn(event.target.value)}
            className={TEXTAREA_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-description-ar`}>
            Description (Arabic)
          </Label>
          <textarea
            id={`${idPrefix}-description-ar`}
            name="descriptionAr"
            dir="rtl"
            lang="ar"
            value={descriptionAr}
            onChange={(event) => setDescriptionAr(event.target.value)}
            className={TEXTAREA_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-icon`}>Icon</Label>
          <div className="flex items-center gap-2">
            <SelectNative
              id={`${idPrefix}-icon`}
              name="icon"
              value={icon}
              onChange={(event) => setIcon(event.target.value)}
              aria-invalid={Boolean(fieldErrors.icon)}
              aria-describedby={
                fieldErrors.icon ? `${idPrefix}-icon-error` : undefined
              }
            >
              <option value="">No icon</option>
              {iconOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectNative>
            <span
              data-document-icon-preview
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/30 text-brand-navy"
              title={iconLabel(icon)}
            >
              <DocumentTypeIcon icon={icon} className="size-4" />
            </span>
          </div>
          <FieldError id={`${idPrefix}-icon-error`} message={fieldErrors.icon} />
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>
            {mode === "create"
              ? "Could not add document type"
              : "Could not update document type"}
          </AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {message ? (
        <p role="status" className="text-xs font-medium text-muted-foreground">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {mode === "edit" && onCancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={pending || !canSubmit}>
          {pending
            ? mode === "create"
              ? "Adding..."
              : "Saving..."
            : mode === "create"
              ? "Add document type"
              : "Save document type"}
        </Button>
      </div>
    </form>
  );
}

function UnavailableState({ message }: { message: string }) {
  return (
    <Card className={CARD_CLASS}>
      <CardContent className="pt-4">
        <div
          role="status"
          className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground"
        >
          {message}
        </div>
      </CardContent>
    </Card>
  );
}

function CategoriesSection({
  categories,
  documentTypes,
}: {
  categories: readonly DocumentCategoryRecord[];
  documentTypes: readonly DocumentType[];
}) {
  const sortedCategories = sortDocumentCategories(categories);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const editingCategory =
    editingKey !== null
      ? (sortedCategories.find((category) => category.key === editingKey) ?? null)
      : null;

  return (
    <Card className={CARD_CLASS} data-document-categories="">
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Document Categories
        </CardTitle>
        <CardDescription>
          Categories group document types in the Requirements editor. Categories
          cannot be deleted; deactivate a category only after moving or
          deactivating its active document types.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="rounded-xl border border-border/70 p-3">
          <p className="mb-3 text-sm font-semibold text-brand-navy">
            Add category
          </p>
          <CategoryForm mode="create" onSuccess={() => undefined} />
        </div>

        {editingCategory ? (
          <div
            className="rounded-xl border border-border/70 bg-muted/20 p-3"
            data-edit-category={editingCategory.key}
          >
            <p className="mb-3 text-sm font-semibold text-brand-navy">
              Edit category: {editingCategory.nameEn}
            </p>
            <CategoryForm
              mode="edit"
              category={editingCategory}
              onCancel={() => setEditingKey(null)}
              onSuccess={() => setEditingKey(null)}
            />
          </div>
        ) : null}

        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <caption className="sr-only">Document categories</caption>
            <thead className="bg-muted/40 text-start">
              <tr className="border-b border-border/70">
                {[
                  "Key",
                  "Name (English)",
                  "Name (Arabic)",
                  "Status",
                  "Last Updated",
                  "Actions",
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="px-3 py-2.5 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {sortedCategories.map((category) => (
                <tr
                  key={category.key}
                  data-document-category-key={category.key}
                  data-document-category-active={
                    category.isActive ? "true" : "false"
                  }
                >
                  <td className="px-3 py-3 font-medium text-brand-navy">
                    {category.key}
                  </td>
                  <td className="px-3 py-3 text-foreground">
                    {category.nameEn}
                  </td>
                  <td
                    className="px-3 py-3 text-foreground"
                    dir="rtl"
                    lang="ar"
                  >
                    {category.nameAr ?? "—"}
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge isActive={category.isActive} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground tabular-nums">
                    {category.updatedAt ? (
                      <time dateTime={category.updatedAt}>
                        {formatServiceTimestamp(category.updatedAt)}
                      </time>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingKey(category.key)}
                        aria-label={`Edit category ${category.nameEn}`}
                      >
                        <Pencil aria-hidden="true" />
                        Edit
                      </Button>
                      <StatusActionButton
                        entityKey={category.key}
                        isActive={category.isActive}
                        label={`category ${category.nameEn}`}
                        action={setDocumentCategoryActiveAction}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          {documentTypes.length} document type
          {documentTypes.length === 1 ? "" : "s"} assigned across{" "}
          {sortedCategories.length} categor
          {sortedCategories.length === 1 ? "y" : "ies"}.
        </p>
      </CardContent>
    </Card>
  );
}

function DocumentTypesSection({
  categories,
  documentTypes,
}: {
  categories: readonly DocumentCategoryRecord[];
  documentTypes: readonly DocumentTypeRecord[];
}) {
  const sortedCategories = sortDocumentCategories(categories);
  const categoryByKey = new Map(
    sortedCategories.map((category) => [category.key, category]),
  );
  const categoryOrder = new Map(
    sortedCategories.map((category, index) => [category.key, index]),
  );
  const sortedTypes = [...documentTypes].sort((left, right) => {
    const leftOrder =
      categoryOrder.get(left.categoryKey) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder =
      categoryOrder.get(right.categoryKey) ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return (
      left.nameEn.localeCompare(right.nameEn) ||
      left.key.localeCompare(right.key)
    );
  });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const editingType =
    editingKey !== null
      ? (documentTypes.find((type) => type.key === editingKey) ?? null)
      : null;
  const hasActiveCategory = sortedCategories.some(
    (category) => category.isActive,
  );

  return (
    <Card className={CARD_CLASS} data-document-types="">
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Document Types
        </CardTitle>
        <CardDescription>
          Document types are offered in the Requirements editor grouped by
          category. New types require an active category. Document types cannot
          be deleted; deactivate a type only when no active service&apos;s
          effective requirements reference it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="rounded-xl border border-border/70 p-3">
          <p className="mb-3 text-sm font-semibold text-brand-navy">
            Add document type
          </p>
          {!hasActiveCategory ? (
            <p className="mb-3 text-xs text-muted-foreground">
              No active document categories are available. Reactivate or create
              a category first.
            </p>
          ) : null}
          <DocumentTypeForm
            mode="create"
            categories={sortedCategories}
            onSuccess={() => undefined}
          />
        </div>

        {editingType ? (
          <div
            className="rounded-xl border border-border/70 bg-muted/20 p-3"
            data-edit-document-type={editingType.key}
          >
            <p className="mb-3 text-sm font-semibold text-brand-navy">
              Edit document type: {editingType.nameEn}
            </p>
            <DocumentTypeForm
              mode="edit"
              documentType={editingType}
              categories={sortedCategories}
              onCancel={() => setEditingKey(null)}
              onSuccess={() => setEditingKey(null)}
            />
          </div>
        ) : null}

        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <caption className="sr-only">Document types</caption>
            <thead className="bg-muted/40 text-start">
              <tr className="border-b border-border/70">
                {[
                  "Key",
                  "Name (English)",
                  "Name (Arabic)",
                  "Category",
                  "Icon",
                  "Status",
                  "Last Updated",
                  "Actions",
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="px-3 py-2.5 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {sortedTypes.map((type) => {
                const category = categoryByKey.get(type.categoryKey);
                return (
                  <tr
                    key={type.key}
                    data-document-type-key={type.key}
                    data-document-type-active={type.isActive ? "true" : "false"}
                    data-document-type-category={type.categoryKey}
                  >
                    <td className="px-3 py-3 font-medium text-brand-navy">
                      {type.key}
                    </td>
                    <td className="px-3 py-3 text-foreground">
                      <span className="block">{type.nameEn}</span>
                      {type.descriptionEn ? (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {type.descriptionEn}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-foreground" dir="rtl" lang="ar">
                      <span className="block">{type.nameAr ?? "—"}</span>
                      {type.descriptionAr ? (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {type.descriptionAr}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-foreground">
                      {category?.nameEn ?? type.categoryKey}
                      {category && !category.isActive ? (
                        <span className="ms-1 text-xs text-muted-foreground">
                          (Inactive)
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <DocumentTypeIcon icon={type.icon} className="size-4" />
                        <span className="text-xs text-muted-foreground">
                          {iconLabel(type.icon)}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge isActive={type.isActive} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground tabular-nums">
                      {type.updatedAt ? (
                        <time dateTime={type.updatedAt}>
                          {formatServiceTimestamp(type.updatedAt)}
                        </time>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-start gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingKey(type.key)}
                          aria-label={`Edit document type ${type.nameEn}`}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </Button>
                        <StatusActionButton
                          entityKey={type.key}
                          isActive={type.isActive}
                          label={`document type ${type.nameEn}`}
                          action={setDocumentTypeActiveAction}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export function DocumentLibraryView({
  state,
}: {
  state: DocumentLibraryState;
}) {
  return (
    <div data-document-library-view="" className="flex flex-col gap-6">
      <AdminPageHeader
        title="Document Library"
        description="Manage the document categories and document types used by service requirements."
      />

      {state.status === "ready" ? (
        <>
          <CategoriesSection
            categories={state.categories}
            documentTypes={state.documentTypes}
          />
          <DocumentTypesSection
            categories={state.categories}
            documentTypes={state.documentTypes}
          />
        </>
      ) : (
        <UnavailableState
          message={
            state.status === "forbidden"
              ? "You do not have permission to manage the document library."
              : "The document library is unavailable right now. Please try again later."
          }
        />
      )}
    </div>
  );
}
