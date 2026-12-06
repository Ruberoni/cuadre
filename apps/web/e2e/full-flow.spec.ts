import { expect, test } from "@playwright/test";
import { formatBcvRate, formatDate, todayCaracas } from "../src/lib/format/index.ts";
import { SEED_USERS, signIn } from "./support/auth.ts";
import { seedDatabase } from "./support/database.ts";

test("full cross-role flow: buy -> stock -> sell -> collect on a fresh seeded database", async ({
  page,
}) => {
  await seedDatabase();

  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  const today = todayCaracas();
  const todayDisplay = formatDate(today);

  // 1. Admin records today's BCV rate (36,55 -> 36,55000000).
  await signIn(page, SEED_USERS.admin);
  await page.goto("/tasas-bcv");
  await expect(page).toHaveTitle("Tasas BCV · Cuadre");

  await page.getByRole("button", { name: "Registrar tasa" }).click();
  const rateDialog = page.getByRole("dialog", { name: "Registrar tasa BCV" });
  await expect(rateDialog.getByLabel("Fecha")).toHaveValue(todayDisplay);
  await rateDialog.getByLabel("Tasa").fill("36,55");
  await rateDialog.getByRole("button", { name: "Guardar tasa" }).click();

  await expect(rateDialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText(`Tasa del ${todayDisplay} registrada.`);
  await expect(page.getByRole("row", { name: new RegExp(todayDisplay) })).toContainText(
    formatBcvRate("36.55"),
  );

  // 2. Purchasing drafts and issues a USD purchase order for ACE-GIR-1L (20 × $ 3,00 = $ 60,00).
  await page.context().clearCookies();
  await signIn(page, SEED_USERS.purchasing);
  await page.goto("/ordenes-de-compra");
  await expect(page).toHaveTitle("Órdenes de compra · Cuadre");

  await page.getByRole("link", { name: "Nueva orden de compra" }).click();
  await expect(page).toHaveURL(/\/ordenes-de-compra\/nueva/);

  await page.getByRole("combobox", { name: "Proveedor" }).click();
  await page.getByRole("option", { name: /Distribuidora Andina, C\.A\./ }).click();

  await page.getByRole("button", { name: "Agregar línea" }).click();
  await page.getByRole("combobox", { name: "Producto 1" }).click();
  await page.getByRole("option", { name: /ACE-GIR-1L/ }).click();
  await page.getByLabel("Cantidad 1").fill("20");
  await page.getByLabel("Costo unitario 1").fill("3,00");
  await expect(page.getByText("$ 60,00").first()).toBeVisible();

  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
  await expect(page).toHaveURL(/\/ordenes-de-compra(\?|$)/);

  const draftPoRow = page
    .getByRole("row", { name: /Distribuidora Andina, C\.A\..*Borrador.*60,00/ })
    .first();
  await draftPoRow.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/ordenes-de-compra\/[0-9a-f-]+$/);
  const purchaseOrderUrl = page.url();

  await page.getByRole("button", { name: "Emitir" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
  await expect(page.getByText("Emitido", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText(formatBcvRate("36.55"))).toBeVisible();

  // 3. Warehouse issues the goods receipt for that purchase order.
  await page.context().clearCookies();
  await signIn(page, SEED_USERS.warehouse);
  await page.goto(purchaseOrderUrl);
  await page.getByRole("link", { name: "Recibir mercancía" }).click();
  await expect(page).toHaveURL(/\/recepciones-de-mercancia\/nueva\?orden=/);

  await page.getByLabel("N.º de factura del proveedor").fill("F-E2E-0001");
  await page.getByLabel("N.º de control").fill("00-E2E-0001");
  await expect(page.getByLabel("Recibido 1")).toHaveValue("20");
  await expect(page.getByLabel("Costo unitario 1")).toHaveValue("3,00");

  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
  await expect(page).toHaveURL(/\/recepciones-de-mercancia\/[0-9a-f-]+$/);

  await page.getByRole("button", { name: "Emitir" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
  await expect(page.getByText("Emitido", { exact: true })).toBeVisible();

  // 4. Kardex shows the updated average cost: (20 × $ 2,50 + 20 × $ 3,00) / 40 = $ 2,75.
  await page.goto("/productos");
  await page.getByRole("searchbox", { name: "Buscar por código o nombre" }).fill("ACE-GIR-1L");
  const productRow = page.getByRole("row", { name: /ACE-GIR-1L/ });
  const onHandLink = productRow.getByRole("link", { name: /Ver kardex de ACE-GIR-1L: 40/ });
  await expect(onHandLink).toHaveText("40");
  await onHandLink.click();

  await expect(page).toHaveURL(/\/kardex\?.*producto=/);
  await expect(page.getByRole("heading", { name: "Kardex" })).toBeVisible();
  const kardexRow = page.getByRole("row", { name: /F-E2E-0001/ });
  await expect(kardexRow).toContainText("20");
  await expect(kardexRow).toContainText("$ 3,00");
  await expect(kardexRow).toContainText("$ 2,75");
  await expect(kardexRow).toContainText("40");

  // 5. Sales drafts and issues a sales order (10 × $ 3,20 = $ 32,00, exempt).
  await page.context().clearCookies();
  await signIn(page, SEED_USERS.sales);
  await page.goto("/pedidos");
  await expect(page).toHaveTitle("Pedidos · Cuadre");

  await page.getByRole("link", { name: "Nuevo pedido" }).click();
  await expect(page).toHaveURL(/\/pedidos\/nuevo/);

  await page.getByRole("combobox", { name: "Cliente" }).click();
  await page.getByRole("option", { name: /Abastos La Esquina, C\.A\./ }).click();

  await page.getByRole("button", { name: "Agregar línea" }).click();
  await page.getByRole("combobox", { name: "Producto 1" }).click();
  await page.getByRole("option", { name: /ACE-GIR-1L/ }).click();
  await page.getByLabel("Cantidad 1").fill("10");
  await expect(page.getByText("$ 32,00").first()).toBeVisible();

  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
  await expect(page).toHaveURL(/\/pedidos(\?|$)/);

  const draftSoRow = page
    .getByRole("row", { name: /Abastos La Esquina, C\.A\..*Borrador.*32,00/ })
    .first();
  await draftSoRow.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]+$/);

  await page.getByRole("button", { name: "Emitir" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
  await expect(page.getByText("Emitido", { exact: true })).toBeVisible();

  // 6. Sales drafts and issues a USD invoice from the issued sales order.
  await page.getByRole("link", { name: "Facturar" }).click();
  await expect(page).toHaveURL(/\/facturas\/nueva\?pedido=/);

  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
  await expect(page).toHaveURL(/\/facturas\/[0-9a-f-]+$/);
  const invoiceUrl = page.url();

  await page.getByRole("button", { name: "Emitir" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
  await expect(page.getByRole("status")).toHaveText("Factura 00000003 emitida.");
  await expect(page.getByText("$ 32,00").first()).toBeVisible();
  await expect(page.getByText(/IGTF/i)).toHaveCount(0);

  // 7. Sales records a USD receipt for the full amount ($ 32,00 -> IGTF 3 % = $ 0,96, total $ 32,96).
  await page.getByRole("link", { name: "Registrar cobro" }).click();
  await expect(page).toHaveURL(/\/cobros\/nuevo\?factura=/);

  await page.getByLabel("Monto").fill("32,00");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

  await page.getByRole("button", { name: "Emitir" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Emitir" }).click();
  await expect(page.getByRole("status")).toHaveText("Cobro emitido.");
  await expect(page.getByText("IGTF (3 %)")).toBeVisible();
  await expect(page.getByText("$ 0,96")).toBeVisible();
  await expect(page.getByText("$ 32,96")).toBeVisible();
  await expect(page.getByText("$ 0,00")).toBeVisible();

  // Invoice detail confirms $ 0,00 balance and no remaining "Registrar cobro" action.
  await page.goto(invoiceUrl);
  await expect(page.getByText("$ 0,00")).toBeVisible();
  await expect(page.getByRole("link", { name: "Registrar cobro" })).toHaveCount(0);

  // 8. Purchasing verifies the payable for the goods receipt appears in Saldos pendientes.
  await page.context().clearCookies();
  await signIn(page, SEED_USERS.purchasing);
  await page.goto("/saldos-pendientes");
  await expect(page.getByRole("heading", { name: "Saldos pendientes" })).toBeVisible();

  const payableRow = page.getByRole("row", { name: /F-E2E-0001/ });
  await expect(payableRow).toContainText("Distribuidora Andina, C.A.");
  await expect(payableRow).toContainText("$ 60,00");

  expect(errors).toEqual([]);
});
