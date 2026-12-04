import { createFileRoute } from "@tanstack/react-router";
import { useCreatePayment } from "@/api/payments";
import { usePageTitle } from "@/components/app-layout";
import { PaymentEditor } from "@/features/billing/payment-editor";
import { newPaymentSearchSchema } from "@/features/billing/payments-search";
import { paymentsMessages } from "@/messages";

export const Route = createFileRoute("/_app/pagos/nuevo")({
  validateSearch: newPaymentSearchSchema,
  component: NewPaymentPage,
});

function NewPaymentPage() {
  usePageTitle(paymentsMessages.newPageTitle);
  const { recepcion } = Route.useSearch();
  const createPayment = useCreatePayment();

  return (
    <PaymentEditor
      key={recepcion ?? "new"}
      initialGoodsReceiptId={recepcion}
      isSaving={createPayment.isPending}
      onCreate={(body) => createPayment.mutateAsync(body)}
    />
  );
}
