import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import type { Partner } from "../domain/partner.ts";
import type { PartnerRepository } from "./partner-repository.ts";

export type GetCustomerResult = Result<Partner, "NOT_FOUND">;

export async function getCustomerUseCase(
  partners: PartnerRepository,
  id: string,
): Promise<GetCustomerResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  const customer = await partners.findCustomerById(id);
  return customer === null ? err("NOT_FOUND") : ok(customer);
}
