import { PAYMENT_ROLES, type PaymentSummary } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { usePayments } from "@/api/payments";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { type Column, DataTable, Pager } from "@/components/data-table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatMoney } from "@/lib/format";
import { pagedSearchSchema } from "@/lib/search";
import { documentStatusLabels, paymentsMessages } from "@/messages";

export const Route = createFileRoute("/_app/pagos/")({
  validateSearch: pagedSearchSchema,
  component: PaymentsListPage,
});

function PaymentsListPage() {
  usePageTitle(paymentsMessages.pageTitle);
  const role = useSignedInUser().role;
  const canRead = PAYMENT_ROLES.read.includes(role);
  const canWrite = PAYMENT_ROLES.write.includes(role);
  const { page } = Route.useSearch();
  const navigate = Route.useNavigate();

  const payments = usePayments({ page }, canRead);
  const data = payments.data;
  const settled = data !== undefined && !payments.isPlaceholderData;
  const lastPage = data === undefined ? 1 : Math.max(1, Math.ceil(data.total / data.pageSize));

  useEffect(() => {
    if (settled && data.total > 0 && page > lastPage) {
      void navigate({ search: { page: lastPage }, replace: true });
    }
  }, [settled, data, page, lastPage, navigate]);

  const columns: readonly Column<PaymentSummary>[] = useMemo(
    () => [
      {
        id: "documentDate",
        header: paymentsMessages.columns.documentDate,
        cell: (payment) => (
          <Link
            to="/pagos/$id"
            params={{ id: payment.id }}
            className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
          >
            {formatDate(payment.documentDate)}
          </Link>
        ),
      },
      {
        id: "supplier",
        header: paymentsMessages.columns.supplier,
        cell: (payment) => (
          <span className="block max-w-64 truncate" title={payment.supplier.name}>
            {payment.supplier.name}
          </span>
        ),
      },
      {
        id: "supplierInvoiceNumber",
        header: paymentsMessages.columns.supplierInvoiceNumber,
        cell: (payment) => (
          <Link
            to="/recepciones-de-mercancia/$id"
            params={{ id: payment.goodsReceiptId }}
            className="inline-flex min-h-(--target-min) items-center hover:underline tabular-nums"
          >
            {payment.supplierInvoiceNumber}
          </Link>
        ),
      },
      {
        id: "currency",
        header: paymentsMessages.columns.currency,
        cell: (payment) => payment.currency,
      },
      {
        id: "amount",
        header: paymentsMessages.columns.amount,
        align: "right",
        cell: (payment) => formatMoney(payment.amount.minorUnits, payment.amount.currency),
      },
      {
        id: "appliedAmount",
        header: paymentsMessages.columns.appliedAmount,
        align: "right",
        cell: (payment) =>
          payment.appliedAmount === null
            ? paymentsMessages.emptyCell
            : formatMoney(payment.appliedAmount.minorUnits, payment.appliedAmount.currency),
      },
      {
        id: "status",
        header: paymentsMessages.columns.status,
        cell: (payment) => (
          <Badge variant={payment.status === "ISSUED" ? "success" : "secondary"}>
            {documentStatusLabels[payment.status]}
          </Badge>
        ),
      },
    ],
    [],
  );

  if (!canRead) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {paymentsMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  const noPaymentsAtAll = settled && data.total === 0;

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
      {noPaymentsAtAll ? (
        <div className="flex flex-col items-center gap-2 rounded-md border border-border px-6 py-12 text-center">
          <p className="text-section-title">{paymentsMessages.empty.title}</p>
          <p className="text-body text-muted-foreground">
            {canWrite
              ? paymentsMessages.empty.description
              : paymentsMessages.empty.readOnlyDescription}
          </p>
          {canWrite ? (
            <div className="pt-2">
              <Button asChild>
                <Link to="/pagos/nuevo" search={{}}>
                  {paymentsMessages.newPayment}
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {canWrite ? (
            <div className="flex justify-end">
              <Button asChild>
                <Link to="/pagos/nuevo" search={{}}>
                  {paymentsMessages.newPayment}
                </Link>
              </Button>
            </div>
          ) : null}

          {payments.isError && data === undefined ? (
            <Alert variant="destructive" className="flex items-center justify-between gap-4">
              <span>{paymentsMessages.loadError}</span>
              <Button
                variant="outline"
                loading={payments.isFetching}
                onClick={() => void payments.refetch()}
              >
                {paymentsMessages.retry}
              </Button>
            </Alert>
          ) : (
            <>
              <DataTable
                columns={columns}
                rows={data?.items ?? []}
                rowKey={(payment) => payment.id}
                caption={paymentsMessages.tableCaption}
                loading={data === undefined}
                busy={payments.isFetching}
              />
              {data === undefined ? null : (
                <Pager
                  summary={paymentsMessages.pager(
                    (data.page - 1) * data.pageSize + 1,
                    (data.page - 1) * data.pageSize + data.items.length,
                    data.total,
                  )}
                  previousLabel={paymentsMessages.previousPage}
                  nextLabel={paymentsMessages.nextPage}
                  hasPrevious={data.page > 1}
                  hasNext={data.page * data.pageSize < data.total}
                  busy={payments.isFetching}
                  onPrevious={() => void navigate({ search: { page: data.page - 1 } })}
                  onNext={() => void navigate({ search: { page: data.page + 1 } })}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
