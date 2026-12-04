import { PAYMENT_ROLES } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ApiFailureError } from "@/api/client";
import { useDeletePayment, useIssuePayment, usePayment, useUpdatePayment } from "@/api/payments";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PaymentEditor } from "@/features/billing/payment-editor";
import { defaultPagedSearch } from "@/lib/search";
import { paymentsMessages } from "@/messages";

export const Route = createFileRoute("/_app/pagos/$id")({
  component: PaymentDetailPage,
});

function PaymentDetailPage() {
  usePageTitle(paymentsMessages.detailPageTitle);
  const { id } = Route.useParams();
  const role = useSignedInUser().role;
  const canRead = PAYMENT_ROLES.read.includes(role);

  const payment = usePayment(id, canRead);
  const updatePayment = useUpdatePayment(id);
  const deletePayment = useDeletePayment();
  const issuePayment = useIssuePayment(id);

  if (!canRead) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {paymentsMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  if (payment.isPending) {
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Skeleton className="h-9 w-96" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (payment.isError || payment.data === undefined) {
    const isNotFound =
      payment.error instanceof ApiFailureError && payment.error.failure.code === "NOT_FOUND";
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{isNotFound ? paymentsMessages.notFound : paymentsMessages.detailLoadError}</span>
          {isNotFound ? null : (
            <Button
              variant="outline"
              loading={payment.isFetching}
              onClick={() => void payment.refetch()}
            >
              {paymentsMessages.retry}
            </Button>
          )}
        </Alert>
        <div>
          <Button asChild variant="outline">
            <Link to="/pagos" search={defaultPagedSearch}>
              {paymentsMessages.form.back}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <PaymentEditor
      key={payment.data.id}
      initialPayment={payment.data}
      isSaving={updatePayment.isPending}
      isDeleting={deletePayment.isPending}
      isIssuing={issuePayment.isPending}
      onUpdate={(body) => updatePayment.mutateAsync(body)}
      onDelete={() => deletePayment.mutateAsync(id)}
      onIssue={() => issuePayment.mutateAsync()}
    />
  );
}
