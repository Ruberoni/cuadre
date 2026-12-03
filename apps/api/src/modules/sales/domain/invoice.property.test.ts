import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyInvoiceNumberingOps, type NumberingOp } from "./invoice.ts";

const opArb: fc.Arbitrary<NumberingOp> = fc.oneof(
  fc.uuid().map((id): NumberingOp => ({ type: "CREATE", id })),
  fc.nat().map((index): NumberingOp => ({ type: "DELETE", index })),
  fc.nat().map((index): NumberingOp => ({ type: "ISSUE", index })),
);

describe("invoice numbering invariants (ADR-013)", () => {
  it("for any interleaving of creating, deleting and issuing drafts, issued numbers are 1..n with no gaps or duplicates", () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 50 }), (ops) => {
        const numbers = applyInvoiceNumberingOps(ops);
        expect(numbers).toEqual(Array.from({ length: numbers.length }, (_, i) => i + 1));
        expect(new Set(numbers).size).toBe(numbers.length);
      }),
    );
  });
});
