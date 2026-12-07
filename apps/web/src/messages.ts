// The single UI message catalog (ADR-012): every user-facing error, status line and label that
// comes from an error code or a domain value lives here, in Spanish, verbatim from the design
// handoffs. Screens never write these strings inline and never show a raw code.
import type {
  DocumentStatus,
  ExchangeRateField,
  ExchangeRateIssueCode,
  GoodsReceiptIssueCode,
  InvoiceIssueCode,
  PartnerField,
  PartnerIssueCode,
  PaymentIssueCode,
  ProductField,
  ProductIssueCode,
  PurchaseOrderIssueCode,
  ReceiptIssueCode,
  Role,
  SalesOrderIssueCode,
  StockMovementReferenceType,
  TaxRate,
  UnitOfMeasure,
} from "@cuadre/contracts";
import type { ClientErrorCode } from "@/api/client";
import type { PasswordInputLabels } from "@/components/password-input";
import type { SignInError } from "@/features/auth/sign-in-error";
import {
  formatDate,
  formatMoney,
  NBSP,
  type ParseAmountError,
  type ParseRateError,
} from "@/lib/format";

/**
 * Message for an error that belongs to no field, shown in the form alert. `UNAUTHORIZED` has none:
 * the client goes to Login instead (Login handoff, #10).
 */
export const errorMessages: Record<
  Exclude<ClientErrorCode, "UNAUTHORIZED">,
  (details: { sku?: string; rif?: string; partnerName?: string; date?: string }) => string
> = {
  VALIDATION_ERROR: () => "Algunos datos no son válidos. Revisar los campos marcados.",
  SKU_ALREADY_EXISTS: ({ sku }) =>
    sku === undefined
      ? "Ya existe un producto con ese código."
      : `Ya existe un producto con el código ${sku}.`,
  RIF_ALREADY_EXISTS: ({ rif }) =>
    rif === undefined
      ? "Ya existe un tercero con ese RIF."
      : `Ya existe un tercero con el RIF ${rif}.`,
  PARTNER_ALREADY_EXISTS: ({ rif, partnerName }) =>
    rif !== undefined && partnerName !== undefined
      ? `El RIF ${rif} ya pertenece al tercero «${partnerName}».`
      : "Este RIF ya pertenece a un tercero registrado.",
  RATE_ALREADY_EXISTS: ({ date }) =>
    date === undefined
      ? "Ya existe una tasa para esa fecha. Para cambiarla, corregir la existente."
      : `Ya existe una tasa para el ${formatDate(date)}. Para cambiarla, corregir la existente.`,
  RATE_DATE_TOO_FAR: () => "La fecha no puede superar 7 días desde hoy.",
  RATE_ALREADY_FROZEN: () =>
    "Esta tasa ya fue usada en un documento emitido y no se puede corregir.",
  MISSING_EXCHANGE_RATE: () => "No hay una tasa BCV registrada para esa fecha.",
  EMPTY_DOCUMENT: () => "La orden debe tener al menos una línea para poder emitirla.",
  DOCUMENT_NOT_DRAFT: () => "Esta orden de compra ya fue emitida y no se puede editar ni eliminar.",
  GOODS_RECEIPT_ALREADY_EXISTS: () =>
    "Esta orden de compra ya tiene una recepción de mercancía registrada.",
  PURCHASE_ORDER_NOT_ISSUED: () => "Solo se pueden recibir órdenes de compra emitidas.",
  INSUFFICIENT_STOCK: ({ sku }) =>
    sku === undefined
      ? "No hay existencia suficiente para emitir la factura."
      : `No hay existencia suficiente del producto ${sku} para emitir la factura.`,
  SALES_ORDER_NOT_ISSUED: () => "Solo se pueden facturar pedidos emitidos.",
  INVOICE_ALREADY_EXISTS: () => "Este pedido ya tiene una factura registrada.",
  INVOICE_NOT_ISSUED: () => "Solo se pueden cobrar facturas emitidas.",
  RECEIPT_EXCEEDS_BALANCE: () => "El monto aplicado supera el saldo pendiente de la factura.",
  PAYMENT_EXCEEDS_BALANCE: () =>
    "El monto aplicado supera el saldo pendiente de la recepción de mercancía.",
  GOODS_RECEIPT_NOT_ISSUED: () => "Solo se pueden pagar recepciones de mercancía emitidas.",
  NOT_FOUND: () => "No se encontró lo que se buscaba.",
  // Products handoff (#7): default screen is Productos; module-specific alerts override below.
  FORBIDDEN: () => "Solo un administrador puede crear o editar productos.",
  INTERNAL_ERROR: () => "No se pudo guardar el producto. Revisar la conexión e intentar de nuevo.",
  NETWORK_ERROR: () => "No se pudo guardar el producto. Revisar la conexión e intentar de nuevo.",
};

const SKU_FORMAT = "Usar solo letras, números y guiones, sin espacios (máximo 20).";
const PRICE_NOT_A_NUMBER = "Escribir solo números, con coma para los decimales.";

/** Message of each rule the product fields can break (server issues and the form's own checks). */
export const productFieldMessages: Record<
  ProductField,
  Partial<Record<ProductIssueCode, string>>
> = {
  sku: { REQUIRED: "Falta el código.", INVALID_FORMAT: SKU_FORMAT },
  name: { REQUIRED: "Falta el nombre.", TOO_LONG: "Usar como máximo 120 caracteres." },
  unitOfMeasure: { REQUIRED: "Falta la unidad de medida.", INVALID: "Falta la unidad de medida." },
  salePrice: {
    REQUIRED: "Falta el precio de venta.",
    INVALID: PRICE_NOT_A_NUMBER,
    OUT_OF_RANGE: PRICE_NOT_A_NUMBER,
    NOT_POSITIVE: `El precio debe ser mayor que ${formatMoney(0, "USD")}.`,
  },
  taxRate: { REQUIRED: "Falta la alícuota de IVA.", INVALID: "Falta la alícuota de IVA." },
};

export function productFieldMessage(field: string, code: string): string | undefined {
  const messages: Partial<Record<string, Partial<Record<string, string>>>> = productFieldMessages;
  return messages[field]?.[code];
}

/** What the money field says when the typed text cannot become an amount. */
export const priceParseMessages: Record<ParseAmountError, string> = {
  NOT_A_NUMBER: PRICE_NOT_A_NUMBER,
  TOO_MANY_DECIMALS: "Usar como máximo 2 decimales.",
  OUT_OF_RANGE: PRICE_NOT_A_NUMBER,
  WRONG_CURRENCY_SYMBOL: PRICE_NOT_A_NUMBER,
};

export const unitOfMeasureLabels: Record<UnitOfMeasure, string> = {
  UNIT: "Unidad",
  BOX: "Caja",
  BULK: "Bulto",
  KILOGRAM: "Kilogramo",
  LITER: "Litro",
};

/** Options of the Alícuota de IVA select. */
export const taxRateLabels: Record<TaxRate, string> = {
  GENERAL: `General 16${NBSP}%`,
  REDUCED: `Reducida 8${NBSP}%`,
  EXEMPT: "Exento",
};

/** Values of the IVA column of the list. */
export const taxRateColumnLabels: Record<TaxRate, string> = {
  GENERAL: `16${NBSP}%`,
  REDUCED: `8${NBSP}%`,
  EXEMPT: "Exento",
};

export const productsMessages = {
  pageTitle: "Productos",
  newPageTitle: "Nuevo producto",
  editPageTitle: "Editar producto",
  searchPlaceholder: "Buscar por código o nombre",
  newProduct: "Nuevo producto",
  tableCaption: (sortedBy: string) => `Productos, ordenados por ${sortedBy}`,
  columns: {
    sku: "Código",
    name: "Nombre",
    unitOfMeasure: "Unidad de medida",
    taxRate: "IVA",
    salePrice: "Precio de venta",
    onHand: "Existencia",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} productos`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  created: (sku: string) => `Producto ${sku} creado.`,
  updated: (sku: string) => `Producto ${sku} actualizado.`,
  empty: {
    title: "Aún no hay productos",
    description: "Los productos se usan en las órdenes de compra, los pedidos y las facturas.",
    /** Roles that cannot create products: no action, only who can. */
    readOnlyDescription: "Un administrador debe crearlos.",
  },
  noResults: {
    title: (query: string) => `Sin resultados para «${query}»`,
    description: "Buscar por otra parte del nombre o por el código.",
    clear: "Limpiar búsqueda",
  },
  notFound: {
    title: "No se encontró el producto",
    description: "El enlace puede estar incompleto. Buscarlo en la lista de productos.",
    backToList: "Volver a productos",
  },
  loadError: "No se pudo cargar la lista de productos. Revisar la conexión e intentar de nuevo.",
  detailLoadError: "No se pudo cargar el producto. Revisar la conexión e intentar de nuevo.",
  retry: "Reintentar",
  form: {
    sku: "Código",
    skuHelp: "Único. Letras, números y guiones; máximo 20.",
    unitOfMeasure: "Unidad de medida",
    name: "Nombre",
    salePrice: "Precio de venta",
    salePriceHelp: "En dólares, sin IVA.",
    taxRate: "Alícuota de IVA",
    selectPlaceholder: "Seleccionar…",
    submit: "Guardar producto",
    submitting: "Guardando…",
    cancel: "Cancelar",
  },
} as const;

export const shellMessages = {
  wordmark: "Cuadre",
  skipLink: "Saltar al contenido",
  navLabel: "Principal",
  navGroups: {
    general: "General",
    purchasing: "Compras",
    inventory: "Inventario",
    sales: "Ventas",
  },
  products: "Productos",
  exchangeRates: "Tasas BCV",
  outstandingBalances: "Saldos pendientes",
  suppliers: "Proveedores",
  purchaseOrders: "Órdenes de compra",
  goodsReceipts: "Recepciones de mercancía",
  kardex: "Kardex",
  customers: "Clientes",
  salesOrders: "Pedidos",
  invoices: "Facturas",
  receipts: "Cobros",
  payments: "Pagos",
  headerRatePrefix: (date: string) => `Tasa BCV ${date}`,
  noRateBadge: "Sin tasa BCV",
  registerRateLink: "Registrar tasa",
  noRateOtherRoles: "Un administrador debe registrarla.",
  signOut: "Cerrar sesión",
  /** Not in the App shell handoff: proposed in #51, same pattern as the sign-in network message. */
  signOutFailed: "No se pudo cerrar la sesión. Revisar la conexión e intentar de nuevo.",
  documentTitle: (pageTitle: string) => `${pageTitle} · Cuadre`,
} as const;

const RATE_NOT_A_NUMBER = "Escribir solo números, con coma para los decimales.";
const DATE_FORMAT_INVALID = "Escribir una fecha válida con formato dd/mm/aaaa.";

export const exchangeRateFieldMessages: Record<
  ExchangeRateField,
  Partial<Record<ExchangeRateIssueCode, string>>
> = {
  date: {
    REQUIRED: "Falta la fecha.",
    INVALID_DATE: DATE_FORMAT_INVALID,
    INVALID: DATE_FORMAT_INVALID,
  },
  rate: {
    REQUIRED: "Falta la tasa.",
    INVALID_FORMAT: RATE_NOT_A_NUMBER,
    TOO_MANY_DECIMALS: "Usar como máximo 8 decimales.",
    NOT_POSITIVE: "La tasa debe ser mayor que 0.",
    OUT_OF_RANGE: "Escribir un valor de tasa válido.",
    INVALID: RATE_NOT_A_NUMBER,
  },
};

export function exchangeRateFieldMessage(field: string, code: string): string | undefined {
  const messages: Partial<Record<string, Partial<Record<string, string>>>> =
    exchangeRateFieldMessages;
  return messages[field]?.[code];
}

export const rateParseMessages: Record<ParseRateError, string> = {
  NOT_A_NUMBER: RATE_NOT_A_NUMBER,
  TOO_MANY_DECIMALS: "Usar como máximo 8 decimales.",
  NOT_POSITIVE: "La tasa debe ser mayor que 0.",
  OUT_OF_RANGE: "Escribir un valor de tasa válido.",
};

export const exchangeRatesMessages = {
  pageTitle: "Tasas BCV",
  registerAction: "Registrar tasa",
  correctAction: "Corregir",
  frozenBadge: "Congelada",
  tableCaption: "Tasas BCV, ordenadas por fecha más reciente",
  columns: {
    date: "Fecha",
    rate: "Tasa",
    status: "Estado",
    actions: "Acciones",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} tasas`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  recorded: (date: string) => `Tasa del ${date} registrada.`,
  corrected: (date: string) => `Tasa del ${date} corregida.`,
  empty: {
    title: "Aún no hay tasas BCV",
    description: "Las tasas BCV se usan al emitir órdenes de compra, facturas, cobros y pagos.",
    readOnlyDescription: "Un administrador debe registrarlas.",
  },
  loadError: "No se pudo cargar la lista de tasas BCV. Revisar la conexión e intentar de nuevo.",
  retry: "Reintentar",
  form: {
    recordTitle: "Registrar tasa BCV",
    correctTitle: "Corregir tasa BCV",
    date: "Fecha",
    datePlaceholder: "dd/mm/aaaa",
    dateHelp: "Formato dd/mm/aaaa. Hasta 7 días desde hoy.",
    rate: "Tasa",
    rateHelp: "Bolívares por 1 USD; hasta 8 decimales.",
    currencyPrefix: "Bs.",
    submit: "Guardar tasa",
    submitting: "Guardando…",
    cancel: "Cancelar",
  },
  errors: {
    FORBIDDEN: "Solo un administrador puede registrar o corregir tasas BCV.",
    saveFailed: "No se pudo guardar la tasa BCV. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const partnerFieldMessages: Record<
  PartnerField,
  Partial<Record<PartnerIssueCode, string>>
> = {
  rif: {
    REQUIRED: "Falta el RIF.",
    INVALID_FORMAT: "Escribir un RIF válido, como J-12345678-9.",
    INVALID_CHECK_DIGIT: "El dígito verificador del RIF no coincide.",
    INVALID: "Escribir un RIF válido, como J-12345678-9.",
  },
  name: {
    REQUIRED: "Falta la razón social.",
    TOO_LONG: "Usar como máximo 120 caracteres.",
    INVALID: "Falta la razón social.",
  },
  phone: {
    TOO_LONG: "Usar como máximo 30 caracteres.",
    INVALID: "Usar como máximo 30 caracteres.",
  },
  email: {
    INVALID_FORMAT: "Escribir un correo electrónico válido, como nombre@empresa.com.",
    TOO_LONG: "Usar como máximo 120 caracteres.",
    INVALID: "Escribir un correo electrónico válido, como nombre@empresa.com.",
  },
  address: {
    TOO_LONG: "Usar como máximo 250 caracteres.",
    INVALID: "Usar como máximo 250 caracteres.",
  },
};

export function partnerFieldMessage(field: string, code: string): string | undefined {
  const messages: Partial<Record<string, Partial<Record<string, string>>>> = partnerFieldMessages;
  return messages[field]?.[code];
}

export const suppliersMessages = {
  pageTitle: "Proveedores",
  newPartner: "Nuevo proveedor",
  editAction: "Editar",
  editActionLabel: (name: string) => `Editar ${name}`,
  searchPlaceholder: "Buscar por razón social o RIF",
  tableCaption: (sortedBy: string) => `Proveedores, ordenados por ${sortedBy}`,
  columns: {
    rif: "RIF",
    name: "Razón social",
    phone: "Teléfono",
    email: "Correo electrónico",
    actions: "Acciones",
  },
  emptyCell: "—",
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} proveedores`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  created: (rif: string) => `Proveedor ${rif} creado.`,
  promoted: (rif: string) => `Proveedor ${rif} agregado.`,
  updated: (rif: string) => `Proveedor ${rif} actualizado.`,
  empty: {
    title: "Aún no hay proveedores",
    description: "Los proveedores se usan en las órdenes de compra y los pagos.",
  },
  noResults: {
    title: (query: string) => `Sin resultados para «${query}»`,
    description: "Buscar por otra parte de la razón social o por el RIF.",
    clear: "Limpiar búsqueda",
  },
  loadError: "No se pudo cargar la lista de proveedores. Revisar la conexión e intentar de nuevo.",
  retry: "Reintentar",
  form: {
    title: "Nuevo proveedor",
    editTitle: "Editar proveedor",
    rif: "RIF",
    rifPlaceholder: "J-12345678-9",
    rifHelp: "Ej.: J-12345678-9. Se normaliza automáticamente.",
    name: "Razón social",
    phone: "Teléfono",
    email: "Correo electrónico",
    emailPlaceholder: "nombre@empresa.com",
    address: "Dirección",
    submit: "Guardar proveedor",
    editSubmit: "Guardar cambios",
    confirmExistingSubmit: "Agregar como proveedor",
    existingPartnerWarning: (rif: string, partnerName: string) =>
      `El RIF ${rif} ya pertenece al tercero «${partnerName}». Al confirmar, también se registrará como proveedor conservando sus datos actuales.`,
    submitting: "Guardando…",
    cancel: "Cancelar",
  },
  errors: {
    FORBIDDEN: "Solo un administrador o compras puede gestionar proveedores.",
    NOT_FOUND: "No se encontró el proveedor.",
    saveFailed: "No se pudo guardar el proveedor. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const customersMessages = {
  pageTitle: "Clientes",
  newPartner: "Nuevo cliente",
  editAction: "Editar",
  editActionLabel: (name: string) => `Editar ${name}`,
  searchPlaceholder: "Buscar por razón social o RIF",
  tableCaption: (sortedBy: string) => `Clientes, ordenados por ${sortedBy}`,
  columns: {
    rif: "RIF",
    name: "Razón social",
    phone: "Teléfono",
    email: "Correo electrónico",
    actions: "Acciones",
  },
  emptyCell: "—",
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} clientes`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  created: (rif: string) => `Cliente ${rif} creado.`,
  promoted: (rif: string) => `Cliente ${rif} agregado.`,
  updated: (rif: string) => `Cliente ${rif} actualizado.`,
  empty: {
    title: "Aún no hay clientes",
    description: "Los clientes se usan en los pedidos, las facturas y los cobros.",
  },
  noResults: {
    title: (query: string) => `Sin resultados para «${query}»`,
    description: "Buscar por otra parte de la razón social o por el RIF.",
    clear: "Limpiar búsqueda",
  },
  loadError: "No se pudo cargar la lista de clientes. Revisar la conexión e intentar de nuevo.",
  retry: "Reintentar",
  form: {
    title: "Nuevo cliente",
    editTitle: "Editar cliente",
    rif: "RIF",
    rifPlaceholder: "J-12345678-9",
    rifHelp: "Ej.: J-12345678-9 o V-12345678-1. Se normaliza automáticamente.",
    name: "Razón social",
    phone: "Teléfono",
    email: "Correo electrónico",
    emailPlaceholder: "nombre@empresa.com",
    address: "Dirección",
    submit: "Guardar cliente",
    editSubmit: "Guardar cambios",
    confirmExistingSubmit: "Agregar como cliente",
    existingPartnerWarning: (rif: string, partnerName: string) =>
      `El RIF ${rif} ya pertenece al tercero «${partnerName}». Al confirmar, también se registrará como cliente conservando sus datos actuales.`,
    submitting: "Guardando…",
    cancel: "Cancelar",
  },
  errors: {
    FORBIDDEN: "Solo un administrador o ventas puede gestionar clientes.",
    NOT_FOUND: "No se encontró el cliente.",
    saveFailed: "No se pudo guardar el cliente. Revisar la conexión e intentar de nuevo.",
  },
} as const;

/** Role names in the sidebar footer (App shell handoff, #7). */
export const roleLabels: Record<Role, string> = {
  admin: "Administrador",
  sales: "Ventas",
  purchasing: "Compras",
  warehouse: "Almacén",
};

const passwordInputLabels: PasswordInputLabels = {
  show: "Mostrar",
  hide: "Ocultar",
  showAriaLabel: "Mostrar contraseña",
  hideAriaLabel: "Ocultar contraseña",
  shownStatus: "Contraseña visible.",
  hiddenStatus: "Contraseña oculta.",
};

/** Login screen (Login handoff, #10). */
export const loginMessages = {
  pageTitle: "Iniciar sesión",
  email: "Correo electrónico",
  emailPlaceholder: "nombre@empresa.com",
  password: "Contraseña",
  passwordInput: passwordInputLabels,
  submit: "Iniciar sesión",
  submitting: "Iniciando sesión…",
  emailRequired: "Falta el correo electrónico.",
  emailInvalid: "Escribir un correo electrónico válido, como nombre@empresa.com.",
  passwordRequired: "Falta la contraseña.",
} as const;

/** Form alert of each sign-in failure; `INVALID_EMAIL` goes on the field instead. */
export const signInErrorMessages: Record<Exclude<SignInError, "INVALID_EMAIL">, string> = {
  INVALID_CREDENTIALS:
    "El correo electrónico o la contraseña no son correctos. Revisar ambos e intentar de nuevo.",
  TOO_MANY_ATTEMPTS: "Demasiados intentos seguidos. Esperar unos segundos e intentar de nuevo.",
  NETWORK_ERROR: "No se pudo iniciar sesión. Revisar la conexión e intentar de nuevo.",
};

export const documentTotalsMessages = {
  subtotal: "Subtotal",
  ivaGeneral: `IVA 16${NBSP}%`,
  ivaReduced: `IVA 8${NBSP}%`,
  total: "Total",
  frozenRate: "Tasa BCV (congelada)",
  vesEquivalent: "Equivalente en Bs.",
} as const;

export const documentStatusLabels: Record<DocumentStatus, string> = {
  DRAFT: "Borrador",
  ISSUED: "Emitido",
};

const QUANTITY_NOT_A_NUMBER = "Escribir solo números, con coma para los decimales.";

export const purchaseOrderFieldMessages: Record<
  "supplierId" | "currency" | "documentDate" | "lines" | "productId" | "quantity" | "unitCost",
  Partial<Record<PurchaseOrderIssueCode, string>>
> = {
  supplierId: {
    REQUIRED: "Falta el proveedor.",
    NOT_FOUND: "El proveedor seleccionado no existe.",
    INVALID: "Falta el proveedor.",
  },
  currency: {
    REQUIRED: "Falta la moneda.",
    INVALID: "Falta la moneda.",
  },
  documentDate: {
    REQUIRED: "Falta la fecha.",
    INVALID_DATE: DATE_FORMAT_INVALID,
    INVALID: DATE_FORMAT_INVALID,
    DOCUMENT_DATE_IN_FUTURE: "La fecha no puede ser futura.",
  },
  lines: {
    OUT_OF_RANGE: "El total de la orden supera el monto máximo permitido.",
    AMOUNT_OUT_OF_RANGE:
      "El equivalente en bolívares a la tasa BCV supera el monto máximo permitido.",
  },
  productId: {
    REQUIRED: "Falta el producto.",
    NOT_FOUND: "El producto seleccionado no existe.",
    INVALID: "Falta el producto.",
  },
  quantity: {
    REQUIRED: "Falta la cantidad.",
    INVALID_FORMAT: QUANTITY_NOT_A_NUMBER,
    INVALID: QUANTITY_NOT_A_NUMBER,
    NOT_POSITIVE: "La cantidad debe ser mayor que 0.",
    OUT_OF_RANGE: "Escribir una cantidad válida.",
    QUANTITY_NOT_WHOLE: "Esta unidad solo admite números enteros.",
    QUANTITY_TOO_PRECISE: "Usar como máximo 3 decimales.",
  },
  unitCost: {
    REQUIRED: "Falta el costo unitario.",
    INVALID: PRICE_NOT_A_NUMBER,
    INVALID_FORMAT: PRICE_NOT_A_NUMBER,
    OUT_OF_RANGE: PRICE_NOT_A_NUMBER,
    NOT_POSITIVE: "El costo unitario debe ser mayor que 0.",
    CURRENCY_MISMATCH: "El costo unitario debe estar en la misma moneda de la orden.",
  },
};

export function purchaseOrderFieldMessage(field: string, code: string): string | undefined {
  const leaf = field.includes(".") ? (field.split(".").at(-1) ?? field) : field;
  const messages: Partial<Record<string, Partial<Record<string, string>>>> =
    purchaseOrderFieldMessages;
  return messages[leaf]?.[code];
}

export const purchaseOrdersMessages = {
  pageTitle: "Órdenes de compra",
  newPageTitle: "Nueva orden de compra",
  detailPageTitle: "Orden de compra",
  newOrder: "Nueva orden de compra",
  tableCaption: "Órdenes de compra, ordenadas por fecha más reciente",
  columns: {
    documentDate: "Fecha",
    supplier: "Proveedor",
    currency: "Moneda",
    status: "Estado",
    total: "Total",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} órdenes`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  saved: "Borrador guardado.",
  deleted: "Borrador eliminado.",
  issued: "Orden de compra emitida.",
  empty: {
    title: "Aún no hay órdenes de compra",
    description:
      "Las órdenes de compra en borrador se pueden editar o eliminar antes de emitirlas.",
    readOnlyDescription: "Compras o un administrador debe crearlas.",
  },
  loadError:
    "No se pudo cargar la lista de órdenes de compra. Revisar la conexión e intentar de nuevo.",
  detailLoadError: "No se pudo cargar la orden de compra. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró la orden de compra.",
  retry: "Reintentar",
  form: {
    supplier: "Proveedor",
    supplierPlaceholder: "Seleccionar proveedor…",
    currency: "Moneda",
    currencies: {
      USD: "USD ($)",
      VES: "VES (Bs.)",
    },
    documentDate: "Fecha",
    documentDatePlaceholder: "dd/mm/aaaa",
    documentDateHelp: "Formato dd/mm/aaaa. Hoy o una fecha pasada.",
    linesHeading: "Líneas",
    noLines: "Sin líneas. Puedes guardar el borrador así o agregar productos.",
    product: "Producto",
    productPlaceholder: "Seleccionar producto…",
    quantity: "Cantidad",
    unitCost: "Costo unitario",
    iva: "IVA",
    lineSubtotal: "Subtotal",
    addLine: "Agregar línea",
    removeLine: "Quitar línea",
    totals: {
      subtotal: "Subtotal",
      ivaGeneral: `IVA 16${NBSP}%`,
      ivaReduced: `IVA 8${NBSP}%`,
      total: "Total",
      frozenRate: "Tasa BCV (congelada)",
      vesEquivalent: "Equivalente en Bs.",
    },
    submit: "Guardar borrador",
    submitting: "Guardando…",
    issue: "Emitir",
    issuing: "Emitiendo…",
    issueDirtyHint: "Guardar borrador antes de emitir.",
    delete: "Eliminar borrador",
    deleting: "Eliminando…",
    cancel: "Cancelar",
    back: "Volver",
    issueDialog: {
      title: "¿Emitir orden de compra?",
      description:
        "Al emitirla se congelará la tasa BCV para la fecha del documento y la orden no podrá editarse ni eliminarse. Esta acción no se puede deshacer.",
      confirm: "Emitir",
      cancel: "Cancelar",
    },
    deleteDialog: {
      title: "¿Eliminar este borrador?",
      description: "Esta acción elimina el borrador de la orden de compra y no se puede deshacer.",
      confirm: "Eliminar",
      cancel: "Cancelar",
    },
  },
  errors: {
    FORBIDDEN_READ: "Solo un administrador, compras o almacén puede ver órdenes de compra.",
    FORBIDDEN_WRITE: "Solo un administrador o compras puede gestionar órdenes de compra.",
    saveFailed: "No se pudo guardar el borrador. Revisar la conexión e intentar de nuevo.",
    deleteFailed: "No se pudo eliminar el borrador. Revisar la conexión e intentar de nuevo.",
    issueFailed: "No se pudo emitir la orden de compra. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const goodsReceiptFieldMessages: Record<
  | "purchaseOrderId"
  | "documentDate"
  | "supplierInvoiceNumber"
  | "controlNumber"
  | "lines"
  | "purchaseOrderLineId"
  | "quantity"
  | "unitCost",
  Partial<Record<GoodsReceiptIssueCode, string>>
> = {
  purchaseOrderId: {
    REQUIRED: "Falta la orden de compra.",
    NOT_FOUND: "La orden de compra seleccionada no existe.",
    INVALID: "Falta la orden de compra.",
  },
  documentDate: purchaseOrderFieldMessages.documentDate,
  supplierInvoiceNumber: {
    REQUIRED: "Falta el n.º de factura del proveedor.",
    TOO_LONG: "Usar como máximo 50 caracteres.",
    INVALID: "Falta el n.º de factura del proveedor.",
  },
  controlNumber: {
    REQUIRED: "Falta el n.º de control.",
    TOO_LONG: "Usar como máximo 50 caracteres.",
    INVALID: "Falta el n.º de control.",
  },
  lines: {
    OUT_OF_RANGE: "El total de la recepción supera el monto máximo permitido.",
    AMOUNT_OUT_OF_RANGE:
      "El equivalente en bolívares a la tasa BCV supera el monto máximo permitido.",
  },
  purchaseOrderLineId: {
    REQUIRED: "Falta la línea de la orden.",
    NOT_FOUND: "La línea no pertenece a la orden de compra.",
    DUPLICATE_LINE: "Esta línea de la orden ya está en la recepción.",
    INVALID: "La línea no pertenece a la orden de compra.",
  },
  quantity: {
    ...purchaseOrderFieldMessages.quantity,
    QUANTITY_EXCEEDS_ORDERED: "La cantidad no puede superar lo pedido en la orden.",
  },
  unitCost: {
    ...purchaseOrderFieldMessages.unitCost,
    CURRENCY_MISMATCH: "El costo unitario debe estar en la misma moneda de la orden.",
  },
};

export function goodsReceiptFieldMessage(field: string, code: string): string | undefined {
  const leaf = field.includes(".") ? (field.split(".").at(-1) ?? field) : field;
  const messages: Partial<Record<string, Partial<Record<string, string>>>> =
    goodsReceiptFieldMessages;
  return messages[leaf]?.[code];
}

export const goodsReceiptsMessages = {
  pageTitle: "Recepciones de mercancía",
  newPageTitle: "Nueva recepción de mercancía",
  detailPageTitle: "Recepción de mercancía",
  newReceipt: "Nueva recepción",
  receiveOrderAction: "Recibir mercancía",
  viewReceiptAction: "Ver recepción de mercancía",
  receivedBadge: "Recibida",
  tableCaption: "Recepciones de mercancía, ordenadas por fecha más reciente",
  columns: {
    documentDate: "Fecha",
    supplier: "Proveedor",
    supplierInvoiceNumber: "N.º de factura",
    currency: "Moneda",
    status: "Estado",
    total: "Total",
    outstandingBalance: "Saldo pendiente",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} recepciones`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  emptyCell: "—",
  saved: "Borrador guardado.",
  deleted: "Borrador eliminado.",
  issued: "Recepción de mercancía emitida.",
  empty: {
    title: "Aún no hay recepciones de mercancía",
    description: "Registra la entrada de mercancía de una orden de compra emitida.",
    readOnlyDescription: "Almacén o un administrador debe registrarlas.",
  },
  noEligibleOrders: "No hay órdenes de compra emitidas pendientes por recibir.",
  loadError:
    "No se pudo cargar la lista de recepciones de mercancía. Revisar la conexión e intentar de nuevo.",
  detailLoadError:
    "No se pudo cargar la recepción de mercancía. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró la recepción de mercancía.",
  retry: "Reintentar",
  form: {
    purchaseOrder: "Orden de compra",
    purchaseOrderPlaceholder: "Seleccionar orden emitida…",
    purchaseOrderOption: (date: string, supplier: string, total: string) =>
      `${date} — ${supplier} (${total})`,
    supplier: "Proveedor",
    currency: "Moneda",
    outstandingBalance: "Saldo pendiente",
    documentDate: "Fecha",
    documentDatePlaceholder: "dd/mm/aaaa",
    documentDateHelp: "Formato dd/mm/aaaa. Hoy o una fecha pasada.",
    supplierInvoiceNumber: "N.º de factura del proveedor",
    supplierInvoicePlaceholder: "Ej.: F-00012345",
    controlNumber: "N.º de control",
    controlNumberPlaceholder: "Ej.: 00-00012345",
    linesHeading: "Líneas recibidas",
    noLines: "Sin líneas. Puedes guardar el borrador así, pero necesitas al menos una para emitir.",
    product: "Producto",
    orderedQuantity: "Pedido",
    quantity: "Recibido",
    unitCost: "Costo unitario",
    iva: "IVA",
    lineSubtotal: "Subtotal",
    removeLine: "Quitar línea",
    submit: "Guardar borrador",
    submitting: "Guardando…",
    issue: "Emitir",
    issuing: "Emitiendo…",
    issueDirtyHint: "Guardar borrador antes de emitir.",
    delete: "Eliminar borrador",
    deleting: "Eliminando…",
    cancel: "Cancelar",
    back: "Volver",
    issueDialog: {
      title: "¿Emitir recepción de mercancía?",
      description:
        "Al emitirla se congelará la tasa BCV, aumentará la existencia en almacén y se cerrará la orden de compra. Esta acción no se puede deshacer.",
      confirm: "Emitir",
      cancel: "Cancelar",
    },
    deleteDialog: {
      title: "¿Eliminar este borrador?",
      description:
        "Esta acción elimina el borrador de la recepción de mercancía y no se puede deshacer.",
      confirm: "Eliminar",
      cancel: "Cancelar",
    },
  },
  errors: {
    FORBIDDEN_READ: "Solo un administrador, compras o almacén puede ver recepciones de mercancía.",
    FORBIDDEN_WRITE: "Solo un administrador o almacén puede gestionar recepciones de mercancía.",
    EMPTY_DOCUMENT: "La recepción debe tener al menos una línea para poder emitirla.",
    DOCUMENT_NOT_DRAFT:
      "Esta recepción de mercancía ya fue emitida y no se puede editar ni eliminar.",
    saveFailed: "No se pudo guardar el borrador. Revisar la conexión e intentar de nuevo.",
    deleteFailed: "No se pudo eliminar el borrador. Revisar la conexión e intentar de nuevo.",
    issueFailed:
      "No se pudo emitir la recepción de mercancía. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const salesOrderFieldMessages: Record<
  "customerId" | "documentDate" | "lines" | "productId" | "quantity" | "unitPrice",
  Partial<Record<SalesOrderIssueCode, string>>
> = {
  customerId: {
    REQUIRED: "Falta el cliente.",
    NOT_FOUND: "El cliente seleccionado no existe.",
    INVALID: "Falta el cliente.",
  },
  documentDate: purchaseOrderFieldMessages.documentDate,
  lines: {
    OUT_OF_RANGE: "El total del pedido supera el monto máximo permitido.",
    AMOUNT_OUT_OF_RANGE:
      "El equivalente en bolívares a la tasa BCV supera el monto máximo permitido.",
  },
  productId: purchaseOrderFieldMessages.productId,
  quantity: purchaseOrderFieldMessages.quantity,
  unitPrice: {
    REQUIRED: "Falta el precio unitario.",
    INVALID: PRICE_NOT_A_NUMBER,
    INVALID_FORMAT: PRICE_NOT_A_NUMBER,
    OUT_OF_RANGE: PRICE_NOT_A_NUMBER,
    NOT_POSITIVE: `El precio unitario debe ser mayor que ${formatMoney(0, "USD")}.`,
    CURRENCY_MISMATCH: "El precio unitario debe estar en USD.",
  },
};

export function salesOrderFieldMessage(field: string, code: string): string | undefined {
  const leaf = field.includes(".") ? (field.split(".").at(-1) ?? field) : field;
  const messages: Partial<Record<string, Partial<Record<string, string>>>> =
    salesOrderFieldMessages;
  return messages[leaf]?.[code];
}

export const salesOrdersMessages = {
  pageTitle: "Pedidos",
  newPageTitle: "Nuevo pedido",
  detailPageTitle: "Pedido",
  newOrder: "Nuevo pedido",
  tableCaption: "Pedidos, ordenados por fecha más reciente",
  columns: {
    documentDate: "Fecha",
    customer: "Cliente",
    status: "Estado",
    total: "Total",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} pedidos`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  saved: "Borrador guardado.",
  deleted: "Borrador eliminado.",
  issued: "Pedido emitido.",
  empty: {
    title: "Aún no hay pedidos",
    description: "Los pedidos en borrador se pueden editar o eliminar antes de emitirlos.",
    readOnlyDescription: "Ventas o un administrador debe crearlos.",
  },
  loadError: "No se pudo cargar la lista de pedidos. Revisar la conexión e intentar de nuevo.",
  detailLoadError: "No se pudo cargar el pedido. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró el pedido.",
  retry: "Reintentar",
  form: {
    customer: "Cliente",
    customerPlaceholder: "Seleccionar cliente…",
    documentDate: "Fecha",
    documentDatePlaceholder: "dd/mm/aaaa",
    documentDateHelp: "Formato dd/mm/aaaa. Hoy o una fecha pasada.",
    linesHeading: "Líneas",
    noLines: "Sin líneas. Puedes guardar el borrador así o agregar productos.",
    product: "Producto",
    productPlaceholder: "Seleccionar producto…",
    searchProductPlaceholder: "Buscar por código o nombre…",
    noProductsFound: "No se encontraron productos.",
    stockLabel: (onHand: string) => `Existencia ${onHand}`,
    stockWarning: (onHand: string) => `Supera la existencia disponible (${onHand}).`,
    quantity: "Cantidad",
    unitPrice: "Precio unitario",
    iva: "IVA",
    lineSubtotal: "Subtotal",
    addLine: "Agregar línea",
    removeLine: "Quitar línea",
    submit: "Guardar borrador",
    submitting: "Guardando…",
    issue: "Emitir",
    issuing: "Emitiendo…",
    issueDirtyHint: "Guardar borrador antes de emitir.",
    delete: "Eliminar borrador",
    deleting: "Eliminando…",
    cancel: "Cancelar",
    back: "Volver",
    issueDialog: {
      title: "¿Emitir pedido?",
      description:
        "Al emitirlo se congelará la tasa BCV para la fecha del documento y el pedido no podrá editarse ni eliminarse. Esta acción no se puede deshacer.",
      confirm: "Emitir",
      cancel: "Cancelar",
    },
    deleteDialog: {
      title: "¿Eliminar este borrador?",
      description: "Esta acción elimina el borrador del pedido y no se puede deshacer.",
      confirm: "Eliminar",
      cancel: "Cancelar",
    },
  },
  errors: {
    FORBIDDEN_READ: "Solo un administrador, ventas o almacén puede ver pedidos.",
    FORBIDDEN_WRITE: "Solo un administrador o ventas puede gestionar pedidos.",
    EMPTY_DOCUMENT: "El pedido debe tener al menos una línea para poder emitirlo.",
    DOCUMENT_NOT_DRAFT: "Este pedido ya fue emitido y no se puede editar ni eliminar.",
    saveFailed: "No se pudo guardar el borrador. Revisar la conexión e intentar de nuevo.",
    deleteFailed: "No se pudo eliminar el borrador. Revisar la conexión e intentar de nuevo.",
    issueFailed: "No se pudo emitir el pedido. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const invoiceFieldMessages: Record<
  "salesOrderId" | "currency" | "documentDate" | "lines",
  Partial<Record<InvoiceIssueCode, string>>
> = {
  salesOrderId: {
    REQUIRED: "Falta el pedido.",
    NOT_FOUND: "El pedido seleccionado no existe.",
    INVALID: "Falta el pedido.",
  },
  currency: purchaseOrderFieldMessages.currency,
  documentDate: purchaseOrderFieldMessages.documentDate,
  lines: {
    OUT_OF_RANGE: "El total de la factura supera el monto máximo permitido.",
    AMOUNT_OUT_OF_RANGE:
      "El equivalente o conversión en bolívares a la tasa BCV supera el monto máximo permitido.",
  },
};

export function invoiceFieldMessage(field: string, code: string): string | undefined {
  const leaf = field.includes(".") ? (field.split(".").at(-1) ?? field) : field;
  const messages: Partial<Record<string, Partial<Record<string, string>>>> = invoiceFieldMessages;
  return messages[leaf]?.[code];
}

export const invoicesMessages = {
  pageTitle: "Facturas",
  newPageTitle: "Nueva factura",
  detailPageTitle: "Factura",
  newInvoice: "Nueva factura",
  invoiceSalesOrderAction: "Facturar",
  viewInvoiceAction: "Ver factura",
  tableCaption: "Facturas, ordenadas por fecha más reciente",
  draftNumberLabel: "Borrador",
  columns: {
    invoiceNumber: "N.º",
    documentDate: "Fecha",
    customer: "Cliente",
    currency: "Moneda",
    status: "Estado",
    total: "Total",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} facturas`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  saved: "Borrador guardado.",
  deleted: "Borrador eliminado.",
  issued: (invoiceNumber: string) => `Factura ${invoiceNumber} emitida.`,
  empty: {
    title: "Aún no hay facturas",
    description: "Emite una factura a partir de un pedido emitido.",
    readOnlyDescription: "Ventas o un administrador debe emitirlas.",
  },
  noEligibleOrders: "No hay pedidos emitidos pendientes por facturar.",
  loadError: "No se pudo cargar la lista de facturas. Revisar la conexión e intentar de nuevo.",
  detailLoadError: "No se pudo cargar la factura. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró la factura.",
  retry: "Reintentar",
  vesDraftNote:
    "Los precios y totales en bolívares se calcularán con la tasa BCV vigente al emitir la factura.",
  outstandingBalance: "Saldo pendiente",
  print: "Imprimir",
  printNumber: (invoiceNumber: string) => `Factura n.º ${invoiceNumber}`,
  businessRif: (rif: string) => `RIF: ${rif}`,
  nonFiscalNotice: "Documento no fiscal — sin valor tributario.",
  form: {
    salesOrder: "Pedido",
    salesOrderPlaceholder: "Seleccionar pedido emitido…",
    salesOrderOption: (date: string, customer: string, total: string) =>
      `${date} — ${customer} (${total})`,
    customer: "Cliente",
    currency: "Moneda",
    currencies: {
      USD: "USD ($)",
      VES: "VES (Bs.)",
    },
    documentDate: "Fecha",
    documentDatePlaceholder: "dd/mm/aaaa",
    documentDateHelp: "Formato dd/mm/aaaa. Hoy o una fecha pasada.",
    linesHeading: "Líneas",
    selectOrderForLines: "Selecciona un pedido para ver sus líneas.",
    noLines: "El pedido no tiene líneas.",
    product: "Producto",
    quantity: "Cantidad",
    unitPrice: "Precio unitario",
    iva: "IVA",
    lineSubtotal: "Subtotal",
    submit: "Guardar borrador",
    submitting: "Guardando…",
    issue: "Emitir",
    issuing: "Emitiendo…",
    issueDirtyHint: "Guardar borrador antes de emitir.",
    delete: "Eliminar borrador",
    deleting: "Eliminando…",
    cancel: "Cancelar",
    back: "Volver",
    issueDialog: {
      title: "¿Emitir factura?",
      description:
        "Al emitirla se asignará el número correlativo, se congelará la tasa BCV, se descontará la existencia en almacén y la factura no podrá editarse ni eliminarse. Esta acción no se puede deshacer.",
      confirm: "Emitir",
      cancel: "Cancelar",
    },
    deleteDialog: {
      title: "¿Eliminar este borrador?",
      description: "Esta acción elimina el borrador de la factura y no se puede deshacer.",
      confirm: "Eliminar",
      cancel: "Cancelar",
    },
  },
  errors: {
    FORBIDDEN_READ: "Solo un administrador o ventas puede ver facturas.",
    FORBIDDEN_WRITE: "Solo un administrador o ventas puede gestionar facturas.",
    FORBIDDEN: "Solo un administrador o ventas puede gestionar facturas.",
    EMPTY_DOCUMENT: "El pedido debe tener al menos una línea para poder emitir la factura.",
    DOCUMENT_NOT_DRAFT: "Esta factura ya fue emitida y no se puede editar ni eliminar.",
    saveFailed: "No se pudo guardar el borrador. Revisar la conexión e intentar de nuevo.",
    deleteFailed: "No se pudo eliminar el borrador. Revisar la conexión e intentar de nuevo.",
    issueFailed: "No se pudo emitir la factura. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const kardexMessages = {
  pageTitle: "Kardex",
  productLabel: "Producto",
  productPlaceholder: "Seleccionar producto…",
  productSearchPlaceholder: "Buscar por código o nombre…",
  productNoResults: "Sin productos que coincidan.",
  productLoading: "Cargando productos…",
  viewKardexLabel: (sku: string) => `Ver kardex de ${sku}`,
  summary: {
    onHand: "Existencia",
    averageCost: "Costo promedio",
    unitOfMeasure: "Unidad de medida",
    noAverageCost: "—",
  },
  tableCaption: (productName: string) => `Kardex de ${productName}, ordenado cronológicamente`,
  columns: {
    documentDate: "Fecha",
    document: "Documento",
    inbound: "Entrada",
    outbound: "Salida",
    unitCost: "Costo unitario",
    averageCostAfter: "Costo promedio",
    onHandAfter: "Existencia",
  },
  emptyCell: "—",
  referenceDocument: (type: StockMovementReferenceType, referenceNumber: string | null) => {
    switch (type) {
      case "GOODS_RECEIPT":
        return referenceNumber === null
          ? "Recepción de mercancía"
          : `Recepción · ${referenceNumber}`;
      case "INVOICE":
        return referenceNumber === null ? "Factura" : `Factura · ${referenceNumber}`;
    }
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} movimientos`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  emptySelection: {
    title: "Selecciona un producto para ver su kardex.",
    description:
      "Consulta las entradas, salidas, costo promedio y existencia en orden cronológico.",
  },
  emptyMovements: {
    title: "Sin movimientos para este producto",
    description: "Los movimientos aparecerán al emitir recepciones de mercancía o facturas.",
  },
  loadError: "No se pudo cargar el kardex. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró el producto seleccionado.",
  forbidden: "Solo un administrador, compras o almacén puede ver el kardex.",
  retry: "Reintentar",
} as const;

export const receiptFieldMessages: Record<
  "invoiceId" | "documentDate" | "currency" | "amountMinor",
  Partial<Record<ReceiptIssueCode, string>>
> = {
  invoiceId: {
    REQUIRED: "Falta la factura.",
    NOT_FOUND: "La factura seleccionada no existe.",
    INVALID: "Falta la factura.",
  },
  documentDate: purchaseOrderFieldMessages.documentDate,
  currency: purchaseOrderFieldMessages.currency,
  amountMinor: {
    REQUIRED: "Falta el monto.",
    INVALID: PRICE_NOT_A_NUMBER,
    OUT_OF_RANGE: PRICE_NOT_A_NUMBER,
    NOT_POSITIVE: "El monto debe ser mayor que 0.",
  },
};

export function receiptFieldMessage(field: string, code: string): string | undefined {
  const leaf = field.includes(".") ? (field.split(".").at(-1) ?? field) : field;
  const messages: Partial<Record<string, Partial<Record<string, string>>>> = receiptFieldMessages;
  return messages[leaf]?.[code];
}

export const receiptsMessages = {
  pageTitle: "Cobros",
  newPageTitle: "Nuevo cobro",
  detailPageTitle: "Cobro",
  newReceipt: "Nuevo cobro",
  recordReceiptAction: "Registrar cobro",
  tableCaption: "Cobros, ordenados por fecha más reciente",
  columns: {
    documentDate: "Fecha",
    invoiceNumber: "Factura",
    customer: "Cliente",
    currency: "Moneda",
    amount: "Monto",
    appliedAmount: "Aplicado",
    igtf: "IGTF",
    totalPaid: "Total pagado",
    status: "Estado",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} cobros`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  saved: "Borrador guardado.",
  deleted: "Borrador eliminado.",
  issued: "Cobro emitido.",
  empty: {
    title: "Aún no hay cobros",
    description: "Registra un cobro contra una factura emitida con saldo pendiente.",
    readOnlyDescription: "Ventas o un administrador debe registrarlos.",
  },
  invoiceSection: {
    heading: "Cobros",
    empty: "Aún no hay cobros registrados para esta factura.",
    loadError: "No se pudieron cargar los cobros de la factura.",
  },
  noEligibleInvoices: "No hay facturas emitidas con saldo pendiente.",
  loadError: "No se pudo cargar la lista de cobros. Revisar la conexión e intentar de nuevo.",
  detailLoadError: "No se pudo cargar el cobro. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró el cobro.",
  retry: "Reintentar",
  emptyCell: "—",
  usdIgtfHint:
    "Los cobros en dólares (USD) incluyen 3 % de IGTF adicional que no reduce el saldo pendiente.",
  form: {
    invoice: "Factura",
    invoicePlaceholder: "Seleccionar factura emitida…",
    invoiceOption: (invoiceNumber: string, customer: string, balance: string) =>
      `${invoiceNumber} — ${customer} (Saldo: ${balance})`,
    customer: "Cliente",
    outstandingBalance: "Saldo pendiente",
    documentDate: "Fecha",
    documentDatePlaceholder: "dd/mm/aaaa",
    documentDateHelp: "Formato dd/mm/aaaa. Hoy o una fecha pasada.",
    currency: "Moneda",
    currencies: {
      USD: "USD ($)",
      VES: "VES (Bs.)",
    },
    amount: "Monto",
    amountHelp: "Monto recibido antes de IGTF.",
    frozenRate: "Tasa BCV (congelada)",
    appliedAmount: "Monto aplicado a la factura",
    igtf: (ratePercent: number) => `IGTF (${ratePercent} %)`,
    totalPaid: "Total pagado por el cliente",
    submit: "Guardar borrador",
    submitting: "Guardando…",
    issue: "Emitir",
    issuing: "Emitiendo…",
    issueDirtyHint: "Guardar borrador antes de emitir.",
    delete: "Eliminar borrador",
    deleting: "Eliminando…",
    cancel: "Cancelar",
    back: "Volver",
    issueDialog: {
      title: "¿Emitir cobro?",
      description:
        "Al emitirlo se congelará la tasa BCV para la fecha del cobro, se calculará el IGTF si corresponde, se reducirá el saldo pendiente de la factura y el cobro no podrá editarse ni eliminarse. Esta acción no se puede deshacer.",
      confirm: "Emitir",
      cancel: "Cancelar",
    },
    deleteDialog: {
      title: "¿Eliminar este borrador?",
      description: "Esta acción elimina el borrador del cobro y no se puede deshacer.",
      confirm: "Eliminar",
      cancel: "Cancelar",
    },
  },
  errors: {
    FORBIDDEN_READ: "Solo un administrador o ventas puede ver cobros.",
    FORBIDDEN_WRITE: "Solo un administrador o ventas puede gestionar cobros.",
    FORBIDDEN: "Solo un administrador o ventas puede gestionar cobros.",
    DOCUMENT_NOT_DRAFT: "Este cobro ya fue emitido y no se puede editar ni eliminar.",
    saveFailed: "No se pudo guardar el borrador. Revisar la conexión e intentar de nuevo.",
    deleteFailed: "No se pudo eliminar el borrador. Revisar la conexión e intentar de nuevo.",
    issueFailed: "No se pudo emitir el cobro. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const paymentFieldMessages: Record<
  "goodsReceiptId" | "documentDate" | "currency" | "amountMinor",
  Partial<Record<PaymentIssueCode, string>>
> = {
  goodsReceiptId: {
    REQUIRED: "Falta la recepción de mercancía.",
    NOT_FOUND: "La recepción de mercancía seleccionada no existe.",
    INVALID: "Falta la recepción de mercancía.",
  },
  documentDate: purchaseOrderFieldMessages.documentDate,
  currency: purchaseOrderFieldMessages.currency,
  amountMinor: {
    REQUIRED: "Falta el monto.",
    INVALID: PRICE_NOT_A_NUMBER,
    OUT_OF_RANGE: PRICE_NOT_A_NUMBER,
    NOT_POSITIVE: "El monto debe ser mayor que 0.",
  },
};

export function paymentFieldMessage(field: string, code: string): string | undefined {
  const leaf = field.includes(".") ? (field.split(".").at(-1) ?? field) : field;
  const messages: Partial<Record<string, Partial<Record<string, string>>>> = paymentFieldMessages;
  return messages[leaf]?.[code];
}

export const paymentsMessages = {
  pageTitle: "Pagos",
  newPageTitle: "Nuevo pago",
  detailPageTitle: "Pago",
  newPayment: "Registrar pago",
  recordPaymentAction: "Registrar pago",
  tableCaption: "Pagos, ordenados por fecha más reciente",
  columns: {
    documentDate: "Fecha",
    supplier: "Proveedor",
    supplierInvoiceNumber: "N.º de factura del proveedor",
    currency: "Moneda",
    amount: "Monto",
    appliedAmount: "Aplicado",
    status: "Estado",
  },
  pager: (from: number, to: number, total: number) => `${from}–${to} de ${total} pagos`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  saved: "Borrador guardado.",
  deleted: "Borrador eliminado.",
  issued: "Pago emitido.",
  empty: {
    title: "Aún no hay pagos",
    description: "Registra un pago contra una recepción de mercancía emitida con saldo pendiente.",
    readOnlyDescription: "Compras o un administrador debe registrarlos.",
  },
  goodsReceiptSection: {
    heading: "Pagos",
    tableCaption: "Pagos registrados para la recepción de mercancía",
    empty: "Aún no hay pagos registrados para esta recepción.",
    loadError: "No se pudieron cargar los pagos de la recepción.",
  },
  noEligibleGoodsReceipts: "No hay recepciones emitidas con saldo pendiente.",
  loadError: "No se pudo cargar la lista de pagos. Revisar la conexión e intentar de nuevo.",
  detailLoadError: "No se pudo cargar el pago. Revisar la conexión e intentar de nuevo.",
  notFound: "No se encontró el pago.",
  retry: "Reintentar",
  emptyCell: "—",
  form: {
    goodsReceipt: "Recepción de mercancía",
    goodsReceiptPlaceholder: "Seleccionar recepción emitida…",
    goodsReceiptOption: (invoiceNumber: string, supplier: string, balance: string) =>
      `${invoiceNumber} — ${supplier} (Saldo: ${balance})`,
    supplier: "Proveedor",
    outstandingBalance: "Saldo pendiente",
    documentDate: "Fecha",
    documentDatePlaceholder: "dd/mm/aaaa",
    documentDateHelp: "Formato dd/mm/aaaa. Hoy o una fecha pasada.",
    currency: "Moneda",
    currencies: {
      USD: "USD ($)",
      VES: "VES (Bs.)",
    },
    amount: "Monto",
    amountHelp: "Monto pagado al proveedor.",
    frozenRate: "Tasa BCV (congelada)",
    appliedAmount: "Monto aplicado a la recepción",
    submit: "Guardar borrador",
    submitting: "Guardando…",
    issue: "Emitir",
    issuing: "Emitiendo…",
    issueDirtyHint: "Guardar borrador antes de emitir.",
    delete: "Eliminar borrador",
    deleting: "Eliminando…",
    cancel: "Cancelar",
    back: "Volver",
    issueDialog: {
      title: "¿Emitir pago?",
      description:
        "Al emitirlo se congelará la tasa BCV para la fecha del pago, se reducirá el saldo pendiente de la recepción de mercancía y el pago no podrá editarse ni eliminarse. Esta acción no se puede deshacer.",
      confirm: "Emitir",
      cancel: "Cancelar",
    },
    deleteDialog: {
      title: "¿Eliminar este borrador?",
      description: "Esta acción elimina el borrador del pago y no se puede deshacer.",
      confirm: "Eliminar",
      cancel: "Cancelar",
    },
  },
  errors: {
    FORBIDDEN_READ: "Solo un administrador o compras puede ver pagos.",
    FORBIDDEN_WRITE: "Solo un administrador o compras puede gestionar pagos.",
    FORBIDDEN: "Solo un administrador o compras puede gestionar pagos.",
    DOCUMENT_NOT_DRAFT: "Este pago ya fue emitido y no se puede editar ni eliminar.",
    saveFailed: "No se pudo guardar el borrador. Revisar la conexión e intentar de nuevo.",
    deleteFailed: "No se pudo eliminar el borrador. Revisar la conexión e intentar de nuevo.",
    issueFailed: "No se pudo emitir el pago. Revisar la conexión e intentar de nuevo.",
  },
} as const;

export const outstandingBalancesMessages = {
  pageTitle: "Saldos pendientes",
  tabs: {
    receivable: "Por cobrar",
    payable: "Por pagar",
  },
  totals: {
    usd: "Total USD",
    ves: "Total VES",
  },
  receivable: {
    tableCaption:
      "Facturas emitidas con saldo pendiente por cobrar, ordenadas por fecha más reciente",
    columns: {
      partner: "Cliente",
      documentNumber: "N.º de factura",
      documentDate: "Fecha",
      currency: "Moneda",
      total: "Total",
      outstandingBalance: "Saldo pendiente",
    },
    empty: {
      title: "Sin saldos pendientes por cobrar",
      description: "Todas las facturas emitidas están cobradas o aún no hay facturas emitidas.",
    },
    loadError:
      "No se pudieron cargar los saldos por cobrar. Revisar la conexión e intentar de nuevo.",
  },
  payable: {
    tableCaption:
      "Recepciones de mercancía emitidas con saldo pendiente por pagar, ordenadas por fecha más reciente",
    columns: {
      partner: "Proveedor",
      documentNumber: "N.º de factura del proveedor",
      documentDate: "Fecha",
      currency: "Moneda",
      total: "Total",
      outstandingBalance: "Saldo pendiente",
    },
    empty: {
      title: "Sin saldos pendientes por pagar",
      description:
        "Todas las recepciones de mercancía emitidas están pagadas o aún no hay recepciones emitidas.",
    },
    loadError:
      "No se pudieron cargar los saldos por pagar. Revisar la conexión e intentar de nuevo.",
  },
  retry: "Reintentar",
  errors: {
    FORBIDDEN_READ: "Solo un administrador, ventas o compras puede ver saldos pendientes.",
  },
} as const;
