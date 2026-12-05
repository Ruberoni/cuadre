import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { ADMIN, SEED_USERS, signIn, signInRequest } from "../support/auth.ts";
import { resetDatabase } from "../support/database.ts";

const WEB_ORIGIN = `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}`;

async function post<T>(
  request: APIRequestContext,
  path: string,
  data?: unknown,
  expectedStatus = 201,
): Promise<T> {
  const response = await request.post(path, {
    headers: { origin: WEB_ORIGIN },
    ...(data === undefined ? {} : { data }),
  });
  expect(response.status(), `${path} -> ${response.status()}`).toBe(expectedStatus);
  return (response.status() === 204 ? undefined : await response.json()) as T;
}

type Id = { id: string };

/**
 * Seeds the balances scenario through the API as admin: a USD invoice with a partial receipt
 * ($ 56,84 with $ 20,00 collected), a VES invoice with an open balance (Bs. 1.345,06), a fully
 * settled invoice and a goods receipt with a partial payment.
 */
async function seedBalances(page: Page): Promise<void> {
  await resetDatabase();
  await signInRequest(page.request, "", ADMIN);
  const request = page.request;

  await post(request, "/api/exchange-rates", { date: "2026-11-17", rate: "36.50000000" });
  await post(request, "/api/exchange-rates", { date: "2026-11-16", rate: "36.35297297" });

  const customer = await post<Id>(request, "/api/customers", {
    rif: "J-40987654-3",
    name: "Abastos La Esquina, C.A.",
  });
  const supplier = await post<Id>(request, "/api/suppliers", {
    rif: "J-30123456-1",
    name: "Distribuidora Andina, C.A.",
  });
  const product = await post<Id>(request, "/api/products", {
    sku: "HAR-PAN-1K",
    name: "Harina de maíz precocida 1 kg",
    unitOfMeasure: "UNIT",
    salePrice: { minorUnits: 5684, currency: "USD" },
    taxRate: "EXEMPT",
  });

  async function receiveStock(
    supplierInvoiceNumber: string,
    quantity: string,
    unitCostMinor: number,
  ) {
    const po = await post<{ id: string; lines: { id: string }[] }>(
      request,
      "/api/purchase-orders",
      {
        supplierId: supplier.id,
        currency: "USD",
        documentDate: "2026-11-17",
        lines: [
          {
            productId: product.id,
            quantity,
            unitCost: { minorUnits: unitCostMinor, currency: "USD" },
          },
        ],
      },
    );
    await post(request, `/api/purchase-orders/${po.id}/issue`, undefined, 200);
    const line = po.lines[0];
    if (line === undefined) throw new Error("Missing purchase order line");
    const receipt = await post<Id>(request, "/api/goods-receipts", {
      purchaseOrderId: po.id,
      documentDate: "2026-11-17",
      supplierInvoiceNumber,
      controlNumber: `C-${supplierInvoiceNumber}`,
      lines: [
        {
          purchaseOrderLineId: line.id,
          quantity,
          unitCost: { minorUnits: unitCostMinor, currency: "USD" },
        },
      ],
    });
    await post(request, `/api/goods-receipts/${receipt.id}/issue`, undefined, 200);
    return receipt;
  }

  async function issueInvoice(options: {
    documentDate: string;
    currency: "USD" | "VES";
    unitPriceUsdMinor: number;
  }): Promise<{ id: string; invoiceNumber: string }> {
    const order = await post<Id>(request, "/api/sales-orders", {
      customerId: customer.id,
      documentDate: options.documentDate,
      lines: [
        {
          productId: product.id,
          quantity: "1",
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    });
    await post(request, `/api/sales-orders/${order.id}/issue`, undefined, 200);
    const invoice = await post<Id>(request, "/api/invoices", {
      salesOrderId: order.id,
      currency: options.currency,
      documentDate: options.documentDate,
    });
    return post<{ id: string; invoiceNumber: string }>(
      request,
      `/api/invoices/${invoice.id}/issue`,
      undefined,
      200,
    );
  }

  async function recordReceipt(invoiceId: string, amountMinor: number, currency: "USD" | "VES") {
    const receipt = await post<Id>(request, "/api/receipts", {
      invoiceId,
      documentDate: "2026-11-17",
      currency,
      amountMinor,
    });
    await post(request, `/api/receipts/${receipt.id}/issue`, undefined, 200);
  }

  // Stock (settled right away so it does not show up as a payable).
  const stock = await receiveStock("F-STOCK-1", "10", 100);
  const stockPayment = await post<Id>(request, "/api/payments", {
    goodsReceiptId: stock.id,
    documentDate: "2026-11-17",
    currency: "USD",
    amountMinor: 1000,
  });
  await post(request, `/api/payments/${stockPayment.id}/issue`, undefined, 200);

  // Criterion 1: $ 56,84 invoice, $ 20,00 receipt, $ 36,84 left.
  const usd = await issueInvoice({
    documentDate: "2026-11-17",
    currency: "USD",
    unitPriceUsdMinor: 5684,
  });
  expect(usd.invoiceNumber).toBe("00000001");
  await recordReceipt(usd.id, 2000, "USD");

  // Criterion 2: a VES invoice with Bs. 1.345,06 left (3700 × 36,35297297).
  await issueInvoice({
    documentDate: "2026-11-16",
    currency: "VES",
    unitPriceUsdMinor: 3700,
  });

  // Criterion 3: fully settled afterwards, so it must not appear.
  const settled = await issueInvoice({
    documentDate: "2026-11-17",
    currency: "USD",
    unitPriceUsdMinor: 1000,
  });
  expect(settled.invoiceNumber).toBe("00000003");
  await recordReceipt(settled.id, 1000, "USD");

  // Payable side: $ 100,00 goods receipt with $ 40,00 paid, $ 60,00 left.
  const payable = await receiveStock("F-0001", "1", 10_000);
  const payment = await post<Id>(request, "/api/payments", {
    goodsReceiptId: payable.id,
    documentDate: "2026-11-17",
    currency: "USD",
    amountMinor: 4000,
  });
  await post(request, `/api/payments/${payment.id}/issue`, undefined, 200);
}

test.describe("Outstanding balances (Saldos pendientes)", () => {
  test("Criterion 1: an invoice with a partial receipt shows its total and the balance left", async ({
    page,
  }) => {
    await seedBalances(page);
    await signIn(page, SEED_USERS.admin);
    await page.goto("/saldos-pendientes");

    const receivables = page.getByRole("region", { name: "Por cobrar" });
    const row = receivables.getByRole("row").filter({ hasText: "00000001" });

    await expect(row).toContainText("Abastos La Esquina, C.A.");
    await expect(row).toContainText("$ 56,84");
    await expect(row).toContainText("$ 36,84");
  });

  test("Criterion 2: the USD and VES totals show separately", async ({ page }) => {
    await seedBalances(page);
    await signIn(page, SEED_USERS.admin);
    await page.goto("/saldos-pendientes");

    const receivables = page.getByRole("region", { name: "Por cobrar" });
    await expect(receivables.getByText("Total por cobrar")).toBeVisible();
    await expect(receivables.getByRole("definition")).toHaveText([
      /^\$\s36,84$/,
      /^Bs\.\s1\.345,06$/,
    ]);
    await expect(receivables.getByRole("row").filter({ hasText: "00000002" })).toContainText(
      "Bs. 1.345,06",
    );
  });

  test("Criterion 3: a fully settled document does not appear", async ({ page }) => {
    await seedBalances(page);
    await signIn(page, SEED_USERS.admin);
    await page.goto("/saldos-pendientes");

    await expect(page.getByRole("region", { name: "Por cobrar" })).toBeVisible();
    await expect(page.getByText("00000003")).toHaveCount(0);
  });

  test("Criterion 4: sales sees receivables only, purchasing payables only, warehouse is denied", async ({
    page,
  }) => {
    await seedBalances(page);

    await signIn(page, SEED_USERS.sales);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("heading", { name: "Por cobrar" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Por pagar" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "00000001" })).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, SEED_USERS.purchasing);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("heading", { name: "Por pagar" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Por cobrar" })).toHaveCount(0);
    const payableRow = page.getByRole("row").filter({ hasText: "F-0001" });
    await expect(payableRow).toContainText("$ 100,00");
    await expect(payableRow).toContainText("$ 60,00");

    await page.context().clearCookies();
    await signIn(page, SEED_USERS.warehouse);
    await page.goto("/saldos-pendientes");
    await expect(page.getByRole("alert")).toContainText(
      "Solo un administrador, ventas o compras puede ver los saldos pendientes.",
    );
    await expect(page.getByRole("heading", { name: "Por cobrar" })).toHaveCount(0);
  });
});
