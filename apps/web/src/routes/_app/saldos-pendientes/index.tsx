import {
  PAYMENT_ROLES,
  type PayableBalance,
  RECEIPT_ROLES,
  type ReceivableBalance,
} from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { usePayables, useReceivables } from "@/api/balances";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { BalanceTotals } from "@/components/balance-totals";
import { type Column, DataTable } from "@/components/data-table";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatDate, formatMoney } from "@/lib/format";
import { balancesMessages } from "@/messages";

export const Route = createFileRoute("/_app/saldos-pendientes/")({
  component: OutstandingBalancesPage,
});

function OutstandingBalancesPage() {
  usePageTitle(balancesMessages.pageTitle);
  const role = useSignedInUser().role;
  const canReadReceivables = RECEIPT_ROLES.read.includes(role);
  const canReadPayables = PAYMENT_ROLES.read.includes(role);

  if (!canReadReceivables && !canReadPayables) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {balancesMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-8">
      {canReadReceivables ? <ReceivablesSection /> : null}
      {canReadPayables ? <PayablesSection /> : null}
    </div>
  );
}

function ReceivablesSection() {
  const receivables = useReceivables();
  const data = receivables.data;
  const empty = data !== undefined && data.items.length === 0;

  const columns: readonly Column<ReceivableBalance>[] = useMemo(
    () => [
      {
        id: "invoiceNumber",
        header: balancesMessages.columns.invoiceNumber,
        cell: (row) => (
          <Link
            to="/facturas/$id"
            params={{ id: row.invoiceId }}
            className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
          >
            {row.invoiceNumber}
          </Link>
        ),
      },
      {
        id: "customer",
        header: balancesMessages.columns.customer,
        cell: (row) => (
          <span className="block max-w-80 truncate" title={row.customerName}>
            {row.customerName}
          </span>
        ),
      },
      {
        id: "documentDate",
        header: balancesMessages.columns.documentDate,
        cell: (row) => <span className="tabular-nums">{formatDate(row.documentDate)}</span>,
      },
      {
        id: "currency",
        header: balancesMessages.columns.currency,
        cell: (row) => row.currency,
      },
      {
        id: "total",
        header: balancesMessages.columns.total,
        align: "right",
        cell: (row) => formatMoney(row.total.minorUnits, row.total.currency),
      },
      {
        id: "outstandingBalance",
        header: balancesMessages.columns.outstandingBalance,
        align: "right",
        cell: (row) => (
          <span className="font-semibold">
            {formatMoney(row.outstandingBalance.minorUnits, row.outstandingBalance.currency)}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <section aria-labelledby="balances-receivables" className="flex flex-col gap-3">
      <h2 id="balances-receivables" className="text-section-title">
        {balancesMessages.receivablesTitle}
      </h2>
      {receivables.isError && data === undefined ? (
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{balancesMessages.loadError}</span>
          <Button
            variant="outline"
            loading={receivables.isFetching}
            onClick={() => void receivables.refetch()}
          >
            {balancesMessages.retry}
          </Button>
        </Alert>
      ) : empty ? (
        <EmptySection message={balancesMessages.receivablesEmpty} />
      ) : (
        <>
          <BalanceTotals
            label={balancesMessages.totals.receivables}
            totals={data?.outstandingByCurrency ?? []}
          />
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(row) => row.invoiceId}
            caption={balancesMessages.receivablesCaption}
            loading={data === undefined}
            busy={receivables.isFetching}
          />
        </>
      )}
    </section>
  );
}

function PayablesSection() {
  const payables = usePayables();
  const data = payables.data;
  const empty = data !== undefined && data.items.length === 0;

  const columns: readonly Column<PayableBalance>[] = useMemo(
    () => [
      {
        id: "supplierInvoiceNumber",
        header: balancesMessages.columns.supplierInvoiceNumber,
        cell: (row) => (
          <Link
            to="/recepciones-de-mercancia/$id"
            params={{ id: row.goodsReceiptId }}
            className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
          >
            {row.supplierInvoiceNumber}
          </Link>
        ),
      },
      {
        id: "supplier",
        header: balancesMessages.columns.supplier,
        cell: (row) => (
          <span className="block max-w-80 truncate" title={row.supplierName}>
            {row.supplierName}
          </span>
        ),
      },
      {
        id: "documentDate",
        header: balancesMessages.columns.documentDate,
        cell: (row) => <span className="tabular-nums">{formatDate(row.documentDate)}</span>,
      },
      {
        id: "currency",
        header: balancesMessages.columns.currency,
        cell: (row) => row.currency,
      },
      {
        id: "total",
        header: balancesMessages.columns.total,
        align: "right",
        cell: (row) => formatMoney(row.total.minorUnits, row.total.currency),
      },
      {
        id: "outstandingBalance",
        header: balancesMessages.columns.outstandingBalance,
        align: "right",
        cell: (row) => (
          <span className="font-semibold">
            {formatMoney(row.outstandingBalance.minorUnits, row.outstandingBalance.currency)}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <section aria-labelledby="balances-payables" className="flex flex-col gap-3">
      <h2 id="balances-payables" className="text-section-title">
        {balancesMessages.payablesTitle}
      </h2>
      {payables.isError && data === undefined ? (
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{balancesMessages.loadError}</span>
          <Button
            variant="outline"
            loading={payables.isFetching}
            onClick={() => void payables.refetch()}
          >
            {balancesMessages.retry}
          </Button>
        </Alert>
      ) : empty ? (
        <EmptySection message={balancesMessages.payablesEmpty} />
      ) : (
        <>
          <BalanceTotals
            label={balancesMessages.totals.payables}
            totals={data?.outstandingByCurrency ?? []}
          />
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(row) => row.goodsReceiptId}
            caption={balancesMessages.payablesCaption}
            loading={data === undefined}
            busy={payables.isFetching}
          />
        </>
      )}
    </section>
  );
}

function EmptySection({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-border px-6 py-12 text-center">
      <p className="text-body text-muted-foreground">{message}</p>
    </div>
  );
}
