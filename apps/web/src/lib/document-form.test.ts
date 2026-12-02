import { describe, expect, it } from "vitest";
import { mapValidationIssues, validateDocumentDate } from "./document-form";

describe("validateDocumentDate", () => {
  const today = "2026-12-02";

  it("rejects empty or whitespace input", () => {
    expect(validateDocumentDate("", today)).toEqual({ ok: false, error: "REQUIRED" });
    expect(validateDocumentDate("   ", today)).toEqual({ ok: false, error: "REQUIRED" });
  });

  it("rejects malformed or nonexistent dates", () => {
    expect(validateDocumentDate("2026-12-02", today)).toEqual({ ok: false, error: "INVALID_DATE" });
    expect(validateDocumentDate("31/02/2026", today)).toEqual({ ok: false, error: "INVALID_DATE" });
  });

  it("rejects dates after today", () => {
    expect(validateDocumentDate("03/12/2026", today)).toEqual({
      ok: false,
      error: "DOCUMENT_DATE_IN_FUTURE",
    });
  });

  it("accepts today and past dates in dd/mm/yyyy format", () => {
    expect(validateDocumentDate("02/12/2026", today)).toEqual({ ok: true, value: "2026-12-02" });
    expect(validateDocumentDate("01/12/2026", today)).toEqual({ ok: true, value: "2026-12-01" });
  });
});

describe("mapValidationIssues", () => {
  const resolveMessage = (field: string, code: string): string | undefined => {
    if (field === "lines" && code === "EMPTY_LINES") return "Debe incluir al menos una línea.";
    if (field === "documentDate" && code === "INVALID_DATE") return "Fecha inválida.";
    if (field === "lines.0.quantity" && code === "NOT_POSITIVE") return "Cantidad debe ser > 0.";
    return undefined;
  };

  it("maps field issues and routes lines to formError", () => {
    const result = mapValidationIssues(
      [
        { field: "documentDate", code: "INVALID_DATE" },
        { field: "lines.0.quantity", code: "NOT_POSITIVE" },
        { field: "lines", code: "EMPTY_LINES" },
      ],
      resolveMessage,
    );

    expect(result).toEqual({
      hasErrors: true,
      fieldErrors: {
        documentDate: "Fecha inválida.",
        "lines.0.quantity": "Cantidad debe ser > 0.",
      },
      formError: "Debe incluir al menos una línea.",
    });
  });

  it("ignores unresolvable issues and reports hasErrors: false when none match", () => {
    const result = mapValidationIssues([{ field: "unknown", code: "UNKNOWN" }], resolveMessage);

    expect(result).toEqual({
      hasErrors: false,
      fieldErrors: {},
      formError: undefined,
    });
  });

  it("returns hasErrors: false for empty issue list", () => {
    expect(mapValidationIssues([], resolveMessage)).toEqual({
      hasErrors: false,
      fieldErrors: {},
      formError: undefined,
    });
  });
});
