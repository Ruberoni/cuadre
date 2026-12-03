import { RECEIPT_ROLES, type ReceiptSummary } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { useReceipts } from "@/api/receipts";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { type Column, DataTable, Pager } from "@/components/data-table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatMoney } from "@/lib/format";
import { pagedSearchSchema } from "@/lib/search";
import { documentStatusLabels, receiptsMessages } from "@/messages";

export const Route = createFileRoute("/_app/cobros/")({
  validateSearch: pagedSearchSchema,
  component: ReceiptsListPage,
});

function ReceiptsListPage() {
  usePageTitle(receiptsMessages.pageTitle);
  const role = useSignedInUser().role;
  const canRead = RECEIPT_ROLES.read.includes(role);
  const canWrite = RECEIPT_ROLES.write.includes(role);
  const { page } = Route.useSearch();
  const navigate = Route.useNavigate();

  const receipts = useReceipts({ page }, canRead);
  const data = receipts.data;
  const settled = data !== undefined && !receipts.isPlaceholderData;
  const lastPage = data === undefined ? 1 : Math.max(1, Math.ceil(data.total / data.pageSize));

  useEffect(() => {
    if (settled && data.total > 0 && page > lastPage) {
      void navigate({ search: { page: lastPage }, replace: true });
    }
  }, [settled, data, page, lastPage, navigate]);

  const columns: readonly Column<ReceiptSummary>[] = useMemo(
    () => [
      {
        id: "documentDate",
        header: receiptsMessages.columns.documentDate,
        cell: (receipt) => (
          <Link
            to="/cobros/$id"
            params={{ id: receipt.id }}
            className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
          >
            {formatDate(receipt.documentDate)}
          </Link>
        ),
      },
      {
        id: "invoiceNumber",
        header: receiptsMessages.columns.invoiceNumber,
        cell: (receipt) => (
          <Link
            to="/facturas/$id"
            params={{ id: receipt.invoiceId }}
            className="inline-flex min-h-(--target-min) items-center hover:underline tabular-nums"
          >
            {receipt.invoiceNumber ?? receiptsMessages.emptyCell}
          </Link>
        ),
      },
      {
        id: "customer",
        header: receiptsMessages.columns.customer,
        cell: (receipt) => (
          <span className="block max-w-64 truncate" title={receipt.customer.name}>
            {receipt.customer.name}
          </span>
        ),
      },
      {
        id: "currency",
        header: receiptsMessages.columns.currency,
        cell: (receipt) => receipt.currency,
      },
      {
        id: "amount",
        header: receiptsMessages.columns.amount,
        align: "right",
        cell: (receipt) => formatMoney(receipt.amount.minorUnits, receipt.amount.currency),
      },
      {
        id: "igtf",
        header: receiptsMessages.columns.igtf,
        align: "right",
        cell: (receipt) =>
          receipt.igtf === null
            ? receiptsMessages.emptyCell
            : formatMoney(receipt.igtf.minorUnits, receipt.igtf.currency),
      },
      {
        id: "totalPaid",
        header: receiptsMessages.columns.totalPaid,
        align: "right",
        cell: (receipt) =>
          receipt.totalPaid === null
            ? receiptsMessages.emptyCell
            : formatMoney(receipt.totalPaid.minorUnits, receipt.totalPaid.currency),
      },
      {
        id: "status",
        header: receiptsMessages.columns.status,
        cell: (receipt) => (
          <Badge variant={receipt.status === "ISSUED" ? "success" : "secondary"}>
            {documentStatusLabels[receipt.status]}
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
          {receiptsMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  const noReceiptsAtAll = settled && data.total === 0;

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
      {noReceiptsAtAll ? (
        <div className="flex flex-col items-center gap-2 rounded-md border border-border px-6 py-12 text-center">
          <p className="text-section-title">{receiptsMessages.empty.title}</p>
          <p className="text-body text-muted-foreground">
            {canWrite
              ? receiptsMessages.empty.description
              : receiptsMessages.empty.readOnlyDescription}
          </p>
          {canWrite ? (
            <div className="pt-2">
              <Button asChild>
                <Link to="/cobros/nuevo" search={{}}>
                  {receiptsMessages.newReceipt}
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
                <Link to="/cobros/nuevo" search={{}}>
                  {receiptsMessages.newReceipt}
                </Link>
              </Button>
            </div>
          ) : null}

          {receipts.isError && data === undefined ? (
            <Alert variant="destructive" className="flex items-center justify-between gap-4">
              <span>{receiptsMessages.loadError}</span>
              <Button
                variant="outline"
                loading={receipts.isFetching}
                onClick={() => void receipts.refetch()}
              >
                {receiptsMessages.retry}
              </Button>
            </Alert>
          ) : (
            <>
              <DataTable
                columns={columns}
                rows={data?.items ?? []}
                rowKey={(receipt) => receipt.id}
                caption={receiptsMessages.tableCaption}
                loading={data === undefined}
                busy={receipts.isFetching}
              />
              {data === undefined ? null : (
                <Pager
                  summary={receiptsMessages.pager(
                    (data.page - 1) * data.pageSize + 1,
                    (data.page - 1) * data.pageSize + data.items.length,
                    data.total,
                  )}
                  previousLabel={receiptsMessages.previousPage}
                  nextLabel={receiptsMessages.nextPage}
                  hasPrevious={data.page > 1}
                  hasNext={data.page * data.pageSize < data.total}
                  busy={receipts.isFetching}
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
