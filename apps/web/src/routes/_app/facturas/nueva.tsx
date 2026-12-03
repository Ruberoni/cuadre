import { createFileRoute } from "@tanstack/react-router";
import { useCreateInvoice } from "@/api/invoices";
import { usePageTitle } from "@/components/app-layout";
import { InvoiceEditor } from "@/features/sales/invoice-editor";
import { newInvoiceSearchSchema } from "@/features/sales/invoices-search";
import { invoicesMessages } from "@/messages";

export const Route = createFileRoute("/_app/facturas/nueva")({
  validateSearch: newInvoiceSearchSchema,
  component: NewInvoicePage,
});

function NewInvoicePage() {
  usePageTitle(invoicesMessages.newPageTitle);
  const { pedido } = Route.useSearch();
  const createInvoice = useCreateInvoice();

  return (
    <InvoiceEditor
      key={pedido ?? "new"}
      initialSalesOrderId={pedido}
      isSaving={createInvoice.isPending}
      onCreate={(body) => createInvoice.mutateAsync(body)}
    />
  );
}
