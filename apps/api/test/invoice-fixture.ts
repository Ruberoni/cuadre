import { computeRifCheckDigit } from "@cuadre/shared-kernel";
import type { createTestApp } from "./sign-in.ts";

type TestApp = ReturnType<typeof createTestApp>;

export type IssuedInvoiceOptions = {
  readonly currency?: "USD" | "VES";
  /** Unit price in USD minor units. The product is EXEMPT, so the total has no IVA. */
  readonly unitPriceUsdMinor: number;
  /** BCV rate used for the sales order issue and (for VES invoices) the price conversion. */
  readonly rate: string;
  readonly rateDate?: string;
  readonly docDate?: string;
  readonly quantity?: string;
  /** Distinct per invoice in the same test database (RIF, SKU, supplier invoice number). */
  readonly skuSuffix: string;
  /** `false` leaves the invoice in Draft (for "draft documents never appear" cases). */
  readonly issue?: boolean;
};

function validRif(bodyPrefix: string, suffix: string): string {
  const body = `${bodyPrefix}${suffix}`.padStart(8, "0").slice(-8);
  return `J-${body}-${computeRifCheckDigit("J", body)}`;
}

/**
 * Creates customer/product/purchase-order/goods-receipt/sales-order/invoice through the HTTP API, as
 * the acceptance examples say "Given an issued invoice exists". Works on a reset test database.
 */
export async function createIssuedInvoice(
  app: TestApp,
  headers: Record<string, string>,
  options: IssuedInvoiceOptions,
): Promise<{
  invoiceId: string;
  invoiceNumber: string | null;
  status: "DRAFT" | "ISSUED";
  totalMinor: number;
  currency: "USD" | "VES";
  documentDate: string;
  customerName: string;
  customerRif: string;
}> {
  const currency = options.currency ?? "USD";
  const docDate = options.docDate ?? "2026-11-17";
  const rateDate = options.rateDate ?? docDate;
  const quantity = options.quantity ?? "1";
  const suffix = options.skuSuffix;
  const customerRif = validRif("406", suffix);
  const customerName = `Cliente ${suffix}, C.A.`;
  const jsonHeaders = { ...headers, "content-type": "application/json" };

  const rateRes = await app.app.request("/api/exchange-rates", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ date: rateDate, rate: options.rate }),
  });
  if (rateRes.status !== 201) {
    throw new Error(`Could not record exchange rate: ${rateRes.status}`);
  }

  const customerRes = await app.app.request("/api/customers", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ rif: customerRif, name: customerName }),
  });
  if (customerRes.status !== 201) {
    throw new Error(`Could not create customer: ${customerRes.status}`);
  }
  const customer = (await customerRes.json()) as { id: string };

  const supplierRes = await app.app.request("/api/suppliers", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ rif: validRif("301", suffix), name: `Proveedor ${suffix}, C.A.` }),
  });
  if (supplierRes.status !== 201) {
    throw new Error(`Could not create supplier: ${supplierRes.status}`);
  }
  const supplier = (await supplierRes.json()) as { id: string };

  const productRes = await app.app.request("/api/products", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      sku: `FAC-${suffix}`,
      name: `Producto ${suffix}`,
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
      taxRate: "EXEMPT",
    }),
  });
  if (productRes.status !== 201) {
    throw new Error(`Could not create product: ${productRes.status}`);
  }
  const product = (await productRes.json()) as { id: string };

  // Stock the product with a goods receipt so issuing the invoice has enough on hand.
  const poRes = await app.app.request("/api/purchase-orders", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      supplierId: supplier.id,
      currency: "USD",
      documentDate: docDate,
      lines: [
        { productId: product.id, quantity: "10", unitCost: { minorUnits: 100, currency: "USD" } },
      ],
    }),
  });
  if (poRes.status !== 201) throw new Error(`Could not create purchase order: ${poRes.status}`);
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const poLine = po.lines[0];
  if (poLine === undefined) throw new Error("Missing purchase order line");
  const poIssueRes = await app.app.request(`/api/purchase-orders/${po.id}/issue`, {
    method: "POST",
    headers,
  });
  if (poIssueRes.status !== 200) {
    throw new Error(`Could not issue purchase order: ${poIssueRes.status}`);
  }

  const grRes = await app.app.request("/api/goods-receipts", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      purchaseOrderId: po.id,
      documentDate: docDate,
      supplierInvoiceNumber: `F-${suffix}`,
      controlNumber: `C-${suffix}`,
      lines: [
        {
          purchaseOrderLineId: poLine.id,
          quantity: "10",
          unitCost: { minorUnits: 100, currency: "USD" },
        },
      ],
    }),
  });
  if (grRes.status !== 201) throw new Error(`Could not create goods receipt: ${grRes.status}`);
  const gr = (await grRes.json()) as { id: string };
  const grIssueRes = await app.app.request(`/api/goods-receipts/${gr.id}/issue`, {
    method: "POST",
    headers,
  });
  if (grIssueRes.status !== 200) {
    throw new Error(`Could not issue goods receipt: ${grIssueRes.status}`);
  }

  const soRes = await app.app.request("/api/sales-orders", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      customerId: customer.id,
      documentDate: docDate,
      lines: [
        {
          productId: product.id,
          quantity,
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    }),
  });
  if (soRes.status !== 201) throw new Error(`Could not create sales order: ${soRes.status}`);
  const so = (await soRes.json()) as { id: string };
  const soIssueRes = await app.app.request(`/api/sales-orders/${so.id}/issue`, {
    method: "POST",
    headers,
  });
  if (soIssueRes.status !== 200) {
    throw new Error(`Could not issue sales order: ${soIssueRes.status}`);
  }

  const invRes = await app.app.request("/api/invoices", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ salesOrderId: so.id, currency, documentDate: docDate }),
  });
  if (invRes.status !== 201) throw new Error(`Could not create invoice: ${invRes.status}`);
  const invoice = (await invRes.json()) as {
    id: string;
    totals: { total: { minorUnits: number } };
  };

  const base = {
    invoiceId: invoice.id,
    currency,
    documentDate: docDate,
    customerName,
    customerRif,
  };

  if (options.issue === false) {
    return {
      ...base,
      invoiceNumber: null,
      status: "DRAFT",
      totalMinor: invoice.totals.total.minorUnits,
    };
  }

  const issueRes = await app.app.request(`/api/invoices/${invoice.id}/issue`, {
    method: "POST",
    headers,
  });
  if (issueRes.status !== 200) throw new Error(`Could not issue invoice: ${issueRes.status}`);
  const issued = (await issueRes.json()) as {
    invoiceNumber: string;
    totals: { total: { minorUnits: number } };
  };
  return {
    ...base,
    invoiceNumber: issued.invoiceNumber,
    status: "ISSUED",
    totalMinor: issued.totals.total.minorUnits,
  };
}
