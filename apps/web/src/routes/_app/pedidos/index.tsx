import { SALES_ORDER_ROLES, type SalesOrderSummary } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { useSalesOrders } from "@/api/sales-orders";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { type Column, DataTable, Pager } from "@/components/data-table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { salesOrdersSearchSchema } from "@/features/sales/search";
import { formatDate, formatMoney } from "@/lib/format";
import { documentStatusLabels, salesOrdersMessages } from "@/messages";

export const Route = createFileRoute("/_app/pedidos/")({
  validateSearch: salesOrdersSearchSchema,
  component: SalesOrdersListPage,
});

function SalesOrdersListPage() {
  usePageTitle(salesOrdersMessages.pageTitle);
  const role = useSignedInUser().role;
  const canRead = SALES_ORDER_ROLES.read.includes(role);
  const canWrite = SALES_ORDER_ROLES.write.includes(role);
  const { page } = Route.useSearch();
  const navigate = Route.useNavigate();

  const orders = useSalesOrders({ page }, canRead);
  const data = orders.data;
  const settled = data !== undefined && !orders.isPlaceholderData;
  const lastPage = data === undefined ? 1 : Math.max(1, Math.ceil(data.total / data.pageSize));

  useEffect(() => {
    if (settled && data.total > 0 && page > lastPage) {
      void navigate({ search: { page: lastPage }, replace: true });
    }
  }, [settled, data, page, lastPage, navigate]);

  const columns: readonly Column<SalesOrderSummary>[] = useMemo(
    () => [
      {
        id: "documentDate",
        header: salesOrdersMessages.columns.documentDate,
        cell: (order) => (
          <Link
            to="/pedidos/$id"
            params={{ id: order.id }}
            className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
          >
            {formatDate(order.documentDate)}
          </Link>
        ),
      },
      {
        id: "customer",
        header: salesOrdersMessages.columns.customer,
        cell: (order) => (
          <Link
            to="/pedidos/$id"
            params={{ id: order.id }}
            className="block max-w-96 truncate hover:underline"
            title={order.customer.name}
          >
            {order.customer.name}
          </Link>
        ),
      },
      {
        id: "status",
        header: salesOrdersMessages.columns.status,
        cell: (order) => (
          <Badge variant={order.status === "ISSUED" ? "success" : "secondary"}>
            {documentStatusLabels[order.status]}
          </Badge>
        ),
      },
      {
        id: "total",
        header: salesOrdersMessages.columns.total,
        align: "right",
        cell: (order) => formatMoney(order.totals.total.minorUnits, order.totals.total.currency),
      },
    ],
    [],
  );

  if (!canRead) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {salesOrdersMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  const noOrdersAtAll = settled && data.total === 0;

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
      {noOrdersAtAll ? (
        <div className="flex flex-col items-center gap-2 rounded-md border border-border px-6 py-12 text-center">
          <p className="text-section-title">{salesOrdersMessages.empty.title}</p>
          <p className="text-body text-muted-foreground">
            {canWrite
              ? salesOrdersMessages.empty.description
              : salesOrdersMessages.empty.readOnlyDescription}
          </p>
          {canWrite ? (
            <div className="pt-2">
              <Button asChild>
                <Link to="/pedidos/nuevo">{salesOrdersMessages.newOrder}</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {canWrite ? (
            <div className="flex justify-end">
              <Button asChild>
                <Link to="/pedidos/nuevo">{salesOrdersMessages.newOrder}</Link>
              </Button>
            </div>
          ) : null}

          {orders.isError && data === undefined ? (
            <Alert variant="destructive" className="flex items-center justify-between gap-4">
              <span>{salesOrdersMessages.loadError}</span>
              <Button
                variant="outline"
                loading={orders.isFetching}
                onClick={() => void orders.refetch()}
              >
                {salesOrdersMessages.retry}
              </Button>
            </Alert>
          ) : (
            <>
              <DataTable
                columns={columns}
                rows={data?.items ?? []}
                rowKey={(order) => order.id}
                caption={salesOrdersMessages.tableCaption}
                loading={data === undefined}
                busy={orders.isFetching}
              />
              {data === undefined ? null : (
                <Pager
                  summary={salesOrdersMessages.pager(
                    (data.page - 1) * data.pageSize + 1,
                    (data.page - 1) * data.pageSize + data.items.length,
                    data.total,
                  )}
                  previousLabel={salesOrdersMessages.previousPage}
                  nextLabel={salesOrdersMessages.nextPage}
                  hasPrevious={data.page > 1}
                  hasNext={data.page * data.pageSize < data.total}
                  busy={orders.isFetching}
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
