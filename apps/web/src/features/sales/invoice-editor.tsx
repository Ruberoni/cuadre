import {
  type CreateInvoiceRequest,
  type FieldIssue,
  INVOICE_ROLES,
  type Invoice,
  type SalesOrder,
  type UpdateInvoiceRequest,
} from "@cuadre/contracts";
import type { Currency } from "@cuadre/shared-kernel";
import { Link, useNavigate } from "@tanstack/react-router";
import { PrinterIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiFailure, ApiResult } from "@/api/client";
import { useSalesOrder, useSalesOrders } from "@/api/sales-orders";
import { useSignedInUser, useStatusAnnouncer } from "@/components/app-layout";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { TotalsCard } from "@/components/totals-card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { InvoiceReceiptsSection } from "@/features/billing/invoice-receipts-section";
import { type FieldErrors, mapValidationIssues, validateDocumentDate } from "@/lib/document-form";
import { formatDate, formatMoney, formatQuantity, todayCaracas } from "@/lib/format";
import { defaultPagedSearch } from "@/lib/search";
import {
  documentStatusLabels,
  errorMessages,
  invoiceFieldMessage,
  invoiceFieldMessages,
  invoicesMessages,
  taxRateColumnLabels,
  unitOfMeasureLabels,
} from "@/messages";

export function InvoiceEditor({
  initialInvoice,
  initialSalesOrderId,
  isSaving,
  isDeleting,
  isIssuing,
  onCreate,
  onUpdate,
  onDelete,
  onIssue,
}: {
  initialInvoice?: Invoice | undefined;
  initialSalesOrderId?: string | undefined;
  isSaving: boolean;
  isDeleting?: boolean | undefined;
  isIssuing?: boolean | undefined;
  onCreate?: ((body: CreateInvoiceRequest) => Promise<ApiResult<Invoice>>) | undefined;
  onUpdate?: ((body: UpdateInvoiceRequest) => Promise<ApiResult<Invoice>>) | undefined;
  onDelete?: (() => Promise<ApiResult<undefined>>) | undefined;
  onIssue?: (() => Promise<ApiResult<Invoice>>) | undefined;
}) {
  const role = useSignedInUser().role;
  const canWrite = INVOICE_ROLES.write.includes(role);
  const navigate = useNavigate();
  const announce = useStatusAnnouncer();

  const isCreate = initialInvoice === undefined;
  const canEdit = canWrite && initialInvoice?.status !== "ISSUED";

  const [salesOrderId, setSalesOrderId] = useState(
    initialInvoice?.salesOrder.id ?? initialSalesOrderId ?? "",
  );
  const [currency, setCurrency] = useState<Currency>(initialInvoice?.currency ?? "USD");
  const [documentDate, setDocumentDate] = useState(
    formatDate(initialInvoice?.documentDate ?? todayCaracas()),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issueDialogOpen, setIssueDialogOpen] = useState(false);

  const alertRef = useRef<HTMLDivElement>(null);
  const orderSelectRef = useRef<HTMLButtonElement>(null);
  const currencySelectRef = useRef<HTMLButtonElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const ordersListQuery = useSalesOrders({ page: 1 }, isCreate && canEdit);
  const selectedOrderQuery = useSalesOrder(
    salesOrderId,
    isCreate && canEdit && salesOrderId !== "",
  );

  const eligibleOrders = useMemo(
    () =>
      (ordersListQuery.data?.items ?? []).filter(
        (order) => order.status === "ISSUED" && order.invoice === null,
      ),
    [ordersListQuery.data],
  );

  useEffect(() => {
    if (!canEdit) return;
    if (isCreate && initialSalesOrderId === undefined) {
      orderSelectRef.current?.focus();
    } else {
      currencySelectRef.current?.focus();
    }
  }, [canEdit, isCreate, initialSalesOrderId]);

  useEffect(() => {
    if (formError !== undefined) alertRef.current?.focus();
  }, [formError]);

  const isDirty = useMemo(() => {
    if (initialInvoice === undefined) return false;
    return (
      currency !== initialInvoice.currency ||
      documentDate !== formatDate(initialInvoice.documentDate)
    );
  }, [initialInvoice, currency, documentDate]);

  if (!canWrite && initialInvoice === undefined) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {invoicesMessages.errors.FORBIDDEN_WRITE}
        </Alert>
      </div>
    );
  }

  if (initialInvoice !== undefined && (initialInvoice.status === "ISSUED" || !canWrite)) {
    return <ReadOnlyInvoice invoice={initialInvoice} canWrite={canWrite} />;
  }

  const previewOrder: SalesOrder | undefined = selectedOrderQuery.data;
  const displayLines = initialInvoice?.lines ?? previewOrder?.lines ?? [];
  const displayTotals = initialInvoice?.totals ?? previewOrder?.totals;
  const displayCustomer = initialInvoice?.customer ?? previewOrder?.customer;

  function applyValidationIssues(issues: readonly FieldIssue[]): boolean {
    const mapped = mapValidationIssues(issues, invoiceFieldMessage);
    if (!mapped.hasErrors) return false;
    setFieldErrors(mapped.fieldErrors);
    if (mapped.formError !== undefined) setFormError(mapped.formError);
    return true;
  }

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function applyApiFailure(failure: ApiFailure, fallbackFailed: string) {
    if (failure.code === "VALIDATION_ERROR" && failure.issues !== undefined) {
      if (!applyValidationIssues(failure.issues)) {
        setFormError(errorMessages.VALIDATION_ERROR({}));
      }
      return;
    }
    if (failure.code === "UNAUTHORIZED") return;
    if (failure.code === "EMPTY_DOCUMENT") {
      setFormError(invoicesMessages.errors.EMPTY_DOCUMENT);
      return;
    }
    if (failure.code === "DOCUMENT_NOT_DRAFT") {
      setFormError(invoicesMessages.errors.DOCUMENT_NOT_DRAFT);
      return;
    }
    if (failure.code === "FORBIDDEN") {
      setFormError(invoicesMessages.errors.FORBIDDEN);
      return;
    }
    if (failure.code === "INTERNAL_ERROR" || failure.code === "NETWORK_ERROR") {
      setFormError(fallbackFailed);
      return;
    }
    setFormError(
      errorMessages[failure.code]({
        ...(failure.sku === undefined ? {} : { sku: failure.sku }),
        ...(failure.rif === undefined ? {} : { rif: failure.rif }),
        ...(failure.partnerName === undefined ? {} : { partnerName: failure.partnerName }),
        ...(failure.date === undefined ? {} : { date: failure.date }),
      }),
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(undefined);

    const errors: FieldErrors = {};
    if (isCreate && salesOrderId.trim() === "") {
      errors.salesOrderId = invoiceFieldMessages.salesOrderId.REQUIRED ?? "";
    }

    let isoDate = "";
    const parsedDate = validateDocumentDate(documentDate);
    if (!parsedDate.ok) {
      errors.documentDate = invoiceFieldMessages.documentDate[parsedDate.error] ?? "";
    } else {
      isoDate = parsedDate.value;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      if (errors.salesOrderId !== undefined) {
        orderSelectRef.current?.focus();
      } else if (errors.documentDate !== undefined) {
        dateInputRef.current?.focus();
      }
      return;
    }
    setFieldErrors({});

    if (isCreate) {
      if (onCreate === undefined) return;
      const result = await onCreate({ salesOrderId, currency, documentDate: isoDate });
      if (!result.ok) {
        applyApiFailure(result.error, invoicesMessages.errors.saveFailed);
        return;
      }
      announce(invoicesMessages.saved);
      void navigate({ to: "/facturas/$id", params: { id: result.value.id } });
      return;
    }

    if (onUpdate === undefined) return;
    const result = await onUpdate({ currency, documentDate: isoDate });
    if (!result.ok) {
      applyApiFailure(result.error, invoicesMessages.errors.saveFailed);
      return;
    }
    announce(invoicesMessages.saved, { persistAcrossNextNavigation: false });
  }

  async function handleConfirmIssue() {
    if (onIssue === undefined) return;
    setFormError(undefined);
    const result = await onIssue();
    setIssueDialogOpen(false);
    if (!result.ok) {
      applyApiFailure(result.error, invoicesMessages.errors.issueFailed);
      return;
    }
    announce(invoicesMessages.issued(result.value.invoiceNumber ?? ""), {
      persistAcrossNextNavigation: false,
    });
  }

  async function handleConfirmDelete() {
    if (onDelete === undefined) return;
    setFormError(undefined);
    const result = await onDelete();
    setDeleteDialogOpen(false);
    if (!result.ok) {
      applyApiFailure(result.error, invoicesMessages.errors.deleteFailed);
      return;
    }
    announce(invoicesMessages.deleted);
    void navigate({ to: "/facturas", search: defaultPagedSearch });
  }

  const m = invoicesMessages.form;

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
      className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6"
    >
      {initialInvoice !== undefined ? (
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{documentStatusLabels[initialInvoice.status]}</Badge>
        </div>
      ) : null}

      {formError === undefined ? null : (
        <Alert ref={alertRef} variant="destructive" role="alert" tabIndex={-1} className="block">
          {formError}
        </Alert>
      )}

      <div className="grid max-w-2xl grid-cols-2 gap-4">
        {isCreate ? (
          <div className="col-span-2 flex flex-col gap-1.5">
            <Label id="inv-sales-order-label" htmlFor="inv-sales-order">
              {m.salesOrder}
            </Label>
            <Select
              value={salesOrderId}
              onValueChange={(value) => {
                setSalesOrderId(value);
                clearFieldError("salesOrderId");
              }}
            >
              <SelectTrigger
                ref={orderSelectRef}
                id="inv-sales-order"
                aria-labelledby="inv-sales-order-label"
                aria-invalid={fieldErrors.salesOrderId !== undefined}
                aria-describedby={
                  fieldErrors.salesOrderId === undefined ? undefined : "inv-sales-order-error"
                }
              >
                <SelectValue placeholder={m.salesOrderPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                {eligibleOrders.length === 0 ? (
                  <div className="px-3 py-2 text-caption text-muted-foreground">
                    {invoicesMessages.noEligibleOrders}
                  </div>
                ) : (
                  eligibleOrders.map((order) => (
                    <SelectItem key={order.id} value={order.id}>
                      {m.salesOrderOption(
                        formatDate(order.documentDate),
                        order.customer.name,
                        formatMoney(order.totals.total.minorUnits, order.totals.total.currency),
                      )}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {fieldErrors.salesOrderId === undefined ? null : (
              <p id="inv-sales-order-error" className="text-caption text-destructive">
                {fieldErrors.salesOrderId}
              </p>
            )}
          </div>
        ) : (
          <div className="col-span-2 flex flex-col gap-1">
            <span className="text-caption text-muted-foreground">{m.salesOrder}</span>
            <div>
              <Link
                to="/pedidos/$id"
                params={{ id: initialInvoice.salesOrder.id }}
                className="text-body font-medium text-primary underline-offset-4 hover:underline"
              >
                {formatDate(initialInvoice.salesOrder.documentDate)}
              </Link>
            </div>
          </div>
        )}

        {displayCustomer === undefined ? null : (
          <div className="col-span-2 flex flex-col gap-1">
            <span className="text-caption text-muted-foreground">{m.customer}</span>
            <p className="text-body font-medium">
              {displayCustomer.name} ({displayCustomer.rif})
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label id="inv-currency-label" htmlFor="inv-currency">
            {m.currency}
          </Label>
          <Select value={currency} onValueChange={(value) => setCurrency(value as Currency)}>
            <SelectTrigger
              ref={currencySelectRef}
              id="inv-currency"
              aria-labelledby="inv-currency-label"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">{m.currencies.USD}</SelectItem>
              <SelectItem value="VES">{m.currencies.VES}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="inv-date">{m.documentDate}</Label>
          <Input
            ref={dateInputRef}
            id="inv-date"
            value={documentDate}
            placeholder={m.documentDatePlaceholder}
            aria-invalid={fieldErrors.documentDate !== undefined}
            aria-describedby={
              fieldErrors.documentDate === undefined ? "inv-date-help" : "inv-date-error"
            }
            onChange={(event) => {
              setDocumentDate(event.target.value);
              clearFieldError("documentDate");
            }}
          />
          {fieldErrors.documentDate === undefined ? (
            <p id="inv-date-help" className="text-caption text-muted-foreground">
              {m.documentDateHelp}
            </p>
          ) : (
            <p id="inv-date-error" className="text-caption text-destructive">
              {fieldErrors.documentDate}
            </p>
          )}
        </div>
      </div>

      {currency === "VES" ? (
        <Alert className="block max-w-2xl">{invoicesMessages.vesDraftNote}</Alert>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">{m.linesHeading}</h2>
        {displayLines.length === 0 ? (
          <div className="rounded-md border border-border px-4 py-6 text-center text-body text-muted-foreground">
            {isCreate && salesOrderId.trim() === "" ? m.selectOrderForLines : m.noLines}
          </div>
        ) : (
          <div className="overflow-hidden rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-muted">
                  <TableHead>{m.product}</TableHead>
                  <TableHead className="w-32 text-right">{m.quantity}</TableHead>
                  <TableHead className="w-40 text-right">{m.unitPrice}</TableHead>
                  <TableHead className="w-24">{m.iva}</TableHead>
                  <TableHead className="w-36 text-right">{m.lineSubtotal}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayLines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell>
                      {line.productSku} — {line.productName} (
                      {unitOfMeasureLabels[line.unitOfMeasure]})
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQuantity(line.quantity)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(line.unitPrice.minorUnits, line.unitPrice.currency)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {taxRateColumnLabels[line.taxRate]}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatMoney(line.lineTotal.minorUnits, line.lineTotal.currency)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {displayTotals === undefined ? null : (
        <TotalsCard
          currency={displayTotals.total.currency}
          subtotal={displayTotals.subtotal.minorUnits}
          ivaGeneral={displayTotals.ivaByRate.general.minorUnits}
          ivaReduced={displayTotals.ivaByRate.reduced.minorUnits}
          total={displayTotals.total.minorUnits}
        />
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button type="submit" loading={isSaving} disabled={isIssuing || isDeleting}>
              {isSaving ? m.submitting : m.submit}
            </Button>
            {onIssue === undefined ? null : (
              <Button
                type="button"
                variant="secondary"
                loading={isIssuing ?? false}
                disabled={isSaving || isDeleting || isDirty}
                aria-describedby={isDirty ? "inv-issue-dirty-hint" : undefined}
                onClick={() => setIssueDialogOpen(true)}
              >
                {isIssuing ? m.issuing : m.issue}
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/facturas" search={defaultPagedSearch}>
                {m.cancel}
              </Link>
            </Button>
          </div>

          {onDelete === undefined ? null : (
            <Button
              type="button"
              variant="destructive"
              loading={isDeleting ?? false}
              disabled={isSaving || isIssuing}
              onClick={() => setDeleteDialogOpen(true)}
            >
              {isDeleting ? m.deleting : m.delete}
            </Button>
          )}
        </div>
        {onIssue !== undefined && isDirty ? (
          <p id="inv-issue-dirty-hint" className="text-caption text-muted-foreground">
            {m.issueDirtyHint}
          </p>
        ) : null}
      </div>

      <ConfirmDialog
        open={issueDialogOpen}
        onOpenChange={setIssueDialogOpen}
        title={m.issueDialog.title}
        description={m.issueDialog.description}
        cancelLabel={m.issueDialog.cancel}
        confirmLabel={m.issueDialog.confirm}
        onConfirm={() => void handleConfirmIssue()}
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title={m.deleteDialog.title}
        description={m.deleteDialog.description}
        cancelLabel={m.deleteDialog.cancel}
        confirmLabel={m.deleteDialog.confirm}
        onConfirm={() => void handleConfirmDelete()}
      />
    </form>
  );
}

function ReadOnlyInvoice({ invoice, canWrite }: { invoice: Invoice; canWrite: boolean }) {
  const m = invoicesMessages.form;
  const isIssued = invoice.status === "ISSUED";
  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6 print:max-w-none print:gap-4">
      {isIssued ? (
        <div className="hidden print:flex print:items-start print:justify-between print:gap-6 print:border-b print:border-border print:pb-4">
          <div className="flex flex-col gap-0.5">
            <p className="text-section-title font-semibold">{invoice.business.name}</p>
            <p className="text-body text-muted-foreground">
              {invoicesMessages.businessRif(invoice.business.rif)}
            </p>
            <p className="text-body text-muted-foreground">{invoice.business.address}</p>
          </div>
          <div className="flex flex-col items-end gap-0.5 text-right">
            <p className="text-section-title font-semibold tabular-nums">
              {invoicesMessages.printNumber(invoice.invoiceNumber ?? "")}
            </p>
            <p className="text-body tabular-nums">
              {m.documentDate}: {formatDate(invoice.documentDate)}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          {invoice.invoiceNumber === null ? null : (
            <span className="text-section-title font-semibold tabular-nums">
              {invoicesMessages.detailPageTitle} {invoice.invoiceNumber}
            </span>
          )}
          <Badge variant={isIssued ? "success" : "secondary"}>
            {documentStatusLabels[invoice.status]}
          </Badge>
        </div>
        {isIssued ? (
          <Button type="button" variant="outline" onClick={() => window.print()}>
            <PrinterIcon aria-hidden="true" />
            {invoicesMessages.print}
          </Button>
        ) : null}
      </div>

      <dl className="grid max-w-2xl grid-cols-2 gap-4 rounded-md border border-border p-4 print:max-w-none">
        <div>
          <dt className="text-caption text-muted-foreground">{m.customer}</dt>
          <dd className="text-body font-medium">
            {invoice.customer.name} ({invoice.customer.rif})
          </dd>
        </div>
        <div className="print:hidden">
          <dt className="text-caption text-muted-foreground">{m.documentDate}</dt>
          <dd className="text-body font-medium tabular-nums">{formatDate(invoice.documentDate)}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.currency}</dt>
          <dd className="text-body font-medium">{m.currencies[invoice.currency]}</dd>
        </div>
        <div className="print:hidden">
          <dt className="text-caption text-muted-foreground">{m.salesOrder}</dt>
          <dd className="text-body font-medium">
            <Link
              to="/pedidos/$id"
              params={{ id: invoice.salesOrder.id }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {formatDate(invoice.salesOrder.documentDate)}
            </Link>
          </dd>
        </div>
      </dl>

      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">{m.linesHeading}</h2>
        <div className="overflow-hidden rounded-md border border-border print:overflow-visible">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-muted">
                <TableHead>{m.product}</TableHead>
                <TableHead className="w-32 text-right">{m.quantity}</TableHead>
                <TableHead className="w-40 text-right">{m.unitPrice}</TableHead>
                <TableHead className="w-24">{m.iva}</TableHead>
                <TableHead className="w-36 text-right">{m.lineSubtotal}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoice.lines.map((line) => (
                <TableRow key={line.id}>
                  <TableCell className="print:whitespace-normal">
                    {line.productSku} — {line.productName} (
                    {unitOfMeasureLabels[line.unitOfMeasure]})
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQuantity(line.quantity)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(line.unitPrice.minorUnits, line.unitPrice.currency)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {taxRateColumnLabels[line.taxRate]}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatMoney(line.lineTotal.minorUnits, line.lineTotal.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <div className="flex flex-col gap-3">
        <div className="print-avoid-break flex flex-col gap-3">
          <TotalsCard
            currency={invoice.totals.total.currency}
            subtotal={invoice.totals.subtotal.minorUnits}
            ivaGeneral={invoice.totals.ivaByRate.general.minorUnits}
            ivaReduced={invoice.totals.ivaByRate.reduced.minorUnits}
            total={invoice.totals.total.minorUnits}
            frozenRate={isIssued ? invoice.frozenRate : null}
            vesTotalEquivalent={invoice.vesTotalEquivalent}
          />

          {isIssued ? (
            <p className="hidden border-t border-border pt-3 text-caption text-muted-foreground print:block">
              {invoicesMessages.nonFiscalNotice}
            </p>
          ) : null}
        </div>

        {invoice.outstandingBalance === null ? null : (
          <div className="ml-auto flex w-96 justify-between rounded-md border border-border px-4 py-3 text-body font-medium print:hidden">
            <span className="text-muted-foreground">{invoicesMessages.outstandingBalance}</span>
            <span className="tabular-nums">
              {formatMoney(
                invoice.outstandingBalance.minorUnits,
                invoice.outstandingBalance.currency,
              )}
            </span>
          </div>
        )}
      </div>

      <InvoiceReceiptsSection invoice={invoice} canWrite={canWrite} />

      <div className="print:hidden">
        <Button asChild variant="outline">
          <Link to="/facturas" search={defaultPagedSearch}>
            {m.back}
          </Link>
        </Button>
      </div>
    </div>
  );
}
