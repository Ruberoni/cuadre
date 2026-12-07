import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import type { Partner } from "../domain/partner.ts";
import type { PartnerRepository } from "./partner-repository.ts";

export type GetSupplierResult = Result<Partner, "NOT_FOUND">;

export async function getSupplierUseCase(
  partners: PartnerRepository,
  id: string,
): Promise<GetSupplierResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  const supplier = await partners.findSupplierById(id);
  return supplier === null ? err("NOT_FOUND") : ok(supplier);
}
