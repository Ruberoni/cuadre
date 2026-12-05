import { expect, type Page, test } from "@playwright/test";
import { ADMIN, SEED_USERS, signIn, signInRequest } from "../support/auth.ts";
import { resetDatabase } from "../support/database.ts";

const WEB_ORIGIN = `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}`;
const DOC_DATE = "2026-11-20";
const RATE = "36.51085776";

async function seedBaseEntities(page: Page) {
  await resetDatabase();
  await signInRequest(page.request, "", ADMIN);
  const headers = { origin: WEB_ORIGIN };

  expect(
    (
      await page.request.post("/api/exchange-rates", {
        headers,
        data: { date: DOC_DATE, rate: RATE },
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
      salePrice: { minorUnits: 5684, currency: "USD" },
      taxRate: "EXEMPT",
    },
  });
  expect(productRes.status()).toBe(201);
  const product = (await productRes.json()) as { id: string };

  return { headers, customerId: customer.id, supplierId: supplier.id, productId: product.id };
}

async function createAndIssueGoodsReceipt(
  page: Page,
  headers: Record<string, string>,
  options: {
    supplierId: string;
    productId: string;
    currency: "USD" | "VES";
    quantity: string;
    unitCostMinor: number;
    supplierInvoiceNumber: string;
    controlNumber: string;
  },
): Promise<{ id: string }> {
  const poRes = await page.request.post("/api/purchase-orders", {
    headers,
    data: {
      supplierId: options.supplierId,
      currency: options.currency,
      documentDate: DOC_DATE,
      lines: [
        {
          productId: options.productId,
          quantity: options.quantity,
          unitCost: { minorUnits: options.unitCostMinor, currency: options.currency },
        },
      ],
    },
  });
  expect(poRes.status()).toBe(201);
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const poLine0 = po.lines[0];
  if (!poLine0) throw new Error("Missing PO line");
  expect(
    (await page.request.post(`/api/purchase-orders/${po.id}/issue`, { headers })).status(),
  ).toBe(200);

  const grRes = await page.request.post("/api/goods-receipts", {
    headers,
    data: {
      purchaseOrderId: po.id,
      documentDate: DOC_DATE,
      supplierInvoiceNumber: options.supplierInvoiceNumber,
      controlNumber: options.controlNumber,
      lines: [
        {
          purchaseOrderLineId: poLine0.id,
          quantity: options.quantity,
          unitCost: { minorUnits: options.unitCostMinor, currency: options.currency },
        },
      ],
    },
  });
  expect(grRes.status()).toBe(201);
  const gr = (await grRes.json()) as { id: string };
  expect(
    (await page.request.post(`/api/goods-receipts/${gr.id}/issue`, { headers })).status(),
  ).toBe(200);
  return { id: gr.id };
}

async function createAndIssueInvoice(
  page: Page,
  headers: Record<string, string>,
  options: {
    customerId: string;
    productId: string;
    currency: "USD" | "VES";
    unitPriceUsdMinor: number;
  },
): Promise<{ id: string; invoiceNumber: string }> {
  const soRes = await page.request.post("/api/sales-orders", {
    headers,
    data: {
      customerId: options.customerId,
      documentDate: DOC_DATE,
      lines: [
        {
          productId: options.productId,
          quantity: "1",
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    },
  });
  expect(soRes.status()).toBe(201);
  const so = (await soRes.json()) as { id: string };
  expect((await page.request.post(`/api/sales-orders/${so.id}/issue`, { headers })).status()).toBe(
    200,
  );

  const invRes = await page.request.post("/api/invoices", {
    headers,
    data: { salesOrderId: so.id, currency: options.currency, documentDate: DOC_DATE },
  });
  expect(invRes.status()).toBe(201);
  const inv = (await invRes.json()) as { id: string };
  const issueRes = await page.request.post(`/api/invoices/${inv.id}/issue`, { headers });
  expect(issueRes.status()).toBe(200);
  const issued = (await issueRes.json()) as { id: string; invoiceNumber: string };
  return { id: issued.id, invoiceNumber: issued.invoiceNumber };
}

async function createAndIssueReceipt(
  page: Page,
  headers: Record<string, string>,
  options: { invoiceId: string; currency: "USD" | "VES"; amountMinor: number },
) {
  const res = await page.request.post("/api/receipts", {
    headers,
    data: {
      invoiceId: options.invoiceId,
      documentDate: DOC_DATE,
      currency: options.currency,
      amountMinor: options.amountMinor,
    },
  });
  expect(res.status()).toBe(201);
  const receipt = (await res.json()) as { id: string };
  expect((await page.request.post(`/api/receipts/${receipt.id}/issue`, { headers })).status()).toBe(
    200,
  );
}

test.describe("outstanding balances", () => {
  test("shows invoice 00000001 of $ 56,84 with a $ 20,00 receipt as balance $ 36,84", async ({
    page,
  }) => {
    const { headers, customerId, supplierId, productId } = await seedBaseEntities(page);
    await createAndIssueGoodsReceipt(page, headers, {
      supplierId,
      productId,
      currency: "USD",
      quantity: "10",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-0001",
      controlNumber: "00-0001",
    });

    const inv = await createAndIssueInvoice(page, headers, {
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 5684,
    });
    expect(inv.invoiceNumber).toBe("00000001");
    await createAndIssueReceipt(page, headers, {
      invoiceId: inv.id,
      currency: "USD",
      amountMinor: 2000,
    });

    await signIn(page, ADMIN);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("heading", { name: "Saldos pendientes" })).toBeVisible();

    const row = page.getByRole("row", { name: /00000001/ });
    await expect(row).toContainText("Abastos La Esquina, C.A.");
    await expect(row).toContainText("20/11/2026");
    await expect(row).toContainText("USD");
    await expect(row).toContainText("$ 56,84");
    await expect(row).toContainText("$ 36,84");
  });

  test("shows separate USD ($ 36,84) and VES (Bs. 1.345,06) receivable totals", async ({
    page,
  }) => {
    const { headers, customerId, supplierId, productId } = await seedBaseEntities(page);
    await createAndIssueGoodsReceipt(page, headers, {
      supplierId,
      productId,
      currency: "USD",
      quantity: "10",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-0001",
      controlNumber: "00-0001",
    });

    const usdInv = await createAndIssueInvoice(page, headers, {
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 5684,
    });
    await createAndIssueReceipt(page, headers, {
      invoiceId: usdInv.id,
      currency: "USD",
      amountMinor: 2000,
    });

    // $ 36.84 * 36.51085776 = Bs. 1.345,06
    await createAndIssueInvoice(page, headers, {
      customerId,
      productId,
      currency: "VES",
      unitPriceUsdMinor: 3684,
    });

    await signIn(page, ADMIN);
    await page.goto("/saldos-pendientes");

    const usdTotalCard = page.getByText("Total USD", { exact: true }).locator("..");
    const vesTotalCard = page.getByText("Total VES", { exact: true }).locator("..");
    await expect(usdTotalCard).toContainText("$ 36,84");
    await expect(vesTotalCard).toContainText("Bs. 1.345,06");
    await expect(page.getByRole("row", { name: /00000001/ })).toContainText("$ 36,84");
    await expect(page.getByRole("row", { name: /00000002/ })).toContainText("Bs. 1.345,06");
  });

  test("omits a fully settled document from outstanding balances", async ({ page }) => {
    const { headers, customerId, supplierId, productId } = await seedBaseEntities(page);
    await createAndIssueGoodsReceipt(page, headers, {
      supplierId,
      productId,
      currency: "USD",
      quantity: "10",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-0001",
      controlNumber: "00-0001",
    });

    const inv = await createAndIssueInvoice(page, headers, {
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 5684,
    });
    await createAndIssueReceipt(page, headers, {
      invoiceId: inv.id,
      currency: "USD",
      amountMinor: 5684,
    });

    await signIn(page, ADMIN);
    await page.goto("/saldos-pendientes");

    await expect(page.getByText("Sin saldos pendientes por cobrar")).toBeVisible();
    await expect(page.getByRole("row", { name: /00000001/ })).toHaveCount(0);
  });

  test("enforces role visibility: sales sees receivable only, purchasing sees payable with all fields, warehouse sees forbidden, admin switches tabs", async ({
    page,
  }) => {
    const { headers, customerId, supplierId, productId } = await seedBaseEntities(page);
    await createAndIssueGoodsReceipt(page, headers, {
      supplierId,
      productId,
      currency: "USD",
      quantity: "5",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-PROV-99",
      controlNumber: "00-0099",
    });
    await createAndIssueInvoice(page, headers, {
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 5684,
    });

    // Sales: receivable only
    await page.context().clearCookies();
    await signIn(page, SEED_USERS.sales);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("heading", { name: "Por cobrar" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Por pagar" })).toHaveCount(0);
    await expect(page.getByRole("row", { name: /00000001/ })).toBeVisible();

    // Purchasing: payable only, verifying all per-document fields
    await page.context().clearCookies();
    await signIn(page, SEED_USERS.purchasing);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("heading", { name: "Por pagar" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Por cobrar" })).toHaveCount(0);
    const payableRow = page.getByRole("row", { name: /F-PROV-99/ });
    await expect(payableRow).toContainText("Distribuidora Andina, C.A.");
    await expect(payableRow).toContainText("F-PROV-99");
    await expect(payableRow).toContainText("20/11/2026");
    await expect(payableRow).toContainText("USD");
    await expect(payableRow).toContainText("$ 50,00");

    // Warehouse: forbidden alert
    await page.context().clearCookies();
    await signIn(page, SEED_USERS.warehouse);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("alert")).toContainText(
      "Solo un administrador, ventas o compras puede ver saldos pendientes.",
    );

    // Admin: switches between Por cobrar and Por pagar tabs
    await page.context().clearCookies();
    await signIn(page, ADMIN);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("tab", { name: "Por cobrar" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("row", { name: /00000001/ })).toBeVisible();

    await page.getByRole("tab", { name: "Por pagar" }).click();
    await expect(page).toHaveURL(/vista=por-pagar/);
    await expect(page.getByRole("row", { name: /F-PROV-99/ })).toBeVisible();
  });
});
