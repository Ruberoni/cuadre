import type { Invoice } from "@cuadre/contracts";
import { Link } from "@tanstack/react-router";
import { useReceipts } from "@/api/receipts";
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
import { documentStatusLabels, receiptsMessages } from "@/messages";

export function InvoiceReceiptsSection({
  invoice,
  canWrite,
}: {
  invoice: Invoice;
  canWrite: boolean;
}) {
  const isIssued = invoice.status === "ISSUED";
  const receiptsQuery = useReceipts({ page: 1, invoiceId: invoice.id }, isIssued);

  if (!isIssued) return null;

  const canRecord =
    canWrite && invoice.outstandingBalance !== null && invoice.outstandingBalance.minorUnits > 0;

  return (
    <section className="flex flex-col gap-3 print:hidden">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-section-title">{receiptsMessages.invoiceSection.heading}</h2>
        {canRecord ? (
          <Button asChild variant="outline">
            <Link to="/cobros/nuevo" search={{ factura: invoice.id }}>
              {receiptsMessages.recordReceiptAction}
            </Link>
          </Button>
        ) : null}
      </div>

      {receiptsQuery.isError ? (
        <Alert variant="destructive" className="block">
          {receiptsMessages.invoiceSection.loadError}
        </Alert>
      ) : receiptsQuery.data !== undefined && receiptsQuery.data.items.length === 0 ? (
        <p className="text-body text-muted-foreground">{receiptsMessages.invoiceSection.empty}</p>
      ) : receiptsQuery.data !== undefined ? (
        <div className="overflow-hidden rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-muted">
                <TableHead>{receiptsMessages.columns.documentDate}</TableHead>
                <TableHead>{receiptsMessages.columns.currency}</TableHead>
                <TableHead className="text-right">{receiptsMessages.columns.amount}</TableHead>
                <TableHead className="text-right">
                  {receiptsMessages.columns.appliedAmount}
                </TableHead>
                <TableHead className="text-right">{receiptsMessages.columns.igtf}</TableHead>
                <TableHead className="text-right">{receiptsMessages.columns.totalPaid}</TableHead>
                <TableHead>{receiptsMessages.columns.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {receiptsQuery.data.items.map((receipt) => (
                <TableRow key={receipt.id}>
                  <TableCell>
                    <Link
                      to="/cobros/$id"
                      params={{ id: receipt.id }}
                      className="inline-flex min-h-(--target-min) items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums"
                    >
                      {formatDate(receipt.documentDate)}
                    </Link>
                  </TableCell>
                  <TableCell>{receipt.currency}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(receipt.amount.minorUnits, receipt.amount.currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {receipt.appliedAmount === null
                      ? receiptsMessages.emptyCell
                      : formatMoney(
                          receipt.appliedAmount.minorUnits,
                          receipt.appliedAmount.currency,
                        )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {receipt.igtf === null
                      ? receiptsMessages.emptyCell
                      : formatMoney(receipt.igtf.minorUnits, receipt.igtf.currency)}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {receipt.totalPaid === null
                      ? receiptsMessages.emptyCell
                      : formatMoney(receipt.totalPaid.minorUnits, receipt.totalPaid.currency)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={receipt.status === "ISSUED" ? "success" : "secondary"}>
                      {documentStatusLabels[receipt.status]}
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
