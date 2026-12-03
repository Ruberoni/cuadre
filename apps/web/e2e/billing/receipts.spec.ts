import { expect, type Page, test } from "@playwright/test";
import { ADMIN, SEED_USERS, signIn, signInRequest } from "../support/auth.ts";
import { resetDatabase } from "../support/database.ts";

const WEB_ORIGIN = `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}`;

async function seedReceiptFixture(
  page: Page,
  options: { currency: "USD" | "VES"; unitPriceUsdMinor: number; rate: string; docDate?: string },
): Promise<{ invoiceId: string; invoiceNumber: string }> {
  await resetDatabase();
  await signInRequest(page.request, "", ADMIN);
  const headers = { origin: WEB_ORIGIN };
  const docDate = options.docDate ?? "2026-11-17";

  expect(
    (
      await page.request.post("/api/exchange-rates", {
        headers,
        data: { date: docDate, rate: options.rate },
      })
    ).status(),
  ).toBe(201);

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

  const productRes = await page.request.post("/api/products", {
    headers,
    data: {
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
      taxRate: "EXEMPT",
    },
  });
  expect(productRes.status()).toBe(201);
  const product = (await productRes.json()) as { id: string };

  const poRes = await page.request.post("/api/purchase-orders", {
    headers,
    data: {
      supplierId: supplier.id,
      currency: "USD",
      documentDate: docDate,
      lines: [
        { productId: product.id, quantity: "10", unitCost: { minorUnits: 100, currency: "USD" } },
      ],
    },
  });
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const poLine0 = po.lines[0];
  if (!poLine0) throw new Error("missing po line");
  await page.request.post(`/api/purchase-orders/${po.id}/issue`, { headers });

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
          quantity: "10",
          unitCost: { minorUnits: 100, currency: "USD" },
        },
      ],
    },
  });
  const gr = (await grRes.json()) as { id: string };
  await page.request.post(`/api/goods-receipts/${gr.id}/issue`, { headers });

  const soRes = await page.request.post("/api/sales-orders", {
    headers,
    data: {
      customerId: customer.id,
      documentDate: docDate,
      lines: [
        {
          productId: product.id,
          quantity: "1",
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    },
  });
  const so = (await soRes.json()) as { id: string };
  await page.request.post(`/api/sales-orders/${so.id}/issue`, { headers });

  const invRes = await page.request.post("/api/invoices", {
    headers,
    data: { salesOrderId: so.id, currency: options.currency, documentDate: docDate },
  });
  const inv = (await invRes.json()) as { id: string };
  const issuedRes = await page.request.post(`/api/invoices/${inv.id}/issue`, { headers });
  expect(issuedRes.status()).toBe(200);
  const issued = (await issuedRes.json()) as { id: string; invoiceNumber: string };
  return { invoiceId: issued.id, invoiceNumber: issued.invoiceNumber };
}

test.describe("Receipts (Cobros)", () => {
  test("Criterion 1: USD invoice $100,00 settled by USD receipt $100,00 -> IGTF $3,00, total $103,00, balance $0,00", async ({
    page,
  }) => {
    const { invoiceId } = await seedReceiptFixture(page, {
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
    });
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/facturas/${invoiceId}`);
    await page.getByRole("link", { name: "Registrar cobro" }).click();
    await expect(page).toHaveURL(new RegExp(`/cobros/nuevo\\?factura=${invoiceId}`));

    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByLabel("Monto").fill("100,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("status")).toHaveText("Cobro emitido.");
    await expect(page.getByText("$ 3,00")).toBeVisible();
    await expect(page.getByText("$ 103,00")).toBeVisible();
    await expect(page.getByText("$ 0,00")).toBeVisible();

    // Invoice detail shows the receipt and updated balance $0,00
    await page.goto(`/facturas/${invoiceId}`);
    await expect(page.getByText("$ 0,00")).toBeVisible();
    await expect(page.getByRole("link", { name: "Registrar cobro" })).toHaveCount(0);
    await expect(page.getByRole("table").last()).toContainText("$ 103,00");
  });

  test("Criterion 2: USD invoice $100,00 settled by VES receipt Bs. 3.651,23 at 36,51230000 -> no IGTF, balance $0,00", async ({
    page,
  }) => {
    const { invoiceId } = await seedReceiptFixture(page, {
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
    });
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/cobros/nuevo?factura=${invoiceId}`);
    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("combobox", { name: "Moneda" }).click();
    await page.getByRole("option", { name: "VES (Bs.)" }).click();
    await page.getByLabel("Monto").fill("3651,23");

    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("status")).toHaveText("Cobro emitido.");
    await expect(page.getByText("$ 100,00")).toBeVisible();
    await expect(page.getByText("Bs. 0,00")).toBeVisible();
    await expect(page.getByText("$ 0,00")).toBeVisible();
  });

  test("Criteria 3 & 5: partial USD $40,00, rejected $70,00 (RECEIPT_EXCEEDS_BALANCE), then VES Bs. 2.220,00 at 37,00000000", async ({
    page,
  }) => {
    const { invoiceId } = await seedReceiptFixture(page, {
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
      docDate: "2026-11-16",
    });
    await signInRequest(page.request, "", ADMIN);
    await page.request.post("/api/exchange-rates", {
      headers: { origin: WEB_ORIGIN },
      data: { date: "2026-11-17", rate: "37.00000000" },
    });

    await signIn(page, SEED_USERS.sales);
    await page.goto(`/cobros/nuevo?factura=${invoiceId}`);
    await page.getByLabel("Fecha").fill("16/11/2026");
    await page.getByLabel("Monto").fill("40,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
    await expect(page.getByRole("status")).toHaveText("Cobro emitido.");
    await expect(page.getByText("$ 1,20")).toBeVisible();
    await expect(page.getByText("$ 60,00")).toBeVisible();

    // Criterion 5: $70,00 exceeds $60,00 balance
    await page.goto(`/cobros/nuevo?factura=${invoiceId}`);
    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByLabel("Monto").fill("70,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "El monto aplicado supera el saldo pendiente de la factura.",
    );

    // Edit draft to VES Bs. 2.220,00 and issue
    await page.getByRole("combobox", { name: "Moneda" }).click();
    await page.getByRole("option", { name: "VES (Bs.)" }).click();
    await page.getByLabel("Monto").fill("2220,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
    await expect(page.getByRole("status")).toHaveText("Cobro emitido.");
    await expect(page.getByText("$ 60,00")).toBeVisible();
    await expect(page.getByText("$ 0,00")).toBeVisible();
  });

  test("Criterion 4: VES invoice + USD receipt $20,00 at 36,51230000 -> applies Bs. 730,25, IGTF $0,60", async ({
    page,
  }) => {
    const { invoiceId } = await seedReceiptFixture(page, {
      currency: "VES",
      unitPriceUsdMinor: 5_684,
      rate: "36.51230000",
    });
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/cobros/nuevo?factura=${invoiceId}`);
    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("combobox", { name: "Moneda" }).click();
    await page.getByRole("option", { name: "USD ($)" }).click();
    await page.getByLabel("Monto").fill("20,00");

    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("status")).toHaveText("Cobro emitido.");
    await expect(page.getByText("Bs. 730,25")).toBeVisible();
    await expect(page.getByText("$ 0,60")).toBeVisible();
    await expect(page.getByText("$ 20,60")).toBeVisible();
  });

  test("Criterion 6: shows MISSING_EXCHANGE_RATE alert when no rate exists for receipt date", async ({
    page,
  }) => {
    const { invoiceId } = await seedReceiptFixture(page, {
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
    });
    await signIn(page, SEED_USERS.sales);

    await page.goto(`/cobros/nuevo?factura=${invoiceId}`);
    await page.getByLabel("Fecha").fill("10/11/2026");
    await page.getByLabel("Monto").fill("50,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "No hay una tasa BCV registrada para esa fecha.",
    );
  });
});
