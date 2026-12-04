import { expect, type Page, test } from "@playwright/test";
import { SEED_USERS, signIn } from "../support/auth.ts";
import { createIssuedGoodsReceipt } from "../support/goods-receipts.ts";

async function openNewPayment(page: Page, goodsReceiptId: string): Promise<void> {
  await page.goto(`/pagos/nuevo?recepcion=${goodsReceiptId}`);
}

async function saveDraftAndIssue(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
  await page.getByRole("button", { name: "Emitir" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
}

async function payUsd100(page: Page, goodsReceiptId: string): Promise<void> {
  await openNewPayment(page, goodsReceiptId);
  await page.getByLabel("Fecha").fill("17/11/2026");
  await page.getByLabel("Monto").fill("100,00");
  await saveDraftAndIssue(page);
  await expect(page.getByRole("status")).toHaveText("Pago emitido.");
}

test.describe("Payments (Pagos)", () => {
  test("Criterion 1: goods receipt $226.00 settled by USD payment $100.00 -> balance $126.00 and no IGTF", async ({
    page,
  }) => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(page);
    await signIn(page, SEED_USERS.purchasing);

    await payUsd100(page, goodsReceiptId);

    await expect(page.getByText("Monto aplicado a la recepción")).toBeVisible();
    await expect(page.getByText("$ 126,00")).toBeVisible();
    await expect(page.getByText("IGTF")).toHaveCount(0);

    // The goods receipt detail shows the payment and the updated payable balance.
    await page.goto(`/recepciones-de-mercancia/${goodsReceiptId}`);
    await expect(page.getByRole("heading", { name: "Pagos" })).toBeVisible();
    await expect(page.getByRole("table").last()).toContainText("$ 100,00");
    await expect(page.getByText("$ 126,00")).toBeVisible();
  });

  test("Criterion 2: balance $126.00, VES payment Bs. 4,600.55 at 36.51230000 -> applies $126.00, balance $0.00", async ({
    page,
  }) => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(page);
    await signIn(page, SEED_USERS.purchasing);

    await payUsd100(page, goodsReceiptId);

    await page.goto(`/recepciones-de-mercancia/${goodsReceiptId}`);
    await page.getByRole("link", { name: "Registrar pago" }).click();
    await expect(page).toHaveURL(new RegExp(`/pagos/nuevo\\?recepcion=${goodsReceiptId}`));

    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("combobox", { name: "Moneda" }).click();
    await page.getByRole("option", { name: "VES (Bs.)" }).click();
    await page.getByLabel("Monto").fill("4600,55");
    await saveDraftAndIssue(page);

    await expect(page.getByRole("status")).toHaveText("Pago emitido.");
    await expect(page.getByText("$ 126,00")).toBeVisible();
    await expect(page.getByText("$ 0,00")).toBeVisible();
  });

  test("Criterion 3: a payment above the balance shows PAYMENT_EXCEEDS_BALANCE", async ({
    page,
  }) => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(page);
    await signIn(page, SEED_USERS.purchasing);

    await payUsd100(page, goodsReceiptId);

    await page.goto(`/recepciones-de-mercancia/${goodsReceiptId}`);
    await page.getByRole("link", { name: "Registrar pago" }).click();
    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByLabel("Monto").fill("130,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    await page.getByRole("button", { name: "Emitir" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();

    await expect(page.getByRole("alert")).toContainText(
      "El monto aplicado supera el saldo pendiente de la recepción de mercancía.",
    );
  });

  test("Criterion 4: a USD payment with no rate for its date shows MISSING_EXCHANGE_RATE", async ({
    page,
  }) => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(page, { docDate: "2026-11-16" });
    await signIn(page, SEED_USERS.purchasing);

    await openNewPayment(page, goodsReceiptId);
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

  test("keeps a VES goods receipt's balance in VES when paying in USD", async ({ page }) => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(page, { currency: "VES" });
    await signIn(page, SEED_USERS.purchasing);

    await openNewPayment(page, goodsReceiptId);
    await page.getByLabel("Fecha").fill("17/11/2026");
    await page.getByRole("combobox", { name: "Moneda" }).click();
    await page.getByRole("option", { name: "USD ($)" }).click();
    await page.getByLabel("Monto").fill("5,00");
    await saveDraftAndIssue(page);

    await expect(page.getByRole("status")).toHaveText("Pago emitido.");
    await expect(page.getByText("Bs. 182,56")).toBeVisible();
    await expect(page.getByText("Bs. 43,44")).toBeVisible();
  });

  test("Criterion 5: a sales user gets 403 on payments", async ({ page }) => {
    await createIssuedGoodsReceipt(page);
    await signIn(page, SEED_USERS.sales);

    await page.goto("/pagos");
    await expect(page.getByRole("alert")).toContainText(
      "Solo un administrador o compras puede ver pagos.",
    );

    const response = await page.request.get("/api/payments");
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ code: "FORBIDDEN" });
  });
});
