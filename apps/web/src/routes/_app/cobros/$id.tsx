import { RECEIPT_ROLES } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ApiFailureError } from "@/api/client";
import { useDeleteReceipt, useIssueReceipt, useReceipt, useUpdateReceipt } from "@/api/receipts";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ReceiptEditor } from "@/features/billing/receipt-editor";
import { defaultPagedSearch } from "@/lib/search";
import { receiptsMessages } from "@/messages";

export const Route = createFileRoute("/_app/cobros/$id")({
  component: ReceiptDetailPage,
});

function ReceiptDetailPage() {
  usePageTitle(receiptsMessages.detailPageTitle);
  const { id } = Route.useParams();
  const role = useSignedInUser().role;
  const canRead = RECEIPT_ROLES.read.includes(role);

  const receipt = useReceipt(id, canRead);
  const updateReceipt = useUpdateReceipt(id);
  const deleteReceipt = useDeleteReceipt();
  const issueReceipt = useIssueReceipt(id);

  if (!canRead) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {receiptsMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  if (receipt.isPending) {
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Skeleton className="h-9 w-96" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (receipt.isError || receipt.data === undefined) {
    const isNotFound =
      receipt.error instanceof ApiFailureError && receipt.error.failure.code === "NOT_FOUND";
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{isNotFound ? receiptsMessages.notFound : receiptsMessages.detailLoadError}</span>
          {isNotFound ? null : (
            <Button
              variant="outline"
              loading={receipt.isFetching}
              onClick={() => void receipt.refetch()}
            >
              {receiptsMessages.retry}
            </Button>
          )}
        </Alert>
        <div>
          <Button asChild variant="outline">
            <Link to="/cobros" search={defaultPagedSearch}>
              {receiptsMessages.form.back}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <ReceiptEditor
      key={receipt.data.id}
      initialReceipt={receipt.data}
      isSaving={updateReceipt.isPending}
      isDeleting={deleteReceipt.isPending}
      isIssuing={issueReceipt.isPending}
      onUpdate={(body) => updateReceipt.mutateAsync(body)}
      onDelete={() => deleteReceipt.mutateAsync(id)}
      onIssue={() => issueReceipt.mutateAsync()}
    />
  );
}
