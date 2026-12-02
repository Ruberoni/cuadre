import { err, type FieldIssue, ok, type Result } from "@cuadre/shared-kernel";
import { parseDate, todayCaracas } from "@/lib/format";

export type FieldErrors = Record<string, string>;

type DocumentDateError = "REQUIRED" | "INVALID_DATE" | "DOCUMENT_DATE_IN_FUTURE";

export function validateDocumentDate(
  input: string,
  today: string = todayCaracas(),
): Result<string, DocumentDateError> {
  if (input.trim() === "") return err("REQUIRED");
  const parsed = parseDate(input);
  if (!parsed.ok) return err("INVALID_DATE");
  if (parsed.value > today) return err("DOCUMENT_DATE_IN_FUTURE");
  return ok(parsed.value);
}

export function mapValidationIssues(
  issues: readonly FieldIssue<string, string>[],
  resolveMessage: (field: string, code: string) => string | undefined,
): {
  readonly hasErrors: boolean;
  readonly fieldErrors: FieldErrors;
  readonly formError: string | undefined;
} {
  const fieldErrors: FieldErrors = {};
  let formError: string | undefined;
  for (const issue of issues) {
    const msg = resolveMessage(issue.field, issue.code);
    if (msg === undefined) continue;
    if (issue.field === "lines") {
      formError = msg;
    } else {
      fieldErrors[issue.field] = msg;
    }
  }
  const hasErrors = Object.keys(fieldErrors).length > 0 || formError !== undefined;
  return { hasErrors, fieldErrors, formError };
}
