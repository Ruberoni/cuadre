import {
  type CreatePaymentRequest,
  PAYMENT_ROLES,
  type Payment,
  type UpdatePaymentRequest,
} from "@cuadre/contracts";
import type { Currency } from "@cuadre/shared-kernel";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiFailure, ApiResult } from "@/api/client";
import { useGoodsReceipt, useGoodsReceipts } from "@/api/goods-receipts";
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
  paymentFieldMessage,
  paymentFieldMessages,
  paymentsMessages,
  priceParseMessages,
} from "@/messages";

export function PaymentEditor({
  initialPayment,
  initialGoodsReceiptId,
  isSaving,
  isDeleting,
  isIssuing,
  onCreate,
  onUpdate,
  onDelete,
  onIssue,
}: {
  initialPayment?: Payment | undefined;
  initialGoodsReceiptId?: string | undefined;
  isSaving: boolean;
  isDeleting?: boolean | undefined;
  isIssuing?: boolean | undefined;
  onCreate?: ((body: CreatePaymentRequest) => Promise<ApiResult<Payment>>) | undefined;
  onUpdate?: ((body: UpdatePaymentRequest) => Promise<ApiResult<Payment>>) | undefined;
  onDelete?: (() => Promise<ApiResult<undefined>>) | undefined;
  onIssue?: (() => Promise<ApiResult<Payment>>) | undefined;
}) {
  const role = useSignedInUser().role;
  const canWrite = PAYMENT_ROLES.write.includes(role);
  const navigate = useNavigate();
  const announce = useStatusAnnouncer();

  const isCreate = initialPayment === undefined;
  const canEdit = canWrite && initialPayment?.status !== "ISSUED";

  const [goodsReceiptId, setGoodsReceiptId] = useState(
    initialPayment?.goodsReceipt.id ?? initialGoodsReceiptId ?? "",
  );
  const [documentDate, setDocumentDate] = useState(
    formatDate(initialPayment?.documentDate ?? todayCaracas()),
  );
  const [currency, setCurrency] = useState<Currency>(initialPayment?.currency ?? "USD");
  const [amountText, setAmountText] = useState(
    initialPayment === undefined ? "" : formatAmount(initialPayment.amount.minorUnits),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issueDialogOpen, setIssueDialogOpen] = useState(false);

  const alertRef = useRef<HTMLDivElement>(null);
  const goodsReceiptSelectRef = useRef<HTMLButtonElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const goodsReceiptsListQuery = useGoodsReceipts({ page: 1 }, isCreate && canEdit);
  const selectedGoodsReceiptQuery = useGoodsReceipt(
    goodsReceiptId,
    isCreate && canEdit && goodsReceiptId !== "",
  );

  const eligibleGoodsReceipts = useMemo(
    () =>
      (goodsReceiptsListQuery.data?.items ?? []).filter(
        (receipt) =>
          receipt.status === "ISSUED" &&
          receipt.outstandingBalance !== null &&
          receipt.outstandingBalance.minorUnits > 0,
      ),
    [goodsReceiptsListQuery.data],
  );

  // When pre-selected via ?recepcion=<id>, default the payment currency to the receipt's currency.
  const preselectedCurrencyApplied = useRef(false);
  useEffect(() => {
    if (
      isCreate &&
      initialGoodsReceiptId !== undefined &&
      !preselectedCurrencyApplied.current &&
      selectedGoodsReceiptQuery.data !== undefined
    ) {
      preselectedCurrencyApplied.current = true;
      setCurrency(selectedGoodsReceiptQuery.data.currency);
    }
  }, [isCreate, initialGoodsReceiptId, selectedGoodsReceiptQuery.data]);

  useEffect(() => {
    if (!canEdit) return;
    if (isCreate && initialGoodsReceiptId === undefined) {
      goodsReceiptSelectRef.current?.focus();
    } else {
      amountInputRef.current?.focus();
    }
  }, [canEdit, isCreate, initialGoodsReceiptId]);

  useEffect(() => {
    if (formError !== undefined) alertRef.current?.focus();
  }, [formError]);

  const isDirty = useMemo(() => {
    if (initialPayment === undefined) return false;
    return (
      currency !== initialPayment.currency ||
      documentDate !== formatDate(initialPayment.documentDate) ||
      amountText !== formatAmount(initialPayment.amount.minorUnits)
    );
  }, [initialPayment, currency, documentDate, amountText]);

  if (!canWrite && initialPayment === undefined) {
    return (
      <div className="max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)]">
        <Alert variant="destructive" role="alert" className="block">
          {paymentsMessages.errors.FORBIDDEN_WRITE}
        </Alert>
      </div>
    );
  }

  if (initialPayment !== undefined && (initialPayment.status === "ISSUED" || !canWrite)) {
    return <ReadOnlyPayment payment={initialPayment} />;
  }

  const m = paymentsMessages.form;
  const previewGoodsReceipt = selectedGoodsReceiptQuery.data;
  const displaySupplier = initialPayment?.supplier ?? previewGoodsReceipt?.supplier;
  const displayBalance =
    initialPayment?.goodsReceipt.outstandingBalance ??
    previewGoodsReceipt?.outstandingBalance ??
    null;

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
      const mapped = mapValidationIssues(failure.issues, paymentFieldMessage);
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
      setFormError(paymentsMessages.errors.DOCUMENT_NOT_DRAFT);
      return;
    }
    if (failure.code === "GOODS_RECEIPT_NOT_ISSUED") {
      setFormError(errorMessages.GOODS_RECEIPT_NOT_ISSUED({}));
      return;
    }
    if (failure.code === "PAYMENT_EXCEEDS_BALANCE") {
      setFormError(errorMessages.PAYMENT_EXCEEDS_BALANCE({}));
      return;
    }
    if (failure.code === "MISSING_EXCHANGE_RATE") {
      setFormError(errorMessages.MISSING_EXCHANGE_RATE({}));
      return;
    }
    if (failure.code === "FORBIDDEN") {
      setFormError(paymentsMessages.errors.FORBIDDEN);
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

    if (isCreate && goodsReceiptId === "") {
      errors.goodsReceiptId = paymentFieldMessages.goodsReceiptId.REQUIRED ?? "";
    }

    const parsedDate = validateDocumentDate(documentDate);
    if (!parsedDate.ok) {
      errors.documentDate = paymentFieldMessages.documentDate[parsedDate.error] ?? "";
    }

    let amountMinor: number | undefined;
    if (amountText.trim() === "") {
      errors.amountMinor = paymentFieldMessages.amountMinor.REQUIRED ?? "";
    } else {
      const parsedAmount = toMoney(amountText, currency);
      if (!parsedAmount.ok) {
        errors.amountMinor = priceParseMessages[parsedAmount.error];
      } else if (parsedAmount.value.minorUnits <= 0) {
        errors.amountMinor = paymentFieldMessages.amountMinor.NOT_POSITIVE ?? "";
      } else {
        amountMinor = parsedAmount.value.minorUnits;
      }
    }

    if (Object.keys(errors).length > 0 || !parsedDate.ok || amountMinor === undefined) {
      setFieldErrors(errors);
      if (errors.goodsReceiptId) goodsReceiptSelectRef.current?.focus();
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
      const result = await onCreate({ goodsReceiptId, ...validated });
      if (!result.ok) {
        applyApiFailure(result.error, paymentsMessages.errors.saveFailed);
        return;
      }
      announce(paymentsMessages.saved);
      await navigate({ to: "/pagos/$id", params: { id: result.value.id } });
      return;
    }

    if (!isCreate && onUpdate) {
      const result = await onUpdate(validated);
      if (!result.ok) {
        applyApiFailure(result.error, paymentsMessages.errors.saveFailed);
        return;
      }
      setAmountText(formatAmount(result.value.amount.minorUnits));
      setDocumentDate(formatDate(result.value.documentDate));
      announce(paymentsMessages.saved, { persistAcrossNextNavigation: false });
    }
  }

  async function handleConfirmIssue() {
    if (!onIssue) return;
    setIssueDialogOpen(false);
    setFormError(undefined);
    const result = await onIssue();
    if (!result.ok) {
      applyApiFailure(result.error, paymentsMessages.errors.issueFailed);
      return;
    }
    announce(paymentsMessages.issued, { persistAcrossNextNavigation: false });
  }

  async function handleConfirmDelete() {
    if (!onDelete) return;
    setDeleteDialogOpen(false);
    setFormError(undefined);
    const result = await onDelete();
    if (!result.ok) {
      applyApiFailure(result.error, paymentsMessages.errors.deleteFailed);
      return;
    }
    announce(paymentsMessages.deleted);
    await navigate({ to: "/pagos", search: defaultPagedSearch });
  }

  const busy = isSaving || Boolean(isDeleting) || Boolean(isIssuing);

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6"
    >
      {initialPayment === undefined ? null : (
        <div className="flex items-center gap-3">
          <Badge variant="secondary">{documentStatusLabels[initialPayment.status]}</Badge>
        </div>
      )}

      {formError === undefined ? null : (
        <Alert ref={alertRef} variant="destructive" role="alert" tabIndex={-1} className="block">
          {formError}
        </Alert>
      )}

      <div className="grid max-w-2xl grid-cols-2 gap-4">
        <div className="col-span-2 flex flex-col gap-1.5">
          <Label htmlFor="payment-goods-receipt">{m.goodsReceipt}</Label>
          {isCreate ? (
            <Select
              value={goodsReceiptId}
              onValueChange={(value) => {
                setGoodsReceiptId(value);
                clearFieldError("goodsReceiptId");
                const chosen = eligibleGoodsReceipts.find((receipt) => receipt.id === value);
                if (chosen !== undefined) setCurrency(chosen.currency);
              }}
              disabled={busy}
            >
              <SelectTrigger
                id="payment-goods-receipt"
                ref={goodsReceiptSelectRef}
                aria-invalid={fieldErrors.goodsReceiptId ? true : undefined}
                aria-describedby={
                  fieldErrors.goodsReceiptId ? "payment-goods-receipt-error" : undefined
                }
              >
                <SelectValue placeholder={m.goodsReceiptPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                {eligibleGoodsReceipts.length === 0 && previewGoodsReceipt === undefined ? (
                  <div className="px-3 py-2 text-caption text-muted-foreground">
                    {paymentsMessages.noEligibleGoodsReceipts}
                  </div>
                ) : (
                  <>
                    {previewGoodsReceipt !== undefined &&
                    !eligibleGoodsReceipts.some(
                      (receipt) => receipt.id === previewGoodsReceipt.id,
                    ) ? (
                      <SelectItem value={previewGoodsReceipt.id}>
                        {m.goodsReceiptOption(
                          previewGoodsReceipt.supplierInvoiceNumber,
                          previewGoodsReceipt.supplier.name,
                          previewGoodsReceipt.outstandingBalance === null
                            ? "—"
                            : formatMoney(
                                previewGoodsReceipt.outstandingBalance.minorUnits,
                                previewGoodsReceipt.outstandingBalance.currency,
                              ),
                        )}
                      </SelectItem>
                    ) : null}
                    {eligibleGoodsReceipts.map((receipt) => (
                      <SelectItem key={receipt.id} value={receipt.id}>
                        {m.goodsReceiptOption(
                          receipt.supplierInvoiceNumber,
                          receipt.supplier.name,
                          receipt.outstandingBalance === null
                            ? "—"
                            : formatMoney(
                                receipt.outstandingBalance.minorUnits,
                                receipt.outstandingBalance.currency,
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
                to="/recepciones-de-mercancia/$id"
                params={{ id: initialPayment.goodsReceipt.id }}
                className="font-medium text-primary underline-offset-4 hover:underline tabular-nums"
              >
                {initialPayment.goodsReceipt.supplierInvoiceNumber}
              </Link>
            </div>
          )}
          {fieldErrors.goodsReceiptId ? (
            <p id="payment-goods-receipt-error" className="text-caption text-destructive">
              {fieldErrors.goodsReceiptId}
            </p>
          ) : null}
        </div>

        {displaySupplier === undefined ? null : (
          <div>
            <p className="text-caption text-muted-foreground">{m.supplier}</p>
            <p className="text-body font-medium">
              {displaySupplier.name} ({displaySupplier.rif})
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
          <Label htmlFor="payment-date">{m.documentDate}</Label>
          <Input
            id="payment-date"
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
                ? "payment-date-error payment-date-help"
                : "payment-date-help"
            }
          />
          <p id="payment-date-help" className="text-caption text-muted-foreground">
            {m.documentDateHelp}
          </p>
          {fieldErrors.documentDate ? (
            <p id="payment-date-error" className="text-caption text-destructive">
              {fieldErrors.documentDate}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="payment-currency">{m.currency}</Label>
          <Select
            value={currency}
            onValueChange={(value) => {
              setCurrency(value as Currency);
              clearFieldError("currency");
            }}
            disabled={busy}
          >
            <SelectTrigger id="payment-currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">{m.currencies.USD}</SelectItem>
              <SelectItem value="VES">{m.currencies.VES}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="payment-amount">{m.amount}</Label>
          <MoneyInput
            id="payment-amount"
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
                ? "payment-amount-error payment-amount-help"
                : "payment-amount-help"
            }
          />
          <p id="payment-amount-help" className="text-caption text-muted-foreground">
            {m.amountHelp}
          </p>
          {fieldErrors.amountMinor ? (
            <p id="payment-amount-error" className="text-caption text-destructive">
              {fieldErrors.amountMinor}
            </p>
          ) : null}
        </div>
      </div>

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
          <Link to="/pagos" search={defaultPagedSearch}>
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

function ReadOnlyPayment({ payment }: { payment: Payment }) {
  const m = paymentsMessages.form;
  const isIssued = payment.status === "ISSUED";

  return (
    <div className="flex max-w-[calc(var(--viewport-min)-var(--sidebar-width)-var(--space-6)*2)] flex-col gap-6">
      <div className="flex items-center gap-3">
        <Badge variant={isIssued ? "success" : "secondary"}>
          {documentStatusLabels[payment.status]}
        </Badge>
      </div>

      <dl className="grid max-w-2xl grid-cols-2 gap-4 rounded-md border border-border p-4">
        <div>
          <dt className="text-caption text-muted-foreground">{m.goodsReceipt}</dt>
          <dd className="text-body font-medium tabular-nums">
            <Link
              to="/recepciones-de-mercancia/$id"
              params={{ id: payment.goodsReceipt.id }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {payment.goodsReceipt.supplierInvoiceNumber}
            </Link>
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.supplier}</dt>
          <dd className="text-body font-medium">
            {payment.supplier.name} ({payment.supplier.rif})
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.documentDate}</dt>
          <dd className="text-body font-medium tabular-nums">{formatDate(payment.documentDate)}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.currency}</dt>
          <dd className="text-body font-medium">{m.currencies[payment.currency]}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">{m.amount}</dt>
          <dd className="text-body font-medium tabular-nums">
            {formatMoney(payment.amount.minorUnits, payment.amount.currency)}
          </dd>
        </div>
        {payment.frozenRate === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.frozenRate}</dt>
            <dd className="text-body font-medium tabular-nums">
              {formatBcvRate(payment.frozenRate)}
            </dd>
          </div>
        )}
        {payment.appliedAmount === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.appliedAmount}</dt>
            <dd className="text-body font-medium tabular-nums">
              {formatMoney(payment.appliedAmount.minorUnits, payment.appliedAmount.currency)}
            </dd>
          </div>
        )}
        {payment.goodsReceipt.outstandingBalance === null ? null : (
          <div>
            <dt className="text-caption text-muted-foreground">{m.outstandingBalance}</dt>
            <dd className="text-body font-medium tabular-nums">
              {formatMoney(
                payment.goodsReceipt.outstandingBalance.minorUnits,
                payment.goodsReceipt.outstandingBalance.currency,
              )}
            </dd>
          </div>
        )}
      </dl>

      <div>
        <Button asChild variant="outline">
          <Link to="/pagos" search={defaultPagedSearch}>
            {m.back}
          </Link>
        </Button>
      </div>
    </div>
  );
}
