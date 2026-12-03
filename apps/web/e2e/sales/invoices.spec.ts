import { expect, test } from "@playwright/test";
import { SEED_USERS, signIn } from "../support/auth.ts";
import { resetDatabase } from "../support/database.ts";
import { seedInvoiceFixtures } from "./invoice-fixtures.ts";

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
