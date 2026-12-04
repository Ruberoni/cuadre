import { createFileRoute } from "@tanstack/react-router";
import { useCreateReceipt } from "@/api/receipts";
import { usePageTitle } from "@/components/app-layout";
import { ReceiptEditor } from "@/features/billing/receipt-editor";
import { newReceiptSearchSchema } from "@/features/billing/receipts-search";
import { receiptsMessages } from "@/messages";

export const Route = createFileRoute("/_app/cobros/nuevo")({
  validateSearch: newReceiptSearchSchema,
  component: NewReceiptPage,
});

function NewReceiptPage() {
  usePageTitle(receiptsMessages.newPageTitle);
  const { factura } = Route.useSearch();
  const createReceipt = useCreateReceipt();

  return (
    <ReceiptEditor
      key={factura ?? "new"}
      initialInvoiceId={factura}
      isSaving={createReceipt.isPending}
      onCreate={(body) => createReceipt.mutateAsync(body)}
    />
  );
}
