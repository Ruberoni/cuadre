import {
  OUTSTANDING_BALANCES_ROLES,
  type OutstandingBalanceItem,
  type OutstandingBalancesResponse,
  PAYABLE_ROLES,
  RECEIVABLE_ROLES,
} from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { z } from "zod";
import { usePayableBalances, useReceivableBalances } from "@/api/outstanding-balances";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { type Column, DataTable } from "@/components/data-table";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatMoney } from "@/lib/format";
import { outstandingBalancesMessages } from "@/messages";

const BalancesViewSchema = z.enum(["por-cobrar", "por-pagar"]);
type BalancesView = z.infer<typeof BalancesViewSchema>;

const outstandingBalancesSearchSchema = z.object({
  vista: BalancesViewSchema.optional().catch(undefined),
});

export const Route = createFileRoute("/_app/saldos-pendientes/")({
  validateSearch: (search: Record<string, unknown>) =>
    outstandingBalancesSearchSchema.parse(search),
  component: OutstandingBalancesPage,
});

function OutstandingBalancesPage() {
  usePageTitle(outstandingBalancesMessages.pageTitle);
  const role = useSignedInUser().role;
  const canReadAny = OUTSTANDING_BALANCES_ROLES.read.includes(role);
  const canReadReceivable = RECEIVABLE_ROLES.read.includes(role);
  const canReadPayable = PAYABLE_ROLES.read.includes(role);
  const { vista } = Route.useSearch();
  const navigate = Route.useNavigate();

  const activeView: BalancesView =
    canReadReceivable && canReadPayable
      ? (vista ?? "por-cobrar")
      : canReadReceivable
        ? "por-cobrar"
        : "por-pagar";

  const receivableQuery = useReceivableBalances(canReadReceivable && activeView === "por-cobrar");
  const payableQuery = usePayableBalances(canReadPayable && activeView === "por-pagar");

  if (!canReadAny) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {outstandingBalancesMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  if (canReadReceivable && canReadPayable) {
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Tabs
          value={activeView}
          onValueChange={(value) => {
            const parsed = BalancesViewSchema.safeParse(value);
            if (!parsed.success) return;
            void navigate({
              search: parsed.data === "por-cobrar" ? {} : { vista: parsed.data },
              replace: true,
            });
          }}
        >
          <TabsList>
            <TabsTrigger value="por-cobrar">
              {outstandingBalancesMessages.tabs.receivable}
            </TabsTrigger>
            <TabsTrigger value="por-pagar">{outstandingBalancesMessages.tabs.payable}</TabsTrigger>
          </TabsList>
          <TabsContent value="por-cobrar">
            <BalanceSection
              kind="receivable"
              data={receivableQuery.data}
              isError={receivableQuery.isError}
              isFetching={receivableQuery.isFetching}
              onRetry={() => void receivableQuery.refetch()}
            />
          </TabsContent>
          <TabsContent value="por-pagar">
            <BalanceSection
              kind="payable"
              data={payableQuery.data}
              isError={payableQuery.isError}
              isFetching={payableQuery.isFetching}
              onRetry={() => void payableQuery.refetch()}
            />
          </TabsContent>
        </Tabs>
      </div>
    );
  }

  const singleKind = canReadReceivable ? "receivable" : "payable";
  const singleQuery = canReadReceivable ? receivableQuery : payableQuery;
  const singleHeading = canReadReceivable
    ? outstandingBalancesMessages.tabs.receivable
    : outstandingBalancesMessages.tabs.payable;

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
      <h2 className="text-section-title">{singleHeading}</h2>
      <BalanceSection
        kind={singleKind}
        data={singleQuery.data}
        isError={singleQuery.isError}
        isFetching={singleQuery.isFetching}
        onRetry={() => void singleQuery.refetch()}
      />
    </div>
  );
}

function BalanceSection({
  kind,
  data,
  isError,
  isFetching,
  onRetry,
}: {
  kind: "receivable" | "payable";
  data: OutstandingBalancesResponse | undefined;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
}) {
  const copy = outstandingBalancesMessages[kind];

  const columns: readonly Column<OutstandingBalanceItem>[] = useMemo(
    () => [
      {
        id: "partner",
        header: copy.columns.partner,
        cell: (item) => (
          <span className="block max-w-64 truncate" title={item.partner.name}>
            {item.partner.name}
          </span>
        ),
      },
      {
        id: "documentNumber",
        header: copy.columns.documentNumber,
        cell: (item) =>
          kind === "receivable" ? (
            <Link
              to="/facturas/$id"
              params={{ id: item.id }}
              className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
            >
              {item.documentNumber}
            </Link>
          ) : (
            <Link
              to="/recepciones-de-mercancia/$id"
              params={{ id: item.id }}
              className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
            >
              {item.documentNumber}
            </Link>
          ),
      },
      {
        id: "documentDate",
        header: copy.columns.documentDate,
        cell: (item) => <span className="tabular-nums">{formatDate(item.documentDate)}</span>,
      },
      {
        id: "currency",
        header: copy.columns.currency,
        cell: (item) => item.currency,
      },
      {
        id: "total",
        header: copy.columns.total,
        align: "right",
        cell: (item) => (
          <span className="tabular-nums">
            {formatMoney(item.total.minorUnits, item.total.currency)}
          </span>
        ),
      },
      {
        id: "outstandingBalance",
        header: copy.columns.outstandingBalance,
        align: "right",
        cell: (item) => (
          <span className="font-medium tabular-nums">
            {formatMoney(item.outstandingBalance.minorUnits, item.outstandingBalance.currency)}
          </span>
        ),
      },
    ],
    [copy, kind],
  );

  if (isError && data === undefined) {
    return (
      <Alert variant="destructive" className="flex items-center justify-between gap-4">
        <span>{copy.loadError}</span>
        <Button variant="outline" loading={isFetching} onClick={onRetry}>
          {outstandingBalancesMessages.retry}
        </Button>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-md border border-border bg-background px-4 py-3">
          <p className="text-caption text-muted-foreground">
            {outstandingBalancesMessages.totals.usd}
          </p>
          {data === undefined ? (
            <Skeleton className="mt-1 h-6 w-28" />
          ) : (
            <p className="mt-1 text-section-title font-semibold tabular-nums">
              {formatMoney(data.totals.usd.minorUnits, "USD")}
            </p>
          )}
        </div>
        <div className="rounded-md border border-border bg-background px-4 py-3">
          <p className="text-caption text-muted-foreground">
            {outstandingBalancesMessages.totals.ves}
          </p>
          {data === undefined ? (
            <Skeleton className="mt-1 h-6 w-28" />
          ) : (
            <p className="mt-1 text-section-title font-semibold tabular-nums">
              {formatMoney(data.totals.ves.minorUnits, "VES")}
            </p>
          )}
        </div>
      </div>

      {data !== undefined && data.items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-md border border-border px-6 py-12 text-center">
          <p className="text-section-title">{copy.empty.title}</p>
          <p className="text-body text-muted-foreground">{copy.empty.description}</p>
        </div>
      ) : (
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(item) => item.id}
          caption={copy.tableCaption}
          loading={data === undefined}
          busy={isFetching}
        />
      )}
    </div>
  );
}
