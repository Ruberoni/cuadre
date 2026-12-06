import { money, parseQuantity, parseRate } from "@cuadre/shared-kernel";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { expectAllowedRoles, type Sessions, signInAll } from "../../../../test/roles.ts";
import { createTestApp } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { createDb } from "../../../db/client.ts";
import { createInventoryModule } from "../../inventory/index.ts";

const { db, close } = createDb(testDatabaseUrl());
const testApp = createTestApp(db);
const { app } = testApp;
/** A signed-in admin's cookie and origin, renewed after each reset. */
let session: Record<string, string> = {};
const get = (path: string) => app.request(path, { headers: session });

const flour = {
  sku: "HAR-PAN-1K",
  name: "Harina de maíz precocida 1 kg",
  unitOfMeasure: "BULK",
  salePrice: { minorUnits: 145, currency: "USD" },
  taxRate: "EXEMPT",
};

const post = (body: unknown) =>
  app.request("/api/products", {
    method: "POST",
    headers: { ...session, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const put = (id: string, body: unknown) =>
  app.request(`/api/products/${id}`, {
    method: "PUT",
    headers: { ...session, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const postJson = (path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { ...session, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

type Page = { items: { sku: string }[]; total: number; page: number; pageSize: number };
const getPage = async (query = ""): Promise<Page> =>
  (await (await get(`/api/products${query}`)).json()) as Page;
const skusOf = (page: Page) => page.items.map((item) => item.sku);

let sessions: Sessions;

beforeAll(async () => {
  sessions = await signInAll(db, testApp);
  session = sessions.admin;
});
beforeEach(async () => {
  await resetDatabase(db);
  session = sessions.admin;
});
afterAll(close);

describe("POST /api/products", () => {
  it("creates the product and answers 201 with money as integer minor units", async () => {
    const res = await post(flour);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: expect.any(String),
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "BULK",
      salePrice: { minorUnits: 145, currency: "USD" },
      taxRate: "EXEMPT",
      onHand: "0",
    });
  });

  it("answers 409 SKU_ALREADY_EXISTS with the stored code when it is taken", async () => {
    await post(flour);

    const res = await post({ ...flour, sku: "har-pan-1k" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "SKU_ALREADY_EXISTS", sku: "HAR-PAN-1K" });
  });

  it("rejects a domain rule violation with VALIDATION_ERROR and the field issues", async () => {
    const res = await post({
      ...flour,
      sku: "HAR PAN",
      name: "",
      salePrice: { minorUnits: 0, currency: "USD" },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: [
        { field: "sku", code: "INVALID_FORMAT" },
        { field: "name", code: "REQUIRED" },
        { field: "salePrice", code: "NOT_POSITIVE" },
      ],
    });
  });

  it("rejects a wire-shape violation with the same VALIDATION_ERROR body", async () => {
    const { taxRate: _omitted, ...withoutTaxRate } = flour;

    const res = await post({
      ...withoutTaxRate,
      unitOfMeasure: "PALLET",
      salePrice: { minorUnits: 1.5, currency: "USD" },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: expect.arrayContaining([
        { field: "unitOfMeasure", code: "INVALID" },
        { field: "salePrice", code: "INVALID" },
        { field: "taxRate", code: "REQUIRED" },
      ]),
    });
  });

  it("names each invalid field once, even when several shape rules fail on it", async () => {
    const res = await post({ ...flour, salePrice: { minorUnits: 1.5, currency: "VES" } });

    expect(await res.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: [{ field: "salePrice", code: "INVALID" }],
    });
  });

  it.each(["null", "[]", '"text"'])(
    "answers a body that is not an object (%s) with VALIDATION_ERROR and no issues",
    async (body) => {
      const res = await post(body);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ code: "VALIDATION_ERROR" });
    },
  );

  it("rejects a price in VES: products are priced in USD", async () => {
    const res = await post({ ...flour, salePrice: { minorUnits: 145, currency: "VES" } });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: [{ field: "salePrice", code: "INVALID" }],
    });
  });

  it("rejects a malformed JSON body with VALIDATION_ERROR, not a text 500", async () => {
    const res = await post("{not json");

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: "VALIDATION_ERROR" });
  });

  it("stores nothing when the input is invalid", async () => {
    await post({ ...flour, sku: "" });

    const list = await get("/api/products");
    expect(await list.json()).toMatchObject({ items: [], total: 0 });
  });
});

describe("GET /api/products", () => {
  it("lists, searches, sorts and pages", async () => {
    await post(flour);
    await post({
      ...flour,
      sku: "ACE-GIR-1L",
      name: "Aceite de girasol 1 L",
      unitOfMeasure: "UNIT",
    });

    const all = await getPage();
    expect(all).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect(skusOf(all)).toEqual(["ACE-GIR-1L", "HAR-PAN-1K"]);

    const found = await getPage("?q=aceite");
    expect(skusOf(found)).toEqual(["ACE-GIR-1L"]);

    const desc = await getPage("?sort=name&order=desc");
    expect(skusOf(desc)).toEqual(["HAR-PAN-1K", "ACE-GIR-1L"]);

    const beyond = await getPage("?page=2");
    expect(beyond).toMatchObject({ items: [], total: 2, page: 2 });
  });

  it.each(["page=0", "page=abc", "sort=price", "order=up"])(
    "answers 400 VALIDATION_ERROR for ?%s",
    async (query) => {
      const res = await get(`/api/products?${query}`);

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });
    },
  );
});

describe("GET /api/products/{id}", () => {
  it("returns the product with canonical onHand", async () => {
    const created = (await (
      await post({
        sku: "POL-FRE-KG",
        name: "Pollo fresco entero",
        unitOfMeasure: "KILOGRAM",
        salePrice: { minorUnits: 410, currency: "USD" },
        taxRate: "EXEMPT",
      })
    ).json()) as { id: string };

    const inventory = createInventoryModule({ db });
    const qty = parseQuantity("12.5", { allowDecimals: true });
    const cost = money(300, "USD");
    const rate = parseRate("36.5");
    if (!qty.ok || !cost.ok || !rate.ok) throw new Error("bad fixture");
    await db.transaction((tx) =>
      inventory.recordInboundMovements(
        [
          {
            productId: created.id,
            quantity: qty.value,
            unitCost: cost.value,
            frozenRate: rate.value,
            referenceType: "GOODS_RECEIPT",
            referenceId: "33333333-3333-4333-8333-333333333333",
            documentDate: "2026-11-24",
          },
        ],
        tx,
      ),
    );

    const res = await get(`/api/products/${created.id}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: created.id,
      sku: "POL-FRE-KG",
      name: "Pollo fresco entero",
      unitOfMeasure: "KILOGRAM",
      salePrice: { minorUnits: 410, currency: "USD" },
      taxRate: "EXEMPT",
      onHand: "12.5",
    });
  });

  it("answers 404 NOT_FOUND for a missing UUID or malformed id", async () => {
    const missing = await get("/api/products/00000000-0000-4000-8000-000000000000");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ code: "NOT_FOUND" });

    const malformed = await get("/api/products/not-a-uuid");
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toEqual({ code: "NOT_FOUND" });
  });
});

describe("PUT /api/products/{id}", () => {
  it("updates a product and answers 200 with integer minor units and preserved onHand", async () => {
    const created = (await (await post(flour)).json()) as { id: string };

    const inventory = createInventoryModule({ db });
    const qty = parseQuantity("10", { allowDecimals: false });
    const cost = money(100, "USD");
    const rate = parseRate("36.5");
    if (!qty.ok || !cost.ok || !rate.ok) throw new Error("bad fixture");
    await db.transaction((tx) =>
      inventory.recordInboundMovements(
        [
          {
            productId: created.id,
            quantity: qty.value,
            unitCost: cost.value,
            frozenRate: rate.value,
            referenceType: "GOODS_RECEIPT",
            referenceId: "44444444-4444-4444-8444-444444444444",
            documentDate: "2026-11-24",
          },
        ],
        tx,
      ),
    );

    const res = await put(created.id, {
      ...flour,
      sku: "har-pan-1k",
      salePrice: { minorUnits: 160, currency: "USD" },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: created.id,
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "BULK",
      salePrice: { minorUnits: 160, currency: "USD" },
      taxRate: "EXEMPT",
      onHand: "10",
    });
  });

  it("answers 409 SKU_ALREADY_EXISTS with the normalized code when renaming to an existing SKU", async () => {
    await post(flour);
    const oil = (await (
      await post({
        ...flour,
        sku: "ACE-GIR-1L",
        name: "Aceite de girasol 1 L",
        unitOfMeasure: "UNIT",
      })
    ).json()) as { id: string };

    const res = await put(oil.id, {
      ...flour,
      sku: "har-pan-1k",
      name: "Aceite de girasol 1 L",
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "SKU_ALREADY_EXISTS", sku: "HAR-PAN-1K" });
  });

  it("answers 404 NOT_FOUND for a missing UUID or malformed id", async () => {
    const missing = await put("00000000-0000-4000-8000-000000000000", flour);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ code: "NOT_FOUND" });

    const malformed = await put("not-a-uuid", flour);
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toEqual({ code: "NOT_FOUND" });
  });

  it("rejects domain and wire-shape violations with 400 VALIDATION_ERROR and leaves the product unchanged", async () => {
    const created = (await (await post(flour)).json()) as { id: string };

    const domainRes = await put(created.id, {
      ...flour,
      sku: "HAR PAN",
      salePrice: { minorUnits: 0, currency: "USD" },
    });
    expect(domainRes.status).toBe(400);
    expect(await domainRes.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: [
        { field: "sku", code: "INVALID_FORMAT" },
        { field: "salePrice", code: "NOT_POSITIVE" },
      ],
    });

    const wireRes = await put(created.id, {
      ...flour,
      salePrice: { minorUnits: 160, currency: "VES" },
    });
    expect(wireRes.status).toBe(400);
    expect(await wireRes.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: [{ field: "salePrice", code: "INVALID" }],
    });

    const fetched = await get(`/api/products/${created.id}`);
    expect(await fetched.json()).toMatchObject({
      sku: "HAR-PAN-1K",
      salePrice: { minorUnits: 145, currency: "USD" },
    });
  });

  it("does not change the price on an already-issued sales order when the product price changes", async () => {
    const docDate = "2026-11-24";
    const customer = (await (
      await postJson("/api/customers", { rif: "J-40987654-3", name: "Abastos La Esquina, C.A." })
    ).json()) as { id: string };
    expect((await postJson("/api/exchange-rates", { date: docDate, rate: "36.5" })).status).toBe(
      201,
    );
    const product = (await (await post(flour)).json()) as { id: string };

    const orderRes = await postJson("/api/sales-orders", {
      customerId: customer.id,
      documentDate: docDate,
      lines: [
        {
          productId: product.id,
          quantity: "2",
          unitPrice: { minorUnits: 145, currency: "USD" },
        },
      ],
    });
    expect(orderRes.status).toBe(201);
    const order = (await orderRes.json()) as { id: string };

    const issueRes = await app.request(`/api/sales-orders/${order.id}/issue`, {
      method: "POST",
      headers: session,
    });
    expect(issueRes.status).toBe(200);

    const updateRes = await put(product.id, {
      ...flour,
      salePrice: { minorUnits: 160, currency: "USD" },
    });
    expect(updateRes.status).toBe(200);

    const issuedOrderRes = await get(`/api/sales-orders/${order.id}`);
    expect(issuedOrderRes.status).toBe(200);
    const issuedOrder = (await issuedOrderRes.json()) as {
      status: string;
      lines: { unitPrice: { minorUnits: number; currency: string } }[];
    };
    expect(issuedOrder.status).toBe("ISSUED");
    expect(issuedOrder.lines[0]?.unitPrice).toEqual({ minorUnits: 145, currency: "USD" });
  });
});

describe("roles (PLAN → Roles: admin writes, every role reads)", () => {
  it("POST /api/products allows only admin", () =>
    expectAllowedRoles(
      testApp,
      sessions,
      { method: "POST", path: "/api/products", body: flour },
      ["admin"],
      201,
    ));

  it("GET /api/products allows every role", () =>
    expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/products" },
      ["admin", "sales", "purchasing", "warehouse"],
      200,
    ));

  it("GET /api/products/{id} allows every role", async () => {
    const created = (await (await post(flour)).json()) as { id: string };

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: `/api/products/${created.id}` },
      ["admin", "sales", "purchasing", "warehouse"],
      200,
    );
  });

  it("PUT /api/products/{id} allows only admin", async () => {
    const created = (await (await post(flour)).json()) as { id: string };

    await expectAllowedRoles(
      testApp,
      sessions,
      {
        method: "PUT",
        path: `/api/products/${created.id}`,
        body: { ...flour, salePrice: { minorUnits: 160, currency: "USD" } },
      },
      ["admin"],
      200,
    );
  });

  it("a sales user cannot update a product: 403 FORBIDDEN and the stored product stays unchanged", async () => {
    const created = (await (await post(flour)).json()) as { id: string };
    session = sessions.sales;

    const res = await put(created.id, {
      ...flour,
      salePrice: { minorUnits: 160, currency: "USD" },
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN" });

    session = sessions.admin;
    const stored = await get(`/api/products/${created.id}`);
    expect(await stored.json()).toMatchObject({
      sku: "HAR-PAN-1K",
      salePrice: { minorUnits: 145, currency: "USD" },
    });
  });

  it("refuses the role before validating on PUT: an invalid body from sales is 403, not 400", async () => {
    const created = (await (await post(flour)).json()) as { id: string };
    session = sessions.sales;

    const res = await put(created.id, { sku: "HAR PAN" });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN" });
  });

  it("a sales user cannot create a product: 403 FORBIDDEN and nothing is stored", async () => {
    session = sessions.sales;

    const res = await post(flour);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN" });
    expect(await getPage()).toMatchObject({ items: [], total: 0 });
  });

  it("refuses the role before validating: an invalid body from sales is 403, not 400", async () => {
    session = sessions.sales;

    const res = await post({ sku: "HAR PAN" });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN" });
  });

  it("a warehouse user lists products", async () => {
    await post(flour);
    session = sessions.warehouse;

    const res = await get("/api/products");

    expect(res.status).toBe(200);
    expect(skusOf((await res.json()) as Page)).toEqual(["HAR-PAN-1K"]);
  });

  it("includes canonical onHand for every role including sales (150.5 kg)", async () => {
    const created = (await (
      await post({
        sku: "POL-FRE-KG",
        name: "Pollo fresco entero",
        unitOfMeasure: "KILOGRAM",
        salePrice: { minorUnits: 410, currency: "USD" },
        taxRate: "EXEMPT",
      })
    ).json()) as { id: string };

    const inventory = createInventoryModule({ db });
    const qty = parseQuantity("150.5", { allowDecimals: true });
    const cost = money(300, "USD");
    const rate = parseRate("36.5");
    if (!qty.ok || !cost.ok || !rate.ok) throw new Error("bad fixture");
    await db.transaction((tx) =>
      inventory.recordInboundMovements(
        [
          {
            productId: created.id,
            quantity: qty.value,
            unitCost: cost.value,
            frozenRate: rate.value,
            referenceType: "GOODS_RECEIPT",
            referenceId: "33333333-3333-4333-8333-333333333333",
            documentDate: "2026-11-24",
          },
        ],
        tx,
      ),
    );

    session = sessions.sales;
    const res = await get("/api/products");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: { sku: string; onHand: string }[] };
    expect(body.items).toEqual([expect.objectContaining({ sku: "POL-FRE-KG", onHand: "150.5" })]);
  });
});

describe("the API in general", () => {
  it("answers unknown routes with the NOT_FOUND ApiError body when signed in", async () => {
    const res = await get("/api/nope");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND" });
  });

  it("describes the products endpoints in /openapi.json, with page as an integer", async () => {
    const doc = (await (await app.request("/openapi.json")).json()) as {
      paths: Record<
        string,
        Record<string, { parameters?: { name: string; schema: { type: string } }[] }>
      >;
    };

    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining(["/health", "/api/products", "/api/products/{id}"]),
    );
    expect(Object.keys(doc.paths["/api/products"] ?? {}).sort()).toEqual(["get", "post"]);
    expect(Object.keys(doc.paths["/api/products/{id}"] ?? {}).sort()).toEqual(["get", "put"]);
    const page = doc.paths["/api/products"]?.get?.parameters?.find((p) => p.name === "page");
    expect(page?.schema.type).toBe("integer");
  });

  it("documents the 403 of a refused role on every product operation", async () => {
    const doc = (await (await app.request("/openapi.json")).json()) as {
      paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
    };

    for (const method of ["get", "post"]) {
      expect(Object.keys(doc.paths["/api/products"]?.[method]?.responses ?? {})).toContain("403");
    }
    for (const method of ["get", "put"]) {
      expect(Object.keys(doc.paths["/api/products/{id}"]?.[method]?.responses ?? {})).toContain(
        "403",
      );
    }
  });
});
