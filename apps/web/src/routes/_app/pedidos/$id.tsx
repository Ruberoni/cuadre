import { SALES_ORDER_ROLES } from "@cuadre/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useDeleteSalesOrder, useSalesOrder, useUpdateSalesOrder } from "@/api/sales-orders";
import { usePageTitle, useSignedInUser } from "@/components/app-layout";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SalesOrderEditor } from "@/features/sales/sales-order-editor";
import { defaultSalesOrdersSearch } from "@/features/sales/search";
import { salesOrdersMessages } from "@/messages";

export const Route = createFileRoute("/_app/pedidos/$id")({
  component: SalesOrderDetailPage,
});

function SalesOrderDetailPage() {
  usePageTitle(salesOrdersMessages.detailPageTitle);
  const { id } = Route.useParams();
  const role = useSignedInUser().role;
  const canRead = SALES_ORDER_ROLES.read.includes(role);

  const orderQuery = useSalesOrder(id, canRead);
  const updateOrder = useUpdateSalesOrder(id);
  const deleteOrder = useDeleteSalesOrder();

  if (!canRead) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {salesOrdersMessages.errors.FORBIDDEN_READ}
        </Alert>
      </div>
    );
  }

  if (orderQuery.isPending) {
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Skeleton className="h-9 w-96" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (orderQuery.isError) {
    return (
      <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-4">
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{salesOrdersMessages.detailLoadError}</span>
          <Button variant="outline" onClick={() => void orderQuery.refetch()}>
            {salesOrdersMessages.retry}
          </Button>
        </Alert>
        <div>
          <Button asChild variant="outline">
            <Link to="/pedidos" search={defaultSalesOrdersSearch}>
              {salesOrdersMessages.form.back}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SalesOrderEditor
      key={orderQuery.data.id}
      initialOrder={orderQuery.data}
      isSaving={updateOrder.isPending}
      isDeleting={deleteOrder.isPending}
      onSave={(body) => updateOrder.mutateAsync(body)}
      onDelete={() => deleteOrder.mutateAsync(id)}
    />
  );
}
