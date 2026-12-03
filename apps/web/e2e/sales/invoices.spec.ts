import { expect, test } from "@playwright/test";
import { ADMIN, SEED_USERS, signIn, signInRequest } from "../support/auth.ts";
import { resetDatabase } from "../support/database.ts";

const WEB_ORIGIN = `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}`;

async function seedInvoiceFixtures(
  page: Parameters<typeof signIn>[0],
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

  return { salesOrderId: so.id };
}

test.describe("Invoices", () => {
  test("issues a USD invoice from an issued sales order with number 00000001, VES equivalent and no IGTF", async ({
    page,
  }) => {
    const { salesOrderId } = await seedInvoiceFixtures(page);
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/pedidos/${salesOrderId}`);
    await page.getByRole("link", { name: "Facturar" }).click();
    await expect(page).toHaveURL(new RegExp(`/facturas/nueva\\?pedido=${salesOrderId}`));

    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("status")).toHaveText("Factura 00000001 emitida.");
    await expect(page.getByText("Factura 00000001", { exact: true })).toBeVisible();
    await expect(page.getByText("Emitido")).toBeVisible();
    await expect(page.getByText("$ 56,84").first()).toBeVisible();
    await expect(page.getByText("Bs. 2.075,36")).toBeVisible();
    await expect(page.getByText("Saldo pendiente")).toBeVisible();
    await expect(page.getByText(/IGTF/i)).toHaveCount(0);
  });

  test("issues a VES invoice converting each line unit price at the frozen rate", async ({
    page,
  }) => {
    const { salesOrderId } = await seedInvoiceFixtures(page);
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/facturas/nueva?pedido=${salesOrderId}`);
    await page.getByRole("combobox", { name: "Moneda" }).click();
    await page.getByRole("option", { name: "VES (Bs.)" }).click();
    await expect(
      page.getByText(
        "Los precios y totales en bolívares se calcularán con la tasa BCV vigente al emitir la factura.",
      ),
    ).toBeVisible();

    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("status")).toHaveText("Factura 00000001 emitida.");
    await expect(page.getByText("Bs. 52,94")).toBeVisible();
    await expect(page.getByText("Bs. 87,63")).toBeVisible();
    await expect(page.getByText("Bs. 2.075,31").first()).toBeVisible();
    await expect(page.getByText(/IGTF/i)).toHaveCount(0);
  });

  test("shows INSUFFICIENT_STOCK alert and keeps invoice as draft when stock is short", async ({
    page,
  }) => {
    const { salesOrderId } = await seedInvoiceFixtures(page, { aceiteStock: "5" });
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/facturas/nueva?pedido=${salesOrderId}`);
    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("alert")).toContainText(
      "No hay existencia suficiente del producto ACE-GIR-1L para emitir la factura.",
    );
    await expect(page.getByText("Borrador", { exact: true })).toBeVisible();
  });

  test("enforces sidebar visibility by role (visible to admin and sales, hidden from purchasing and warehouse)", async ({
    page,
  }) => {
    await resetDatabase();

    await signIn(page, SEED_USERS.sales);
    await page.goto("/productos");
    await expect(
      page.getByRole("navigation").getByRole("link", { name: "Facturas" }),
    ).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, SEED_USERS.purchasing);
    await page.goto("/productos");
    await expect(page.getByRole("navigation").getByRole("link", { name: "Facturas" })).toHaveCount(
      0,
    );

    await page.context().clearCookies();
    await signIn(page, SEED_USERS.warehouse);
    await page.goto("/productos");
    await expect(page.getByRole("navigation").getByRole("link", { name: "Facturas" })).toHaveCount(
      0,
    );
  });
});
