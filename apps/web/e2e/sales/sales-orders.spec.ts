import { expect, test } from "@playwright/test";
import { ADMIN, SEED_USERS, signIn, signInRequest } from "../support/auth.ts";
import { withE2eDatabase } from "../support/database.ts";

const WEB_ORIGIN = `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? 4173}`;

async function seedSalesFixtures(
  page: Parameters<typeof signIn>[0],
  { stockAceiteFive = false }: { stockAceiteFive?: boolean } = {},
) {
  await withE2eDatabase(async (sql) => {
    await sql`truncate table sales.sales_orders, purchasing.goods_receipts, purchasing.purchase_orders, inventory.stock_movements, inventory.stock_balances, exchange_rates.rates, partners.partners, catalog.products restart identity cascade`;
  });

  await signInRequest(page.request, "", ADMIN);
  const headers = { origin: WEB_ORIGIN };

  const customerRes = await page.request.post("/api/customers", {
    headers,
    data: { rif: "J-40987654-3", name: "Abastos La Esquina, C.A." },
  });
  expect(customerRes.status()).toBe(201);
  const customer = (await customerRes.json()) as { id: string };

  const harinaRes = await page.request.post("/api/products", {
    headers,
    data: {
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "BULK",
      salePrice: { minorUnits: 145, currency: "USD" },
      taxRate: "EXEMPT",
    },
  });
  expect(harinaRes.status()).toBe(201);

  const aceiteRes = await page.request.post("/api/products", {
    headers,
    data: {
      sku: "ACE-GIR-1L",
      name: "Aceite de girasol 1 L",
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: 250, currency: "USD" },
      taxRate: "GENERAL",
    },
  });
  expect(aceiteRes.status()).toBe(201);
  const aceite = (await aceiteRes.json()) as { id: string };

  if (stockAceiteFive) {
    const docDate = "2026-11-24";
    const supplierRes = await page.request.post("/api/suppliers", {
      headers,
      data: { rif: "J-30123456-1", name: "Distribuidora Andina, C.A." },
    });
    expect(supplierRes.status()).toBe(201);
    const supplier = (await supplierRes.json()) as { id: string };

    const rateRes = await page.request.post("/api/exchange-rates", {
      headers,
      data: { date: docDate, rate: "36.5" },
    });
    expect(rateRes.status()).toBe(201);

    const poRes = await page.request.post("/api/purchase-orders", {
      headers,
      data: {
        supplierId: supplier.id,
        currency: "USD",
        documentDate: docDate,
        lines: [
          {
            productId: aceite.id,
            quantity: "5",
            unitCost: { minorUnits: 180, currency: "USD" },
          },
        ],
      },
    });
    expect(poRes.status()).toBe(201);
    const po = (await poRes.json()) as { id: string; lines: { id: string }[] };

    const issuePoRes = await page.request.post(`/api/purchase-orders/${po.id}/issue`, {
      headers,
    });
    expect(issuePoRes.status()).toBe(200);

    const grRes = await page.request.post("/api/goods-receipts", {
      headers,
      data: {
        purchaseOrderId: po.id,
        documentDate: docDate,
        supplierInvoiceNumber: "F-0001",
        controlNumber: "00-0001",
        lines: [
          {
            purchaseOrderLineId: po.lines[0]?.id,
            quantity: "5",
            unitCost: { minorUnits: 180, currency: "USD" },
          },
        ],
      },
    });
    expect(grRes.status()).toBe(201);
    const gr = (await grRes.json()) as { id: string };

    const issueGrRes = await page.request.post(`/api/goods-receipts/${gr.id}/issue`, {
      headers,
    });
    expect(issueGrRes.status()).toBe(200);
  }

  await page.context().clearCookies();
  return { customerId: customer.id };
}

test.describe("Pedidos (borradores)", () => {
  test("sales user creates, edits and deletes a draft with default/edited prices and mixed IVA (AC #1, #5)", async ({
    page,
  }) => {
    await seedSalesFixtures(page);
    await signIn(page, SEED_USERS.sales);
    await page.goto("/pedidos");
    await expect(page).toHaveTitle("Pedidos · Cuadre");

    // Navigate to new sales order
    await page.getByRole("link", { name: "Nuevo pedido" }).click();
    await expect(page).toHaveURL(/\/pedidos\/nuevo/);

    // Select customer Abastos La Esquina, C.A.
    await page.getByRole("combobox", { name: "Cliente" }).click();
    await page.getByRole("option", { name: /Abastos La Esquina, C\.A\./ }).click();

    // Add line 1: HAR-PAN-1K 20 x default $ 1,45 (Exento)
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByRole("combobox", { name: "Producto 1" }).click();
    await page.getByRole("option", { name: /HAR-PAN-1K/ }).click();
    await expect(page.getByLabel("Precio unitario 1")).toHaveValue("1,45");
    await page.getByLabel("Cantidad 1").fill("20");

    // Add line 2: ACE-GIR-1L 10 x default $ 2,50 edited to $ 2,40 (16 %)
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByRole("combobox", { name: "Producto 2" }).click();
    await page.getByRole("option", { name: /ACE-GIR-1L/ }).click();
    await expect(page.getByLabel("Precio unitario 2")).toHaveValue("2,50");
    await page.getByLabel("Cantidad 2").fill("10");
    await page.getByLabel("Precio unitario 2").fill("2,40");

    // Live totals check: subtotal $ 53,00, IVA $ 3,84, total $ 56,84
    await expect(page.getByText("$ 53,00")).toBeVisible();
    await expect(page.getByText("$ 3,84")).toBeVisible();
    await expect(page.getByText("$ 56,84")).toBeVisible();

    // Save draft
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    await expect(page).toHaveURL(/\/pedidos/);

    const createdRow = page.getByRole("row", { name: /Abastos La Esquina, C\.A\..*56,84/ }).first();
    await expect(createdRow).toContainText("Borrador");

    // Open draft, edit quantity and remove second line (AC #5)
    await createdRow.getByRole("link").first().click();
    await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]+/);
    await page.getByLabel("Cantidad 1").fill("30");
    await page.getByRole("button", { name: "Quitar línea 2" }).click();
    await expect(page.getByText("$ 43,50").first()).toBeVisible();

    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
    const editedRow = page.getByRole("row", { name: /Abastos La Esquina, C\.A\..*43,50/ }).first();
    await expect(editedRow).toBeVisible();

    // Delete draft via confirmation dialog (AC #5)
    await editedRow.getByRole("link").first().click();
    await page.getByRole("button", { name: "Eliminar borrador" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.getByRole("button", { name: "Eliminar", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador eliminado.");
    await expect(page.getByText("Aún no hay pedidos")).toBeVisible();
  });

  test("shows Existencia 5 in combobox, warns non-blockingly when qty > onHand, and validates $ 0,00 price & future date (AC #2, #3, #4)", async ({
    page,
  }) => {
    await seedSalesFixtures(page, { stockAceiteFive: true });
    await signIn(page, SEED_USERS.sales);
    await page.goto("/pedidos/nuevo");

    await page.getByRole("combobox", { name: "Cliente" }).click();
    await page.getByRole("option", { name: /Abastos La Esquina, C\.A\./ }).click();

    // Tomorrow's DocumentDate -> field error (AC #4)
    await page.getByLabel("Fecha").fill("31/12/2099");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByText("La fecha no puede ser futura.")).toBeVisible();
    await page.getByLabel("Fecha").fill("24/11/2026");

    // Add line with ACE-GIR-1L: combobox shows Existencia 5 (AC #3)
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByRole("combobox", { name: "Producto 1" }).click();
    const aceiteOption = page.getByRole("option", { name: /ACE-GIR-1L.*Existencia 5/ });
    await expect(aceiteOption).toBeVisible();
    await aceiteOption.click();

    // Price $ 0,00 -> field message (AC #2)
    await page.getByLabel("Cantidad 1").fill("10");
    await expect(page.getByText("Supera la existencia disponible (5).")).toBeVisible();
    await page.getByLabel("Precio unitario 1").fill("0,00");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByText("El precio unitario debe ser mayor que $ 0,00.")).toBeVisible();

    // Fix price -> warning stays visible and draft still saves (AC #3)
    await page.getByLabel("Precio unitario 1").fill("2,50");
    await expect(page.getByText("Supera la existencia disponible (5).")).toBeVisible();
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");
  });

  test("warehouse sees list and order read-only; purchasing has no access (AC #6)", async ({
    page,
  }) => {
    const { customerId } = await seedSalesFixtures(page);

    await signInRequest(page.request, "", SEED_USERS.sales);
    const createRes = await page.request.post("/api/sales-orders", {
      headers: { origin: WEB_ORIGIN },
      data: {
        customerId,
        documentDate: "2026-11-24",
        lines: [],
      },
    });
    expect(createRes.status()).toBe(201);
    await page.context().clearCookies();

    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await signIn(page, SEED_USERS.warehouse);
    await page.goto("/pedidos");
    await expect(page.getByRole("link", { name: "Pedidos" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nuevo pedido" })).toBeHidden();

    // Open order read-only (no save/delete buttons, no 403 console errors)
    const firstLink = page.getByRole("table").getByRole("link").first();
    await firstLink.click();
    await expect(page.getByRole("link", { name: "Volver" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardar borrador" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Eliminar borrador" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Emitir" })).toBeHidden();
    expect(consoleErrors).toEqual([]);

    // Purchasing user does not see nav link and gets forbidden alert on direct URL
    await page.context().clearCookies();
    await signIn(page, SEED_USERS.purchasing);
    await page.goto("/pedidos");
    await expect(page.getByRole("link", { name: "Pedidos" })).toBeHidden();
    await expect(page.getByRole("alert")).toContainText(
      "Solo un administrador, ventas o almacén puede ver pedidos.",
    );
  });
});

test.describe("Pedidos (emitir)", () => {
  test("sales user confirms issue of $ 56,84 draft dated 17/11/2026 at 36,51230000 and sees Emitido read-only view with Bs. 2.075,36 (AC #1)", async ({
    page,
  }) => {
    await seedSalesFixtures(page);

    // Seed BCV rate 36,51230000 for 2026-11-17
    await signInRequest(page.request, "", ADMIN);
    const rateRes = await page.request.post("/api/exchange-rates", {
      headers: { origin: WEB_ORIGIN },
      data: { date: "2026-11-17", rate: "36.5123" },
    });
    expect(rateRes.status()).toBe(201);
    await page.context().clearCookies();

    await signIn(page, SEED_USERS.sales);
    await page.goto("/pedidos/nuevo");

    await page.getByRole("combobox", { name: "Cliente" }).click();
    await page.getByRole("option", { name: /Abastos La Esquina, C\.A\./ }).click();
    await page.getByLabel("Fecha").fill("17/11/2026");

    // HAR-PAN-1K 20 x $ 1,45 (Exento)
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByRole("combobox", { name: "Producto 1" }).click();
    await page.getByRole("option", { name: /HAR-PAN-1K/ }).click();
    await page.getByLabel("Cantidad 1").fill("20");

    // ACE-GIR-1L 10 x $ 2,40 (16 %) -> total $ 56,84
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByRole("combobox", { name: "Producto 2" }).click();
    await page.getByRole("option", { name: /ACE-GIR-1L/ }).click();
    await page.getByLabel("Cantidad 2").fill("10");
    await page.getByLabel("Precio unitario 2").fill("2,40");

    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    const draftRow = page
      .getByRole("row", { name: /17\/11\/2026.*Abastos La Esquina, C\.A\..*56,84/ })
      .first();
    await draftRow.getByRole("link").first().click();
    await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]+/);
    const detailUrl = page.url();

    // Dirty form disables Emitir with hint, reverting re-enables Emitir
    await page.getByLabel("Cantidad 1").fill("21");
    await expect(page.getByRole("button", { name: "Emitir" })).toBeDisabled();
    await expect(page.getByText("Guardar borrador antes de emitir.")).toBeVisible();
    await page.getByLabel("Cantidad 1").fill("20");
    await expect(page.getByRole("button", { name: "Emitir" })).toBeEnabled();

    // Cancel confirmation dialog -> stays Borrador
    await page.getByRole("button", { name: "Emitir" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("¿Emitir pedido?");
    await expect(dialog).toContainText("Esta acción no se puede deshacer.");
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Borrador", { exact: true })).toBeVisible();

    // Confirm issue -> stays on detail page in read-only Emitido view with frozen rate & VES equivalent
    await page.getByRole("button", { name: "Emitir" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Emitir", exact: true }).click();

    await expect(page.getByRole("status")).toHaveText("Pedido emitido.");
    await expect(page).toHaveURL(detailUrl);
    const main = page.getByRole("main");
    await expect(main.getByText("Emitido", { exact: true })).toBeVisible();
    await expect(main.getByText("Tasa BCV (congelada)")).toBeVisible();
    await expect(main.getByText("Bs. 36,51230000")).toBeVisible();
    await expect(main.getByText("Equivalente en Bs.")).toBeVisible();
    await expect(main.getByText("Bs. 2.075,36")).toBeVisible();
    await expect(main.getByRole("button", { name: "Guardar borrador" })).toBeHidden();
    await expect(main.getByRole("button", { name: "Eliminar borrador" })).toBeHidden();
    await expect(main.getByRole("button", { name: "Emitir" })).toBeHidden();
    await expect(main.getByRole("link", { name: "Volver" })).toBeVisible();

    // List also displays Emitido badge
    await page.getByRole("link", { name: "Volver" }).click();
    await expect(
      page.getByRole("row", { name: /17\/11\/2026.*Emitido.*56,84/ }).first(),
    ).toBeVisible();
  });

  test("shows EMPTY_DOCUMENT and MISSING_EXCHANGE_RATE messages and keeps order Borrador (AC #2, #4)", async ({
    page,
  }) => {
    await seedSalesFixtures(page);
    await signIn(page, SEED_USERS.sales);
    await page.goto("/pedidos/nuevo");

    await page.getByRole("combobox", { name: "Cliente" }).click();
    await page.getByRole("option", { name: /Abastos La Esquina, C\.A\./ }).click();
    await page.getByLabel("Fecha").fill("17/11/2026");

    // Save 0-line draft
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page
      .getByRole("row", { name: /17\/11\/2026.*Abastos La Esquina, C\.A\./ })
      .first()
      .getByRole("link")
      .first()
      .click();

    // Emitir is enabled on 0-line draft -> surfaces EMPTY_DOCUMENT
    await page.getByRole("button", { name: "Emitir" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Emitir", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "El pedido debe tener al menos una línea para poder emitirlo.",
    );
    await expect(page.getByText("Borrador", { exact: true })).toBeVisible();

    // Add a line, save draft, reopen, and try issuing with no BCV rate -> MISSING_EXCHANGE_RATE
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByRole("combobox", { name: "Producto 1" }).click();
    await page.getByRole("option", { name: /HAR-PAN-1K/ }).click();
    await page.getByLabel("Cantidad 1").fill("10");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByRole("status")).toHaveText("Borrador guardado.");

    await page
      .getByRole("row", { name: /17\/11\/2026.*Abastos La Esquina, C\.A\./ })
      .first()
      .getByRole("link")
      .first()
      .click();

    await page.getByRole("button", { name: "Emitir" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Emitir", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "No hay una tasa BCV registrada para esa fecha.",
    );
    await expect(page.getByText("Borrador", { exact: true })).toBeVisible();
  });
});
