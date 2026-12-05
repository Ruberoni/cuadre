import type { createTestApp } from "./sign-in.ts";

type TestApp = ReturnType<typeof createTestApp>;

export type IssuedGoodsReceiptOptions = {
  readonly currency?: "USD" | "VES";
  readonly rate?: string;
  readonly rateDate?: string;
  readonly docDate?: string;
  readonly taxRate?: "GENERAL" | "REDUCED" | "EXEMPT";
  readonly unitCostMinor?: number;
  readonly quantity?: string;
  readonly skuSuffix?: string;
  /** `false` leaves the goods receipt in Draft (for GOODS_RECEIPT_NOT_ISSUED cases). */
  readonly issue?: boolean;
};

/**
 * Creates the supplier/product/purchase-order/goods-receipt chain through the HTTP API, as the
 * acceptance examples say "Given an issued goods receipt exists". Works on a reset test database.
 */
export async function createIssuedGoodsReceipt(
  app: TestApp,
  headers: Record<string, string>,
  options: IssuedGoodsReceiptOptions = {},
): Promise<{
  goodsReceiptId: string;
  status: "DRAFT" | "ISSUED";
  totalMinor: number;
  supplierInvoiceNumber: string;
  supplierId: string;
}> {
  const currency = options.currency ?? "USD";
  const docDate = options.docDate ?? "2026-11-17";
  const rateDate = options.rateDate ?? docDate;
  const suffix = options.skuSuffix ?? "1";
  const quantity = options.quantity ?? "1";
  const unitCostMinor = options.unitCostMinor ?? 19_483;
  const supplierInvoiceNumber = `F-${suffix}`;

  const jsonHeaders = { ...headers, "content-type": "application/json" };

  const rateRes = await app.app.request("/api/exchange-rates", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ date: rateDate, rate: options.rate ?? "36.51230000" }),
  });
  if (rateRes.status !== 201) {
    throw new Error(`Could not record exchange rate: ${rateRes.status}`);
  }

  const supplierRes = await app.app.request("/api/suppliers", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ rif: "J-30123456-1", name: "Distribuidora Andina, C.A." }),
  });
  if (supplierRes.status !== 201) {
    throw new Error(`Could not create supplier: ${supplierRes.status}`);
  }
  const supplier = (await supplierRes.json()) as { id: string };

  const productRes = await app.app.request("/api/products", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      sku: `PAGO-${suffix}`,
      name: `Harina de maíz precocida ${suffix}`,
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: 22_600, currency: "USD" },
      taxRate: options.taxRate ?? "GENERAL",
    }),
  });
  if (productRes.status !== 201) {
    throw new Error(`Could not create product: ${productRes.status}`);
  }
  const product = (await productRes.json()) as { id: string };

  const poRes = await app.app.request("/api/purchase-orders", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      supplierId: supplier.id,
      currency,
      documentDate: docDate,
      lines: [
        { productId: product.id, quantity, unitCost: { minorUnits: unitCostMinor, currency } },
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
      supplierInvoiceNumber,
      controlNumber: `C-${suffix}`,
      lines: [
        {
          purchaseOrderLineId: poLine.id,
          quantity,
          unitCost: { minorUnits: unitCostMinor, currency },
        },
      ],
    }),
  });
  if (grRes.status !== 201) throw new Error(`Could not create goods receipt: ${grRes.status}`);
  const gr = (await grRes.json()) as { id: string; totals: { total: { minorUnits: number } } };

  if (options.issue === false) {
    return {
      goodsReceiptId: gr.id,
      status: "DRAFT",
      totalMinor: gr.totals.total.minorUnits,
      supplierInvoiceNumber,
      supplierId: supplier.id,
    };
  }

  const issueRes = await app.app.request(`/api/goods-receipts/${gr.id}/issue`, {
    method: "POST",
    headers,
  });
  if (issueRes.status !== 200) {
    throw new Error(`Could not issue goods receipt: ${issueRes.status}`);
  }
  const issued = (await issueRes.json()) as {
    totals: { total: { minorUnits: number } };
  };
  return {
    goodsReceiptId: gr.id,
    status: "ISSUED",
    totalMinor: issued.totals.total.minorUnits,
    supplierInvoiceNumber,
    supplierId: supplier.id,
  };
}
