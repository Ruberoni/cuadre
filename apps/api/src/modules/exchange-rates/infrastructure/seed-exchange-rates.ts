import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
import type { ExchangeRateRepository } from "../application/exchange-rate-repository.ts";
import { recordExchangeRateUseCase } from "../application/record-exchange-rate.ts";

/**
 * Thirty daily BCV rates covering the last 30 days up to yesterday (`daysAgo: 30..1`), oldest to
 * newest. Today (`daysAgo: 0`) is intentionally left unrecorded so demos and E2E flows can record
 * today's rate, while yesterday's rate still serves as the active latest-on-or-before fallback
 * (ADR-005).
 */
const SAMPLE_RATES: readonly [daysAgo: number, rate: string][] = [
  [30, "35.81250000"],
  [29, "35.83400000"],
  [28, "35.85650000"],
  [27, "35.87900000"],
  [26, "35.90120000"],
  [25, "35.92450000"],
  [24, "35.94800000"],
  [23, "35.97100000"],
  [22, "35.99450000"],
  [21, "36.01800000"],
  [20, "36.04150000"],
  [19, "36.06500000"],
  [18, "36.08850000"],
  [17, "36.11200000"],
  [16, "36.13550000"],
  [15, "36.15900000"],
  [14, "36.18250000"],
  [13, "36.20600000"],
  [12, "36.22950000"],
  [11, "36.25300000"],
  [10, "36.27650000"],
  [9, "36.30000000"],
  [8, "36.32350000"],
  [7, "36.34700000"],
  [6, "36.37050000"],
  [5, "36.39400000"],
  [4, "36.41750000"],
  [3, "36.44100000"],
  [2, "36.46450000"],
  [1, "36.48750000"],
];

/**
 * Loads fictitious demo BCV rates through the same use case as the API, so they obey every rule.
 * A date that already exists is skipped, making repeated runs idempotent.
 */
export async function seedExchangeRates(
  rates: ExchangeRateRepository,
  today: CalendarDate,
): Promise<number> {
  let created = 0;
  for (const [daysAgo, rate] of SAMPLE_RATES) {
    const date = addDays(today, -daysAgo);
    const result = await recordExchangeRateUseCase(rates, { date, rate }, today);
    if (result.ok) created++;
    else if (result.error !== "RATE_ALREADY_EXISTS") {
      throw new Error(`Seed exchange rate ${date} is invalid: ${JSON.stringify(result)}`);
    }
  }
  return created;
}
