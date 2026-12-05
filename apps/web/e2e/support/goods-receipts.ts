import type { Page } from "@playwright/test";
import { ADMIN, signInRequest } from "./auth.ts";
import { resetDatabase } from "./database.ts";

export type GoodsReceiptFixtureOptions = {
  currency?: "USD" | "VES";
  rate?: string;
  rateDate?: string;
  docDate?: string;
  taxRate?: "GENERAL" | "REDUCED" | "EXEMPT";
  unitCostMinor?: number;
  quantity?: string;
  skuSuffix?: string;
};

/**
 * Resets the e2e database and creates, through the API as the seeded admin, the chain
 * exchange rate -> supplier -> product -> issued purchase order -> issued goods receipt.
 * The default product (GENERAL IVA, 1 unit at $194.83) leaves a $226.00 payable balance.
 */
export async function createIssuedGoodsReceipt(
  page: Page,
  options: GoodsReceiptFixtureOptions = {},
): Promise<{
  goodsReceiptId: string;
  totalMinor: number;
  supplierInvoiceNumber: string;
}> {
  await resetDatabase();
  await signInRequest(page.request, "", ADMIN);
  const headers = { origin: `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}` };
  const currency = options.currency ?? "USD";
  const docDate = options.docDate ?? "2026-11-17";
  const rateDate = options.rateDate ?? docDate;
  const suffix = options.skuSuffix ?? "1";
  const quantity = options.quantity ?? "1";
  const unitCostMinor = options.unitCostMinor ?? 19_483;
  const supplierInvoiceNumber = `F-${suffix}`;

  const rateRes = await page.request.post("/api/exchange-rates", {
    headers,
    data: { date: rateDate, rate: options.rate ?? "36.51230000" },
  });
  if (rateRes.status() !== 201) {
    throw new Error(`Could not record exchange rate: ${rateRes.status()}`);
  }

  const supplierRes = await page.request.post("/api/suppliers", {
    headers,
    data: { rif: "J-30123456-1", name: "Distribuidora Andina, C.A." },
  });
  if (supplierRes.status() !== 201) {
    throw new Error(`Could not create supplier: ${supplierRes.status()}`);
  }
  const supplier = (await supplierRes.json()) as { id: string };

  const productRes = await page.request.post("/api/products", {
    headers,
    data: {
      sku: `PAGO-${suffix}`,
      name: `Harina de maíz precocida ${suffix}`,
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: 22_600, currency: "USD" },
      taxRate: options.taxRate ?? "GENERAL",
    },
  });
  if (productRes.status() !== 201) {
    throw new Error(`Could not create product: ${productRes.status()}`);
  }
  const product = (await productRes.json()) as { id: string };

  const poRes = await page.request.post("/api/purchase-orders", {
    headers,
    data: {
      supplierId: supplier.id,
      currency,
      documentDate: docDate,
      lines: [
        { productId: product.id, quantity, unitCost: { minorUnits: unitCostMinor, currency } },
      ],
    },
  });
  if (poRes.status() !== 201) throw new Error(`Could not create purchase order: ${poRes.status()}`);
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const poLine = po.lines[0];
  if (poLine === undefined) throw new Error("Missing purchase order line");
  const poIssueRes = await page.request.post(`/api/purchase-orders/${po.id}/issue`, { headers });
  if (poIssueRes.status() !== 200) {
    throw new Error(`Could not issue purchase order: ${poIssueRes.status()}`);
  }

  const grRes = await page.request.post("/api/goods-receipts", {
    headers,
    data: {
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
    },
  });
  if (grRes.status() !== 201) {
    throw new Error(`Could not create goods receipt: ${grRes.status()}`);
  }
  const gr = (await grRes.json()) as { id: string };
  const grIssueRes = await page.request.post(`/api/goods-receipts/${gr.id}/issue`, { headers });
  if (grIssueRes.status() !== 200) {
    throw new Error(`Could not issue goods receipt: ${grIssueRes.status()}`);
  }
  const issued = (await grIssueRes.json()) as {
    totals: { total: { minorUnits: number } };
  };

  return {
    goodsReceiptId: gr.id,
    totalMinor: issued.totals.total.minorUnits,
    supplierInvoiceNumber,
  };
}
