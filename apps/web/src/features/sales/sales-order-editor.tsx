import {
  type FieldIssue,
  INVOICE_ROLES,
  type Product,
  SALES_ORDER_ROLES,
  type SalesOrder,
  type SaveSalesOrderRequest,
  UNIT_ALLOWS_DECIMALS,
} from "@cuadre/contracts";
import { parseQuantity } from "@cuadre/shared-kernel";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangleIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiResult } from "@/api/client";
import { useAllCustomers } from "@/api/customers";
import { useOnHandBalances } from "@/api/inventory";
import { useAllProducts } from "@/api/products";
import { useSignedInUser, useStatusAnnouncer } from "@/components/app-layout";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MoneyInput, toMoney } from "@/components/money-input";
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
import { ProductStockCombobox } from "@/features/sales/product-stock-combobox";
import { type FieldErrors, mapValidationIssues, validateDocumentDate } from "@/lib/document-form";
import {
  formatAmount,
  formatDate,
  formatMoney,
  formatQuantity,
  parseQuantityInput,
  todayCaracas,
} from "@/lib/format";
import { computeLiveDocumentTotals } from "@/lib/live-document-totals";
import { defaultPagedSearch } from "@/lib/search";
import {
  documentStatusLabels,
  errorMessages,
  invoicesMessages,
  priceParseMessages,
  salesOrderFieldMessage,
  salesOrderFieldMessages,
  salesOrdersMessages,
  taxRateColumnLabels,
  unitOfMeasureLabels,
} from "@/messages";

type DraftLineState = {
  readonly key: string;
  productId: string;
  quantity: string;
  unitPrice: string;
};

let nextLineKey = 1;
function makeLineKey(): string {
  nextLineKey += 1;
  return `sales-line-${nextLineKey}`;
}

export function SalesOrderEditor({
  initialOrder,
  isSaving,
  isDeleting,
  isIssuing,
  onSave,
  onDelete,
  onIssue,
}: {
  initialOrder?: SalesOrder;
  isSaving: boolean;
  isDeleting?: boolean;
  isIssuing?: boolean;
  onSave: (body: SaveSalesOrderRequest) => Promise<ApiResult<SalesOrder>>;
  onDelete?: () => Promise<ApiResult<undefined>>;
  onIssue?: () => Promise<ApiResult<SalesOrder>>;
}) {
  const role = useSignedInUser().role;
  const canWrite = SALES_ORDER_ROLES.write.includes(role);
  const navigate = useNavigate();
  const announce = useStatusAnnouncer();

  // Read-only views (warehouse role or non-draft orders) must NOT query `/api/customers`, `/api/products` or `/api/inventory/on-hand`.
  const canEdit = canWrite && initialOrder?.status !== "ISSUED";
  const customersQuery = useAllCustomers(canEdit);
  const productsQuery = useAllProducts(canEdit);
  const onHandQuery = useOnHandBalances(canEdit);

  const customers = customersQuery.data ?? [];
  const products = productsQuery.data ?? [];
  const productsById = useMemo(
    () => new Map<string, Product>(products.map((p) => [p.id, p])),
    [products],
  );
  const onHandByProductId = useMemo(
    () => new Map((onHandQuery.data?.items ?? []).map((item) => [item.productId, item.onHand])),
    [onHandQuery.data],
  );

  const [customerId, setCustomerId] = useState(initialOrder?.customer.id ?? "");
  const [documentDate, setDocumentDate] = useState(
    formatDate(initialOrder?.documentDate ?? todayCaracas()),
  );
  const [lines, setLines] = useState<DraftLineState[]>(() =>
    (initialOrder?.lines ?? []).map((line) => ({
      key: line.id,
      productId: line.productId,
      quantity: formatQuantity(line.quantity),
      unitPrice: formatAmount(line.unitPrice.minorUnits),
    })),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issueDialogOpen, setIssueDialogOpen] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);

  const isDirty = useMemo(() => {
    if (initialOrder === undefined) return false;
    if (customerId !== initialOrder.customer.id) return true;
    if (documentDate !== formatDate(initialOrder.documentDate)) return true;
    if (lines.length !== initialOrder.lines.length) return true;
    return lines.some((line, index) => {
      const orig = initialOrder.lines[index];
      if (orig === undefined) return true;
      return (
        line.productId !== orig.productId ||
        line.quantity !== formatQuantity(orig.quantity) ||
        line.unitPrice !== formatAmount(orig.unitPrice.minorUnits)
      );
    });
  }, [initialOrder, customerId, documentDate, lines]);

  useEffect(() => {
    if (formError !== undefined) alertRef.current?.focus();
  }, [formError]);

  const liveTotals = useMemo(() => {
    const lineInputs = lines.flatMap((line) => {
      const product = productsById.get(line.productId);
      if (product === undefined) return [];
      return [
        {
          key: line.key,
          quantity: line.quantity,
          unitAmount: line.unitPrice,
          allowDecimals: UNIT_ALLOWS_DECIMALS[product.unitOfMeasure],
          taxRate: product.taxRate,
        },
      ];
    });
    return computeLiveDocumentTotals(lineInputs, "USD");
  }, [lines, productsById]);

  if (!canWrite && initialOrder === undefined) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {salesOrdersMessages.errors.FORBIDDEN_WRITE}
        </Alert>
      </div>
    );
  }

  if (initialOrder !== undefined && (initialOrder.status === "ISSUED" || !canWrite)) {
    return <ReadOnlySalesOrder order={initialOrder} />;
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      { key: makeLineKey(), productId: "", quantity: "1", unitPrice: "" },
    ]);
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, i) => i !== index));
    setFieldErrors((prev) => {
      const next: FieldErrors = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith("lines.")) next[k] = v;
      }
      return next;
    });
  }

  function updateLine(index: number, patch: Partial<DraftLineState>) {
    setLines((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function applyValidationIssues(issues: readonly FieldIssue[]): boolean {
    const mapped = mapValidationIssues(issues, salesOrderFieldMessage);
    if (!mapped.hasErrors) return false;
    setFieldErrors(mapped.fieldErrors);
    if (mapped.formError !== undefined) setFormError(mapped.formError);
    return true;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(undefined);

    const errors: FieldErrors = {};
    if (customerId.trim() === "") {
      errors.customerId = salesOrderFieldMessages.customerId.REQUIRED ?? "";
    }

    let isoDate = "";
    const parsedDate = validateDocumentDate(documentDate);
    if (!parsedDate.ok) {
      errors.documentDate = salesOrderFieldMessages.documentDate[parsedDate.error] ?? "";
    } else {
      isoDate = parsedDate.value;
    }

    const requestLines: SaveSalesOrderRequest["lines"] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === undefined) continue;
      const product = productsById.get(line.productId);
      if (line.productId === "" || product === undefined) {
        errors[`lines.${i}.productId`] = salesOrderFieldMessages.productId.REQUIRED ?? "";
      }

      const allowDecimals =
        product === undefined ? true : UNIT_ALLOWS_DECIMALS[product.unitOfMeasure];
      const parsedQty = parseQuantityInput(line.quantity, { allowDecimals });
      if (!parsedQty.ok) {
        errors[`lines.${i}.quantity`] =
          salesOrderFieldMessages.quantity[parsedQty.error] ??
          salesOrderFieldMessages.quantity.INVALID_FORMAT ??
          "";
      }

      let priceMinor = 0;
      if (line.unitPrice.trim() === "") {
        errors[`lines.${i}.unitPrice`] = salesOrderFieldMessages.unitPrice.REQUIRED ?? "";
      } else {
        const parsedPrice = toMoney(line.unitPrice, "USD");
        if (!parsedPrice.ok) {
          errors[`lines.${i}.unitPrice`] = priceParseMessages[parsedPrice.error];
        } else if (parsedPrice.value.minorUnits <= 0) {
          errors[`lines.${i}.unitPrice`] = salesOrderFieldMessages.unitPrice.NOT_POSITIVE ?? "";
        } else {
          priceMinor = parsedPrice.value.minorUnits;
        }
      }

      if (product !== undefined && parsedQty.ok && priceMinor > 0) {
        requestLines.push({
          productId: product.id,
          quantity: parsedQty.value,
          unitPrice: { minorUnits: priceMinor, currency: "USD" },
        });
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    const result = await onSave({
      customerId,
      documentDate: isoDate,
      lines: requestLines,
    });

    if (result.ok) {
      announce(salesOrdersMessages.saved);
      await navigate({ to: "/pedidos", search: defaultPagedSearch });
      return;
    }

    const failure = result.error;
    if (failure.code === "UNAUTHORIZED") return;
    if (
      failure.code === "VALIDATION_ERROR" &&
      failure.issues !== undefined &&
      applyValidationIssues(failure.issues)
    ) {
      return;
    }
    if (failure.code === "FORBIDDEN") {
      setFormError(salesOrdersMessages.errors.FORBIDDEN_WRITE);
      return;
    }
    if (failure.code === "DOCUMENT_NOT_DRAFT") {
      setFormError(salesOrdersMessages.errors.DOCUMENT_NOT_DRAFT);
      return;
    }
    if (failure.code === "INTERNAL_ERROR" || failure.code === "NETWORK_ERROR") {
      setFormError(salesOrdersMessages.errors.saveFailed);
      return;
    }
    setFormError(errorMessages[failure.code]({}));
  }

  async function handleConfirmDelete() {
    if (onDelete === undefined) return;
    setFormError(undefined);
    const result = await onDelete();
    setDeleteDialogOpen(false);
    if (result.ok) {
      announce(salesOrdersMessages.deleted);
      await navigate({ to: "/pedidos", search: defaultPagedSearch });
      return;
    }
    if (result.error.code === "UNAUTHORIZED") return;
    if (result.error.code === "DOCUMENT_NOT_DRAFT") {
      setFormError(salesOrdersMessages.errors.DOCUMENT_NOT_DRAFT);
      return;
    }
    setFormError(salesOrdersMessages.errors.deleteFailed);
  }

  async function handleConfirmIssue() {
    if (onIssue === undefined) return;
    setFormError(undefined);
    setFieldErrors({});
    const result = await onIssue();
    setIssueDialogOpen(false);
    if (result.ok) {
      announce(salesOrdersMessages.issued);
      return;
    }
    const failure = result.error;
    if (failure.code === "UNAUTHORIZED") return;
    if (
      failure.code === "VALIDATION_ERROR" &&
      failure.issues !== undefined &&
      applyValidationIssues(failure.issues)
    ) {
      return;
    }
    if (failure.code === "FORBIDDEN") {
      setFormError(salesOrdersMessages.errors.FORBIDDEN_WRITE);
      return;
    }
    if (failure.code === "EMPTY_DOCUMENT") {
      setFormError(salesOrdersMessages.errors.EMPTY_DOCUMENT);
      return;
    }
    if (failure.code === "DOCUMENT_NOT_DRAFT") {
      setFormError(salesOrdersMessages.errors.DOCUMENT_NOT_DRAFT);
      return;
    }
    if (failure.code === "INTERNAL_ERROR" || failure.code === "NETWORK_ERROR") {
      setFormError(salesOrdersMessages.errors.issueFailed);
      return;
    }
    setFormError(
      errorMessages[failure.code]({
        ...(failure.date === undefined ? {} : { date: failure.date }),
      }),
    );
  }

  const m = salesOrdersMessages.form;

  return (
    <form
      noValidate
      onSubmit={(e) => void handleSubmit(e)}
      className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6"
    >
      {initialOrder === undefined ? null : (
        <div className="flex items-center gap-2">
          <Badge variant={initialOrder.status === "ISSUED" ? "success" : "secondary"}>
            {documentStatusLabels[initialOrder.status]}
          </Badge>
        </div>
      )}

      <div className="grid max-w-2xl grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="so-customer">{m.customer}</Label>
          <Select value={customerId} onValueChange={setCustomerId}>
            <SelectTrigger
              id="so-customer"
              aria-required="true"
              aria-invalid={fieldErrors.customerId !== undefined}
              className="w-full"
            >
              <SelectValue placeholder={m.customerPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {customers.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} ({c.rif})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldErrors.customerId === undefined ? null : (
            <p className="text-caption text-destructive">{fieldErrors.customerId}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="so-date">{m.documentDate}</Label>
          <Input
            id="so-date"
            value={documentDate}
            onChange={(e) => setDocumentDate(e.target.value)}
            placeholder={m.documentDatePlaceholder}
            autoComplete="off"
            aria-required="true"
            aria-invalid={fieldErrors.documentDate !== undefined}
          />
          {fieldErrors.documentDate === undefined ? (
            <p className="text-caption text-muted-foreground">{m.documentDateHelp}</p>
          ) : (
            <p className="text-caption text-destructive">{fieldErrors.documentDate}</p>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-section-title">{m.linesHeading}</h2>
          <Button type="button" variant="outline" size="sm" onClick={addLine}>
            <PlusIcon aria-hidden="true" className="size-4" />
            {m.addLine}
          </Button>
        </div>

        {lines.length === 0 ? (
          <div className="rounded-md border border-border px-4 py-6 text-center text-body text-muted-foreground">
            {m.noLines}
          </div>
        ) : (
          <div className="overflow-hidden rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-muted">
                  <TableHead>{m.product}</TableHead>
                  <TableHead className="w-36 text-right">{m.quantity}</TableHead>
                  <TableHead className="w-44 text-right">{m.unitPrice}</TableHead>
                  <TableHead className="w-24">{m.iva}</TableHead>
                  <TableHead className="w-36 text-right">{m.lineSubtotal}</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">{m.removeLine}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((line, index) => {
                  const product = productsById.get(line.productId);
                  const lineSubtotal = liveTotals.lineTotalsByKey.get(line.key);
                  const productErr = fieldErrors[`lines.${index}.productId`];
                  const qtyErr = fieldErrors[`lines.${index}.quantity`];
                  const priceErr = fieldErrors[`lines.${index}.unitPrice`];

                  const onHandRaw =
                    product === undefined ? undefined : (onHandByProductId.get(product.id) ?? "0");
                  let exceedsStock = false;
                  if (product !== undefined && onHandRaw !== undefined) {
                    const qtyInput = parseQuantityInput(line.quantity, {
                      allowDecimals: UNIT_ALLOWS_DECIMALS[product.unitOfMeasure],
                    });
                    if (qtyInput.ok) {
                      const requested = parseQuantity(qtyInput.value, {
                        allowDecimals: UNIT_ALLOWS_DECIMALS[product.unitOfMeasure],
                      });
                      const available = parseQuantity(onHandRaw, { allowDecimals: true });
                      if (requested.ok) {
                        const availableScaled = available.ok ? available.value.scaled : 0n;
                        exceedsStock = requested.value.scaled > availableScaled;
                      }
                    }
                  }

                  return (
                    <TableRow key={line.key}>
                      <TableCell className="align-top">
                        <ProductStockCombobox
                          products={products}
                          onHandByProductId={onHandByProductId}
                          value={line.productId}
                          ariaLabel={`${m.product} ${index + 1}`}
                          invalid={productErr !== undefined}
                          onSelect={(selectedProduct) =>
                            updateLine(index, {
                              productId: selectedProduct.id,
                              unitPrice: formatAmount(selectedProduct.salePrice.minorUnits),
                            })
                          }
                        />
                        {productErr === undefined ? null : (
                          <p className="mt-1 text-caption text-destructive">{productErr}</p>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        <Input
                          aria-label={`${m.quantity} ${index + 1}`}
                          aria-invalid={qtyErr !== undefined}
                          inputMode="decimal"
                          autoComplete="off"
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(index, {
                              quantity: e.target.value.replace(/[^\d.,]/g, ""),
                            })
                          }
                          className="text-right tabular-nums"
                        />
                        {qtyErr !== undefined ? (
                          <p className="mt-1 w-36 text-right text-caption text-destructive">
                            {qtyErr}
                          </p>
                        ) : exceedsStock && onHandRaw !== undefined ? (
                          <p className="mt-1 flex w-36 items-start justify-end gap-1 rounded-sm bg-warning-subtle px-1.5 py-0.5 text-right text-caption text-warning-subtle-foreground">
                            <AlertTriangleIcon
                              aria-hidden="true"
                              className="mt-0.5 size-3 shrink-0"
                            />
                            <span>{m.stockWarning(formatQuantity(onHandRaw))}</span>
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top">
                        <MoneyInput
                          aria-label={`${m.unitPrice} ${index + 1}`}
                          aria-invalid={priceErr !== undefined}
                          currency="USD"
                          value={line.unitPrice}
                          onChange={(value) => updateLine(index, { unitPrice: value })}
                          className="text-right"
                        />
                        {priceErr === undefined ? null : (
                          <p className="mt-1 text-right text-caption text-destructive">
                            {priceErr}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="align-top pt-3 text-table text-muted-foreground">
                        {product === undefined ? "—" : taxRateColumnLabels[product.taxRate]}
                      </TableCell>
                      <TableCell className="align-top pt-3 text-right font-medium tabular-nums">
                        {lineSubtotal === undefined ? "—" : formatMoney(lineSubtotal, "USD")}
                      </TableCell>
                      <TableCell className="align-top">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${m.removeLine} ${index + 1}`}
                          onClick={() => removeLine(index)}
                        >
                          <Trash2Icon aria-hidden="true" className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <TotalsCard
        currency="USD"
        subtotal={liveTotals.totals?.subtotal.minorUnits ?? 0}
        ivaGeneral={liveTotals.totals?.ivaByRate.general.minorUnits ?? 0}
        ivaReduced={liveTotals.totals?.ivaByRate.reduced.minorUnits ?? 0}
        total={liveTotals.totals?.total.minorUnits ?? 0}
      />

      {formError === undefined ? null : (
        <Alert ref={alertRef} variant="destructive" role="alert" tabIndex={-1} className="block">
          {formError}
        </Alert>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex gap-2">
            <Button
              type="submit"
              variant={onIssue !== undefined && !isDirty ? "outline" : "default"}
              loading={isSaving}
              disabled={isDeleting || isIssuing}
            >
              {isSaving ? m.submitting : m.submit}
            </Button>
            {onIssue === undefined ? null : (
              <Button
                type="button"
                variant={!isDirty ? "default" : "outline"}
                loading={isIssuing ?? false}
                disabled={isDirty || isSaving || isDeleting}
                aria-describedby={isDirty ? "so-issue-dirty-hint" : undefined}
                onClick={() => setIssueDialogOpen(true)}
              >
                {isIssuing ? m.issuing : m.issue}
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/pedidos" search={defaultPagedSearch}>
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
          <p id="so-issue-dirty-hint" className="text-caption text-muted-foreground">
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

function ReadOnlySalesOrder({ order }: { order: SalesOrder }) {
  const m = salesOrdersMessages.form;
  const role = useSignedInUser().role;
  const canReadInvoice = INVOICE_ROLES.read.includes(role);
  const canWriteInvoice = INVOICE_ROLES.write.includes(role);
  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6">
      <div className="flex items-center gap-2">
        <Badge variant={order.status === "ISSUED" ? "success" : "secondary"}>
          {documentStatusLabels[order.status]}
        </Badge>
      </div>

      <dl className="grid max-w-2xl grid-cols-2 gap-4 rounded-md border border-border p-4">
        <div>
          <dt className="text-caption text-muted-foreground">{m.customer}</dt>
          <dd className="text-body font-medium">
            {order.customer.name} ({order.customer.rif})
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.documentDate}</dt>
          <dd className="text-body font-medium tabular-nums">{formatDate(order.documentDate)}</dd>
        </div>
      </dl>

      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">{m.linesHeading}</h2>
        {order.lines.length === 0 ? (
          <div className="rounded-md border border-border px-4 py-6 text-center text-body text-muted-foreground">
            {m.noLines}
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
                {order.lines.map((line) => (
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

      <TotalsCard
        currency="USD"
        subtotal={order.totals.subtotal.minorUnits}
        ivaGeneral={order.totals.ivaByRate.general.minorUnits}
        ivaReduced={order.totals.ivaByRate.reduced.minorUnits}
        total={order.totals.total.minorUnits}
        frozenRate={order.status === "ISSUED" ? order.frozenRate : null}
        vesTotalEquivalent={order.vesTotalEquivalent}
      />

      <div className="flex items-center gap-2">
        {order.status === "ISSUED" && order.invoice !== null && canReadInvoice ? (
          <Button asChild variant="outline">
            <Link to="/facturas/$id" params={{ id: order.invoice.id }}>
              {invoicesMessages.viewInvoiceAction}
            </Link>
          </Button>
        ) : null}
        {order.status === "ISSUED" && order.invoice === null && canWriteInvoice ? (
          <Button asChild>
            <Link to="/facturas/nueva" search={{ pedido: order.id }}>
              {invoicesMessages.invoiceSalesOrderAction}
            </Link>
          </Button>
        ) : null}
        <Button asChild variant="outline">
          <Link to="/pedidos" search={defaultPagedSearch}>
            {m.back}
          </Link>
        </Button>
      </div>
    </div>
  );
}
