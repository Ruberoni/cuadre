import { err, isUuid } from "@cuadre/shared-kernel";
import {
  type Partner,
  type SupplierInput,
  type SupplierValidationFailure,
  validatePartnerInput,
} from "../domain/partner.ts";
import type { PartnerRepository } from "./partner-repository.ts";

export type UpdateSupplierResult =
  | { ok: true; value: Partner }
  | { ok: false; error: "NOT_FOUND" }
  | { ok: false; error: "RIF_ALREADY_EXISTS"; rif: string }
  | SupplierValidationFailure;

export async function updateSupplierUseCase(
  partners: PartnerRepository,
  id: string,
  input: SupplierInput,
): Promise<UpdateSupplierResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const validated = validatePartnerInput(input);
  if (!validated.ok) return validated;

  const updated = await partners.updateForRole(id, "supplier", validated.value);
  if (updated.ok) return updated;
  if (updated.error === "RIF_ALREADY_EXISTS") {
    return { ok: false, error: "RIF_ALREADY_EXISTS", rif: validated.value.rif };
  }
  return err(updated.error);
}
