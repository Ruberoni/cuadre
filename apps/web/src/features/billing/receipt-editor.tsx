import {
  type CreateReceiptRequest,
  RECEIPT_ROLES,
  type Receipt,
  type UpdateReceiptRequest,
} from "@cuadre/contracts";
import type { Currency } from "@cuadre/shared-kernel";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiFailure, ApiResult } from "@/api/client";
import { useInvoice, useInvoices } from "@/api/invoices";
import { useSignedInUser, useStatusAnnouncer } from "@/components/app-layout";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MoneyInput, toMoney } from "@/components/money-input";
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
import { type FieldErrors, mapValidationIssues, validateDocumentDate } from "@/lib/document-form";
import { formatAmount, formatBcvRate, formatDate, formatMoney, todayCaracas } from "@/lib/format";
import { defaultPagedSearch } from "@/lib/search";
import {
  documentStatusLabels,
  errorMessages,
  priceParseMessages,
  receiptFieldMessage,
  receiptFieldMessages,
  receiptsMessages,
} from "@/messages";

export function ReceiptEditor({
  initialReceipt,
  initialInvoiceId,
  isSaving,
  isDeleting,
  isIssuing,
  onCreate,
  onUpdate,
  onDelete,
  onIssue,
}: {
  initialReceipt?: Receipt | undefined;
  initialInvoiceId?: string | undefined;
  isSaving: boolean;
  isDeleting?: boolean | undefined;
  isIssuing?: boolean | undefined;
  onCreate?: ((body: CreateReceiptRequest) => Promise<ApiResult<Receipt>>) | undefined;
  onUpdate?: ((body: UpdateReceiptRequest) => Promise<ApiResult<Receipt>>) | undefined;
  onDelete?: (() => Promise<ApiResult<undefined>>) | undefined;
  onIssue?: (() => Promise<ApiResult<Receipt>>) | undefined;
}) {
  const role = useSignedInUser().role;
  const canWrite = RECEIPT_ROLES.write.includes(role);
  const navigate = useNavigate();
  const announce = useStatusAnnouncer();

  const isCreate = initialReceipt === undefined;
  const canEdit = canWrite && initialReceipt?.status !== "ISSUED";

  const [invoiceId, setInvoiceId] = useState(initialReceipt?.invoice.id ?? initialInvoiceId ?? "");
  const [documentDate, setDocumentDate] = useState(
    formatDate(initialReceipt?.documentDate ?? todayCaracas()),
  );
  const [currency, setCurrency] = useState<Currency>(initialReceipt?.currency ?? "USD");
  const [amountText, setAmountText] = useState(
    initialReceipt === undefined ? "" : formatAmount(initialReceipt.amount.minorUnits),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issueDialogOpen, setIssueDialogOpen] = useState(false);

  const alertRef = useRef<HTMLDivElement>(null);
  const invoiceSelectRef = useRef<HTMLButtonElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const currencySelectRef = useRef<HTMLButtonElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const invoicesListQuery = useInvoices({ page: 1 }, isCreate && canEdit);
  const selectedInvoiceQuery = useInvoice(invoiceId, isCreate && canEdit && invoiceId !== "");

  const eligibleInvoices = useMemo(
    () =>
      (invoicesListQuery.data?.items ?? []).filter(
        (inv) =>
          inv.status === "ISSUED" &&
          inv.outstandingBalance !== null &&
          inv.outstandingBalance.minorUnits > 0,
      ),
    [invoicesListQuery.data],
  );

  // When pre-selected via ?factura=<id>, default receipt currency to the invoice's currency.
  const preselectedCurrencyApplied = useRef(false);
  useEffect(() => {
    if (
      isCreate &&
      initialInvoiceId !== undefined &&
      !preselectedCurrencyApplied.current &&
      selectedInvoiceQuery.data !== undefined
    ) {
      preselectedCurrencyApplied.current = true;
      setCurrency(selectedInvoiceQuery.data.currency);
    }
  }, [isCreate, initialInvoiceId, selectedInvoiceQuery.data]);

  useEffect(() => {
    if (!canEdit) return;
    if (isCreate && initialInvoiceId === undefined) {
      invoiceSelectRef.current?.focus();
    } else {
      amountInputRef.current?.focus();
    }
  }, [canEdit, isCreate, initialInvoiceId]);

  useEffect(() => {
    if (formError !== undefined) alertRef.current?.focus();
  }, [formError]);

  const isDirty = useMemo(() => {
    if (initialReceipt === undefined) return false;
    return (
      currency !== initialReceipt.currency ||
      documentDate !== formatDate(initialReceipt.documentDate) ||
      amountText !== formatAmount(initialReceipt.amount.minorUnits)
    );
  }, [initialReceipt, currency, documentDate, amountText]);

  if (!canWrite && initialReceipt === undefined) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {receiptsMessages.errors.FORBIDDEN_WRITE}
        </Alert>
      </div>
    );
  }

  if (initialReceipt !== undefined && (initialReceipt.status === "ISSUED" || !canWrite)) {
    return <ReadOnlyReceipt receipt={initialReceipt} />;
  }

  const m = receiptsMessages.form;
  const previewInvoice = selectedInvoiceQuery.data;
  const displayCustomer = initialReceipt?.customer ?? previewInvoice?.customer;
  const displayBalance =
    initialReceipt?.invoice.outstandingBalance ?? previewInvoice?.outstandingBalance ?? null;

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
      const mapped = mapValidationIssues(failure.issues, receiptFieldMessage);
      if (mapped.hasErrors) {
        setFieldErrors(mapped.fieldErrors);
        if (mapped.formError !== undefined) setFormError(mapped.formError);
        return;
      }
      setFormError(errorMessages.VALIDATION_ERROR({}));
      return;
    }
    if (failure.code === "UNAUTHORIZED") return;
    if (failure.code === "DOCUMENT_NOT_DRAFT") {
      setFormError(receiptsMessages.errors.DOCUMENT_NOT_DRAFT);
      return;
    }
    if (failure.code === "INVOICE_NOT_ISSUED") {
      setFormError(errorMessages.INVOICE_NOT_ISSUED({}));
      return;
    }
    if (failure.code === "RECEIPT_EXCEEDS_BALANCE") {
      setFormError(errorMessages.RECEIPT_EXCEEDS_BALANCE({}));
      return;
    }
    if (failure.code === "MISSING_EXCHANGE_RATE") {
      setFormError(errorMessages.MISSING_EXCHANGE_RATE({}));
      return;
    }
    if (failure.code === "FORBIDDEN") {
      setFormError(receiptsMessages.errors.FORBIDDEN);
      return;
    }
    if (failure.code === "INTERNAL_ERROR" || failure.code === "NETWORK_ERROR") {
      setFormError(fallbackFailed);
      return;
    }
    setFormError(errorMessages[failure.code](failure));
  }

  function validateForm(): {
    documentDate: string;
    currency: Currency;
    amountMinor: number;
  } | null {
    const errors: FieldErrors = {};

    if (isCreate && invoiceId === "") {
      errors.invoiceId = receiptFieldMessages.invoiceId.REQUIRED ?? "";
    }

    const parsedDate = validateDocumentDate(documentDate);
    if (!parsedDate.ok) {
      errors.documentDate = receiptFieldMessages.documentDate[parsedDate.error] ?? "";
    }

    let amountMinor: number | undefined;
    if (amountText.trim() === "") {
      errors.amountMinor = receiptFieldMessages.amountMinor.REQUIRED ?? "";
    } else {
      const parsedAmount = toMoney(amountText, currency);
      if (!parsedAmount.ok) {
        errors.amountMinor = priceParseMessages[parsedAmount.error];
      } else if (parsedAmount.value.minorUnits <= 0) {
        errors.amountMinor = receiptFieldMessages.amountMinor.NOT_POSITIVE ?? "";
      } else {
        amountMinor = parsedAmount.value.minorUnits;
      }
    }

    if (Object.keys(errors).length > 0 || !parsedDate.ok || amountMinor === undefined) {
      setFieldErrors(errors);
      if (errors.invoiceId) invoiceSelectRef.current?.focus();
      else if (errors.documentDate) dateInputRef.current?.focus();
      else if (errors.amountMinor) amountInputRef.current?.focus();
      return null;
    }

    return {
      documentDate: parsedDate.value,
      currency,
      amountMinor,
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const validated = validateForm();
    if (validated === null) return;

    if (isCreate && onCreate) {
      const result = await onCreate({ invoiceId, ...validated });
      if (!result.ok) {
        applyApiFailure(result.error, receiptsMessages.errors.saveFailed);
        return;
      }
      announce(receiptsMessages.saved);
      await navigate({ to: "/cobros/$id", params: { id: result.value.id } });
      return;
    }

    if (!isCreate && onUpdate) {
      const result = await onUpdate(validated);
      if (!result.ok) {
        applyApiFailure(result.error, receiptsMessages.errors.saveFailed);
        return;
      }
      setAmountText(formatAmount(result.value.amount.minorUnits));
      setDocumentDate(formatDate(result.value.documentDate));
      announce(receiptsMessages.saved, { persistAcrossNextNavigation: false });
    }
  }

  async function handleConfirmIssue() {
    if (!onIssue) return;
    setIssueDialogOpen(false);
    setFormError(undefined);
    const result = await onIssue();
    if (!result.ok) {
      applyApiFailure(result.error, receiptsMessages.errors.issueFailed);
      return;
    }
    announce(receiptsMessages.issued, { persistAcrossNextNavigation: false });
  }

  async function handleConfirmDelete() {
    if (!onDelete) return;
    setDeleteDialogOpen(false);
    setFormError(undefined);
    const result = await onDelete();
    if (!result.ok) {
      applyApiFailure(result.error, receiptsMessages.errors.deleteFailed);
      return;
    }
    announce(receiptsMessages.deleted);
    await navigate({ to: "/cobros", search: defaultPagedSearch });
  }

  const busy = isSaving || Boolean(isDeleting) || Boolean(isIssuing);

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6"
    >
      {initialReceipt === undefined ? null : (
        <div className="flex items-center gap-3">
          <Badge variant="secondary">{documentStatusLabels[initialReceipt.status]}</Badge>
        </div>
      )}

      {formError === undefined ? null : (
        <Alert ref={alertRef} variant="destructive" role="alert" tabIndex={-1} className="block">
          {formError}
        </Alert>
      )}

      <div className="grid max-w-2xl grid-cols-2 gap-4">
        <div className="col-span-2 flex flex-col gap-1.5">
          <Label htmlFor="receipt-invoice">{m.invoice}</Label>
          {isCreate ? (
            <Select
              value={invoiceId}
              onValueChange={(value) => {
                setInvoiceId(value);
                clearFieldError("invoiceId");
                const chosen = eligibleInvoices.find((inv) => inv.id === value);
                if (chosen !== undefined) setCurrency(chosen.currency);
              }}
              disabled={busy}
            >
              <SelectTrigger
                id="receipt-invoice"
                ref={invoiceSelectRef}
                aria-invalid={fieldErrors.invoiceId ? true : undefined}
                aria-describedby={fieldErrors.invoiceId ? "receipt-invoice-error" : undefined}
              >
                <SelectValue placeholder={m.invoicePlaceholder} />
              </SelectTrigger>
              <SelectContent>
                {eligibleInvoices.length === 0 && previewInvoice === undefined ? (
                  <div className="px-3 py-2 text-caption text-muted-foreground">
                    {receiptsMessages.noEligibleInvoices}
                  </div>
                ) : (
                  <>
                    {previewInvoice !== undefined &&
                    !eligibleInvoices.some((inv) => inv.id === previewInvoice.id) ? (
                      <SelectItem value={previewInvoice.id}>
                        {m.invoiceOption(
                          previewInvoice.invoiceNumber ?? "",
                          previewInvoice.customer.name,
                          previewInvoice.outstandingBalance === null
                            ? "—"
                            : formatMoney(
                                previewInvoice.outstandingBalance.minorUnits,
                                previewInvoice.outstandingBalance.currency,
                              ),
                        )}
                      </SelectItem>
                    ) : null}
                    {eligibleInvoices.map((inv) => (
                      <SelectItem key={inv.id} value={inv.id}>
                        {m.invoiceOption(
                          inv.invoiceNumber ?? "",
                          inv.customer.name,
                          inv.outstandingBalance === null
                            ? "—"
                            : formatMoney(
                                inv.outstandingBalance.minorUnits,
                                inv.outstandingBalance.currency,
                              ),
                        )}
                      </SelectItem>
                    ))}
                  </>
                )}
              </SelectContent>
            </Select>
          ) : (
            <div className="flex min-h-(--control-height) items-center rounded-md border border-border bg-muted/40 px-3 text-body">
              <Link
                to="/facturas/$id"
                params={{ id: initialReceipt.invoice.id }}
                className="font-medium text-primary underline-offset-4 hover:underline tabular-nums"
              >
                {initialReceipt.invoice.invoiceNumber ?? ""}
              </Link>
            </div>
          )}
          {fieldErrors.invoiceId ? (
            <p id="receipt-invoice-error" className="text-caption text-destructive">
              {fieldErrors.invoiceId}
            </p>
          ) : null}
        </div>

        {displayCustomer === undefined ? null : (
          <div>
            <p className="text-caption text-muted-foreground">{m.customer}</p>
            <p className="text-body font-medium">
              {displayCustomer.name} ({displayCustomer.rif})
            </p>
          </div>
        )}

        {displayBalance === null ? null : (
          <div>
            <p className="text-caption text-muted-foreground">{m.outstandingBalance}</p>
            <p className="text-body font-medium tabular-nums">
              {formatMoney(displayBalance.minorUnits, displayBalance.currency)}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="receipt-date">{m.documentDate}</Label>
          <Input
            id="receipt-date"
            ref={dateInputRef}
            type="text"
            value={documentDate}
            onChange={(e) => {
              setDocumentDate(e.target.value);
              clearFieldError("documentDate");
            }}
            placeholder={m.documentDatePlaceholder}
            disabled={busy}
            aria-invalid={fieldErrors.documentDate ? true : undefined}
            aria-describedby={
              fieldErrors.documentDate
                ? "receipt-date-error receipt-date-help"
                : "receipt-date-help"
            }
          />
          <p id="receipt-date-help" className="text-caption text-muted-foreground">
            {m.documentDateHelp}
          </p>
          {fieldErrors.documentDate ? (
            <p id="receipt-date-error" className="text-caption text-destructive">
              {fieldErrors.documentDate}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="receipt-currency">{m.currency}</Label>
          <Select
            value={currency}
            onValueChange={(value) => {
              setCurrency(value as Currency);
              clearFieldError("currency");
            }}
            disabled={busy}
          >
            <SelectTrigger id="receipt-currency" ref={currencySelectRef}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">{m.currencies.USD}</SelectItem>
              <SelectItem value="VES">{m.currencies.VES}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="receipt-amount">{m.amount}</Label>
          <MoneyInput
            id="receipt-amount"
            ref={amountInputRef}
            currency={currency}
            value={amountText}
            onChange={(text) => {
              setAmountText(text);
              clearFieldError("amountMinor");
            }}
            disabled={busy}
            aria-invalid={fieldErrors.amountMinor ? true : undefined}
            aria-describedby={
              fieldErrors.amountMinor
                ? "receipt-amount-error receipt-amount-help"
                : "receipt-amount-help"
            }
          />
          <p id="receipt-amount-help" className="text-caption text-muted-foreground">
            {m.amountHelp}
          </p>
          {fieldErrors.amountMinor ? (
            <p id="receipt-amount-error" className="text-caption text-destructive">
              {fieldErrors.amountMinor}
            </p>
          ) : null}
        </div>
      </div>

      {currency === "USD" ? (
        <p className="max-w-2xl text-caption text-muted-foreground">
          {receiptsMessages.usdIgtfHint}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={isSaving} disabled={busy}>
          {isSaving ? m.submitting : m.submit}
        </Button>

        {!isCreate && onIssue ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              loading={Boolean(isIssuing)}
              disabled={busy || isDirty}
              onClick={() => setIssueDialogOpen(true)}
            >
              {isIssuing ? m.issuing : m.issue}
            </Button>
            {isDirty ? (
              <span className="text-caption text-muted-foreground">{m.issueDirtyHint}</span>
            ) : null}
          </div>
        ) : null}

        {!isCreate && onDelete ? (
          <Button
            type="button"
            variant="destructive"
            loading={Boolean(isDeleting)}
            disabled={busy}
            onClick={() => setDeleteDialogOpen(true)}
          >
            {isDeleting ? m.deleting : m.delete}
          </Button>
        ) : null}

        <Button asChild variant="outline">
          <Link to="/cobros" search={defaultPagedSearch}>
            {m.cancel}
          </Link>
        </Button>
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

function ReadOnlyReceipt({ receipt }: { receipt: Receipt }) {
  const m = receiptsMessages.form;
  const isIssued = receipt.status === "ISSUED";

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6">
      <div className="flex items-center gap-3">
        <Badge variant={isIssued ? "success" : "secondary"}>
          {documentStatusLabels[receipt.status]}
        </Badge>
      </div>

      <dl className="grid max-w-2xl grid-cols-2 gap-4 rounded-md border border-border p-4">
        <div>
          <dt className="text-caption text-muted-foreground">{m.invoice}</dt>
          <dd className="text-body font-medium tabular-nums">
            <Link
              to="/facturas/$id"
              params={{ id: receipt.invoice.id }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {receipt.invoice.invoiceNumber ?? ""}
            </Link>
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.customer}</dt>
          <dd className="text-body font-medium">
            {receipt.customer.name} ({receipt.customer.rif})
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.documentDate}</dt>
          <dd className="text-body font-medium tabular-nums">{formatDate(receipt.documentDate)}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.currency}</dt>
          <dd className="text-body font-medium">{m.currencies[receipt.currency]}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.amount}</dt>
          <dd className="text-body font-medium tabular-nums">
            {formatMoney(receipt.amount.minorUnits, receipt.amount.currency)}
          </dd>
        </div>
        {receipt.frozenRate === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.frozenRate}</dt>
            <dd className="text-body font-medium tabular-nums">
              {formatBcvRate(receipt.frozenRate)}
            </dd>
          </div>
        )}
        {receipt.appliedAmount === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.appliedAmount}</dt>
            <dd className="text-body font-medium tabular-nums">
              {formatMoney(receipt.appliedAmount.minorUnits, receipt.appliedAmount.currency)}
            </dd>
          </div>
        )}
        {receipt.igtf === null || receipt.igtfRatePercent === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">
              {m.igtf(receipt.igtfRatePercent)}
            </dt>
            <dd className="text-body font-medium tabular-nums">
              {formatMoney(receipt.igtf.minorUnits, receipt.igtf.currency)}
            </dd>
          </div>
        )}
        {receipt.totalPaid === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.totalPaid}</dt>
            <dd className="text-body font-semibold tabular-nums">
              {formatMoney(receipt.totalPaid.minorUnits, receipt.totalPaid.currency)}
            </dd>
          </div>
        )}
        {receipt.invoice.outstandingBalance === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.outstandingBalance}</dt>
            <dd className="text-body font-medium tabular-nums">
              {formatMoney(
                receipt.invoice.outstandingBalance.minorUnits,
                receipt.invoice.outstandingBalance.currency,
              )}
            </dd>
          </div>
        )}
      </dl>

      <div>
        <Button asChild variant="outline">
          <Link to="/cobros" search={defaultPagedSearch}>
            {m.back}
          </Link>
        </Button>
      </div>
    </div>
  );
}
