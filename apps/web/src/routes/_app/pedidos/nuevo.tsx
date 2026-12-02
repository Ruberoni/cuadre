import { createFileRoute } from "@tanstack/react-router";
import { useCreateSalesOrder } from "@/api/sales-orders";
import { usePageTitle } from "@/components/app-layout";
import { SalesOrderEditor } from "@/features/sales/sales-order-editor";
import { salesOrdersMessages } from "@/messages";

export const Route = createFileRoute("/_app/pedidos/nuevo")({
  component: NewSalesOrderPage,
});

function NewSalesOrderPage() {
  usePageTitle(salesOrdersMessages.newPageTitle);
  const createOrder = useCreateSalesOrder();

  return (
    <SalesOrderEditor
      isSaving={createOrder.isPending}
      onSave={(body) => createOrder.mutateAsync(body)}
    />
  );
}
