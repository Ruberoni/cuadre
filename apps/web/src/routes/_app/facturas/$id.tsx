import { INVOICE_ROLES } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ApiFailureError } from "@/api/client";
import { useDeleteInvoice, useInvoice, useIssueInvoice, useUpdateInvoice } from "@/api/invoices";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { InvoiceEditor } from "@/features/sales/invoice-editor";
import { defaultPagedSearch } from "@/lib/search";
import { invoicesMessages } from "@/messages";

export const Route = createFileRoute("/_app/facturas/$id")({
  component: InvoiceDetailPage,
});

function InvoiceDetailPage() {
  usePageTitle(invoicesMessages.detailPageTitle);
  const { id } = Route.useParams();
  const role = useSignedInUser().role;
  const canRead = INVOICE_ROLES.read.includes(role);

  const invoice = useInvoice(id, canRead);
  const updateInvoice = useUpdateInvoice(id);
  const deleteInvoice = useDeleteInvoice();
  const issueInvoice = useIssueInvoice(id);

  if (!canRead) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {invoicesMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  if (invoice.isPending) {
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Skeleton className="h-9 w-96" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (invoice.isError || invoice.data === undefined) {
    const isNotFound =
      invoice.error instanceof ApiFailureError && invoice.error.failure.code === "NOT_FOUND";
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{isNotFound ? invoicesMessages.notFound : invoicesMessages.detailLoadError}</span>
          {isNotFound ? null : (
            <Button
              variant="outline"
              loading={invoice.isFetching}
              onClick={() => void invoice.refetch()}
            >
              {invoicesMessages.retry}
            </Button>
          )}
        </Alert>
        <div>
          <Button asChild variant="outline">
            <Link to="/facturas" search={defaultPagedSearch}>
              {invoicesMessages.form.back}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <InvoiceEditor
      key={invoice.data.id}
      initialInvoice={invoice.data}
      isSaving={updateInvoice.isPending}
      isDeleting={deleteInvoice.isPending}
      isIssuing={issueInvoice.isPending}
      onUpdate={(body) => updateInvoice.mutateAsync(body)}
      onDelete={() => deleteInvoice.mutateAsync(id)}
      onIssue={() => issueInvoice.mutateAsync()}
    />
  );
}
