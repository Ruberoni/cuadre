import { expect, type Page } from "@playwright/test";
import { ADMIN, signInRequest } from "../support/auth.ts";
import { resetDatabase } from "../support/database.ts";

const WEB_ORIGIN = `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}`;

export async function seedInvoiceFixtures(
  page: Page,
  { aceiteStock = "30" }: { aceiteStock?: string } = {},
) {
  await resetDatabase();
  await signInRequest(page.request, "", ADMIN);
  const headers = { origin: WEB_ORIGIN };

  const docDate = "2026-11-17";
  const rateRes = await page.request.post("/api/exchange-rates", {
    headers,
    data: { date: docDate, rate: "36.51230000" },
  });
  expect(rateRes.status()).toBe(201);

  const customerRes = await page.request.post("/api/customers", {
    headers,
    data: { rif: "J-40987654-3", name: "Abastos La Esquina, C.A." },
  });
  expect(customerRes.status()).toBe(201);
  const customer = (await customerRes.json()) as { id: string };

  const supplierRes = await page.request.post("/api/suppliers", {
    headers,
    data: { rif: "J-30123456-1", name: "Distribuidora Andina, C.A." },
  });
  expect(supplierRes.status()).toBe(201);
  const supplier = (await supplierRes.json()) as { id: string };

  const harinaRes = await page.request.post("/api/products", {
    headers,
    data: {
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: 145, currency: "USD" },
      taxRate: "EXEMPT",
    },
  });
  expect(harinaRes.status()).toBe(201);
  const harina = (await harinaRes.json()) as { id: string };

  const aceiteRes = await page.request.post("/api/products", {
    headers,
    data: {
      sku: "ACE-GIR-1L",
      name: "Aceite de girasol 1 L",
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: 240, currency: "USD" },
      taxRate: "GENERAL",
    },
  });
  expect(aceiteRes.status()).toBe(201);
  const aceite = (await aceiteRes.json()) as { id: string };

  const poRes = await page.request.post("/api/purchase-orders", {
    headers,
    data: {
      supplierId: supplier.id,
      currency: "USD",
      documentDate: docDate,
      lines: [
        { productId: harina.id, quantity: "50", unitCost: { minorUnits: 100, currency: "USD" } },
        {
          productId: aceite.id,
          quantity: aceiteStock,
          unitCost: { minorUnits: 180, currency: "USD" },
        },
      ],
    },
  });
  expect(poRes.status()).toBe(201);
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const [poLine0, poLine1] = po.lines;
  if (!poLine0 || !poLine1) throw new Error("missing po lines");
  expect(
    (await page.request.post(`/api/purchase-orders/${po.id}/issue`, { headers })).status(),
  ).toBe(200);

  const grRes = await page.request.post("/api/goods-receipts", {
    headers,
    data: {
      purchaseOrderId: po.id,
      documentDate: docDate,
      supplierInvoiceNumber: "F-0001",
      controlNumber: "00-0001",
      lines: [
        {
          purchaseOrderLineId: poLine0.id,
          quantity: "50",
          unitCost: { minorUnits: 100, currency: "USD" },
        },
        {
          purchaseOrderLineId: poLine1.id,
          quantity: aceiteStock,
          unitCost: { minorUnits: 180, currency: "USD" },
        },
      ],
    },
  });
  expect(grRes.status()).toBe(201);
  const gr = (await grRes.json()) as { id: string };
  expect(
    (await page.request.post(`/api/goods-receipts/${gr.id}/issue`, { headers })).status(),
  ).toBe(200);

  const soRes = await page.request.post("/api/sales-orders", {
    headers,
    data: {
      customerId: customer.id,
      documentDate: docDate,
      lines: [
        { productId: harina.id, quantity: "20", unitPrice: { minorUnits: 145, currency: "USD" } },
        { productId: aceite.id, quantity: "10", unitPrice: { minorUnits: 240, currency: "USD" } },
      ],
    },
  });
  expect(soRes.status()).toBe(201);
  const so = (await soRes.json()) as { id: string };
  expect((await page.request.post(`/api/sales-orders/${so.id}/issue`, { headers })).status()).toBe(
    200,
  );

  return {
    salesOrderId: so.id,
    customerId: customer.id,
    harinaId: harina.id,
    docDate,
    headers,
  };
}
