import { type GoodsReceipt, PAYMENT_ROLES } from "@cuadre/contracts";
import { Link } from "@tanstack/react-router";
import { usePayments } from "@/api/payments";
import { useSignedInUser } from "@/components/app-layout";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatMoney } from "@/lib/format";
import { documentStatusLabels, paymentsMessages } from "@/messages";

export function GoodsReceiptPaymentsSection({ receipt }: { receipt: GoodsReceipt }) {
  const role = useSignedInUser().role;
  const canRead = PAYMENT_ROLES.read.includes(role);
  const canWrite = PAYMENT_ROLES.write.includes(role);
  const isIssued = receipt.status === "ISSUED";
  const paymentsQuery = usePayments({ page: 1, goodsReceiptId: receipt.id }, canRead && isIssued);

  // `warehouse` can open the goods receipt but has no access to payments (PLAN → Roles).
  if (!canRead || !isIssued) return null;

  const balance = receipt.outstandingBalance;
  const canRecord = canWrite && balance !== null && balance.minorUnits > 0;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-section-title">{paymentsMessages.goodsReceiptSection.heading}</h2>
        {canRecord ? (
          <Button asChild variant="outline">
            <Link to="/pagos/nuevo" search={{ recepcion: receipt.id }}>
              {paymentsMessages.recordPaymentAction}
            </Link>
          </Button>
        ) : null}
      </div>

      {paymentsQuery.isError ? (
        <Alert variant="destructive" className="block">
          {paymentsMessages.goodsReceiptSection.loadError}
        </Alert>
      ) : paymentsQuery.data !== undefined && paymentsQuery.data.items.length === 0 ? (
        <p className="text-body text-muted-foreground">
          {paymentsMessages.goodsReceiptSection.empty}
        </p>
      ) : paymentsQuery.data !== undefined ? (
        <div className="overflow-hidden rounded-md border border-border">
          <Table>
            <caption className="sr-only">
              {paymentsMessages.goodsReceiptSection.tableCaption}
            </caption>
            <TableHeader>
              <TableRow className="hover:bg-muted">
                <TableHead>{paymentsMessages.columns.documentDate}</TableHead>
                <TableHead>{paymentsMessages.columns.currency}</TableHead>
                <TableHead className="text-right">{paymentsMessages.columns.amount}</TableHead>
                <TableHead className="text-right">
                  {paymentsMessages.columns.appliedAmount}
                </TableHead>
                <TableHead>{paymentsMessages.columns.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paymentsQuery.data.items.map((payment) => (
                <TableRow key={payment.id}>
                  <TableCell>
                    <Link
                      to="/pagos/$id"
                      params={{ id: payment.id }}
                      className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
                    >
                      {formatDate(payment.documentDate)}
                    </Link>
                  </TableCell>
                  <TableCell>{payment.currency}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(payment.amount.minorUnits, payment.amount.currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {payment.appliedAmount === null
                      ? paymentsMessages.emptyCell
                      : formatMoney(
                          payment.appliedAmount.minorUnits,
                          payment.appliedAmount.currency,
                        )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={payment.status === "ISSUED" ? "success" : "secondary"}>
                      {documentStatusLabels[payment.status]}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </section>
  );
}
