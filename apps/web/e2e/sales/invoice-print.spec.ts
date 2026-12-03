import { expect, test } from "@playwright/test";
import { SEED_USERS, signIn } from "../support/auth.ts";
import { seedInvoiceFixtures } from "./invoice-fixtures.ts";

test.describe("Invoice print view", () => {
  test("prints USD invoice 00000001 with business info, frozen customer, VES equivalent, rate, non-fiscal notice and no app chrome", async ({
    page,
  }) => {
    const { salesOrderId, docDate, headers } = await seedInvoiceFixtures(page);

    const invRes = await page.request.post("/api/invoices", {
      headers,
      data: { salesOrderId, currency: "USD", documentDate: docDate },
    });
    expect(invRes.status()).toBe(201);
    const inv = (await invRes.json()) as { id: string };
    expect((await page.request.post(`/api/invoices/${inv.id}/issue`, { headers })).status()).toBe(
      200,
    );

    await signIn(page, SEED_USERS.sales);
    await page.goto(`/facturas/${inv.id}`);

    await expect(page.getByRole("button", { name: "Imprimir" })).toBeVisible();

    await page.emulateMedia({ media: "print" });

    // Business data (configured in API)
    await expect(page.getByText("Distribuidora Cuadre, C.A.")).toBeVisible();
    await expect(page.getByText("RIF: J-50123456-6")).toBeVisible();
    await expect(page.getByText("Av. Principal de Los Cortijos, Caracas")).toBeVisible();

    // Invoice number, date, frozen customer
    await expect(page.getByText("Factura n.º 00000001")).toBeVisible();
    await expect(page.getByText("Fecha: 17/11/2026")).toBeVisible();
    await expect(page.getByText("Abastos La Esquina, C.A. (J-40987654-3)")).toBeVisible();

    // Lines, IVA, totals, frozen rate, VES equivalent
    await expect(page.getByText(/HAR-PAN-1K/)).toBeVisible();
    await expect(page.getByText(/ACE-GIR-1L/)).toBeVisible();
    await expect(page.getByText("$ 3,84")).toBeVisible();
    await expect(page.getByText("$ 56,84").first()).toBeVisible();
    await expect(page.getByText("Bs. 2.075,36")).toBeVisible();
    await expect(page.locator("#contenido").getByText("Bs. 36,51230000")).toBeVisible();

    // Non-fiscal notice & no IGTF
    await expect(page.getByText("Documento no fiscal — sin valor tributario.")).toBeVisible();
    await expect(page.getByText(/IGTF/i)).toHaveCount(0);

    // App chrome and interactive/screen-only elements hidden in print
    await expect(page.locator("aside")).not.toBeVisible();
    await expect(page.locator("header")).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Imprimir" })).not.toBeVisible();
    await expect(page.getByRole("link", { name: "Volver" })).not.toBeVisible();
    await expect(page.getByText("Saldo pendiente")).not.toBeVisible();
    await expect(page.getByRole("link", { name: "17/11/2026" })).not.toBeVisible();
  });

  test("prints VES invoice in Bs. with no USD equivalent and with non-fiscal notice", async ({
    page,
  }) => {
    const { salesOrderId, docDate, headers } = await seedInvoiceFixtures(page);

    const invRes = await page.request.post("/api/invoices", {
      headers,
      data: { salesOrderId, currency: "VES", documentDate: docDate },
    });
    expect(invRes.status()).toBe(201);
    const inv = (await invRes.json()) as { id: string };
    expect((await page.request.post(`/api/invoices/${inv.id}/issue`, { headers })).status()).toBe(
      200,
    );

    await signIn(page, SEED_USERS.sales);
    await page.goto(`/facturas/${inv.id}`);
    await page.emulateMedia({ media: "print" });

    await expect(page.getByText("Bs. 2.075,31").first()).toBeVisible();
    await expect(page.locator("#contenido").getByText("Bs. 36,51230000")).toBeVisible();
    await expect(page.getByText("Documento no fiscal — sin valor tributario.")).toBeVisible();
    await expect(page.getByText("Equivalente en Bs.")).toHaveCount(0);
    await expect(page.getByText(/\$\s/)).toHaveCount(0);
    await expect(page.getByText(/IGTF/i)).toHaveCount(0);
  });

  test("paginates a 40-line invoice without clipping or splitting rows", async ({ page }) => {
    const { customerId, harinaId, docDate, headers } = await seedInvoiceFixtures(page);

    const fortyLines = Array.from({ length: 40 }, () => ({
      productId: harinaId,
      quantity: "1",
      unitPrice: { minorUnits: 145, currency: "USD" as const },
    }));
    const soRes = await page.request.post("/api/sales-orders", {
      headers,
      data: { customerId, documentDate: docDate, lines: fortyLines },
    });
    expect(soRes.status()).toBe(201);
    const so = (await soRes.json()) as { id: string };
    expect(
      (await page.request.post(`/api/sales-orders/${so.id}/issue`, { headers })).status(),
    ).toBe(200);

    const invRes = await page.request.post("/api/invoices", {
      headers,
      data: { salesOrderId: so.id, currency: "USD", documentDate: docDate },
    });
    expect(invRes.status()).toBe(201);
    const inv = (await invRes.json()) as { id: string };
    expect((await page.request.post(`/api/invoices/${inv.id}/issue`, { headers })).status()).toBe(
      200,
    );

    await signIn(page, SEED_USERS.sales);
    await page.goto(`/facturas/${inv.id}`);
    await page.emulateMedia({ media: "print" });

    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(40);

    const printLayout = await page.evaluate(() => {
      const container = document.querySelector('[data-slot="table-container"]');
      const outerWrapper = container?.parentElement;
      const thead = document.querySelector("thead");
      const firstRow = document.querySelector("tbody tr");
      return {
        containerOverflow: container ? getComputedStyle(container).overflow : null,
        outerOverflow: outerWrapper ? getComputedStyle(outerWrapper).overflow : null,
        theadDisplay: thead ? getComputedStyle(thead).display : null,
        rowBreakInside: firstRow ? getComputedStyle(firstRow).breakInside : null,
      };
    });

    expect(printLayout.containerOverflow).toBe("visible");
    expect(printLayout.outerOverflow).toBe("visible");
    expect(printLayout.theadDisplay).toBe("table-header-group");
    expect(printLayout.rowBreakInside).toBe("avoid");
  });

  test("does not show Imprimir button or non-fiscal notice on a draft invoice", async ({
    page,
  }) => {
    const { salesOrderId, docDate, headers } = await seedInvoiceFixtures(page);

    const invRes = await page.request.post("/api/invoices", {
      headers,
      data: { salesOrderId, currency: "USD", documentDate: docDate },
    });
    expect(invRes.status()).toBe(201);
    const inv = (await invRes.json()) as { id: string };

    // Warehouse/purchasing cannot read invoices; sign in as sales and check draft
    await signIn(page, SEED_USERS.sales);
    await page.goto(`/facturas/${inv.id}`);

    await expect(page.getByRole("button", { name: "Imprimir" })).toHaveCount(0);
    await page.emulateMedia({ media: "print" });
    await expect(page.getByText("Documento no fiscal — sin valor tributario.")).toHaveCount(0);
  });
});
