import type { CalendarDate, Currency, Money } from "@cuadre/shared-kernel";

export type ReceivableInvoiceRecord = {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly documentDate: CalendarDate;
  readonly customerId: string;
  readonly customerLegalName: string;
  readonly customerRif: string;
  readonly currency: Currency;
  readonly total: Money;
  readonly outstandingBalance: Money;
};

export type PayableGoodsReceiptRecord = {
  readonly id: string;
  readonly supplierInvoiceNumber: string;
  readonly documentDate: CalendarDate;
  readonly supplierId: string;
  readonly supplierName: string;
  readonly supplierRif: string;
  readonly currency: Currency;
  readonly total: Money;
  readonly outstandingBalance: Money;
};

export type ReceivableBalancesPort = {
  listOutstandingInvoices(): Promise<readonly ReceivableInvoiceRecord[]>;
};

export type PayableBalancesPort = {
  listOutstandingGoodsReceipts(): Promise<readonly PayableGoodsReceiptRecord[]>;
};
