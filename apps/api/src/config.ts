import { parseRif } from "@cuadre/shared-kernel";
import { z } from "zod";

const DEFAULT_DATABASE_URL = "postgres://cuadre:cuadre@localhost:5433/cuadre";

/** Development-only signing secret for sessions. Production must set its own (checked below). */
export const DEV_AUTH_SECRET = "cuadre-dev-only-secret-not-for-production";
/** The browser's origin in development: the web dev server, which proxies `/api` to the API. */
const DEFAULT_AUTH_URL = "http://localhost:5173";

/** Development-only business identity for invoice printouts. Production must set its own. */
export const DEV_BUSINESS_NAME = "Distribuidora Cuadre, C.A.";
export const DEV_BUSINESS_RIF = "J-50123456-6";
export const DEV_BUSINESS_ADDRESS = "Av. Principal de Los Cortijos, Caracas";

const envSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    BETTER_AUTH_SECRET: z.string().min(32).default(DEV_AUTH_SECRET),
    /** Origin the browser loads the app from; Better Auth's `baseURL` and first trusted origin. */
    BETTER_AUTH_URL: z.url().default(DEFAULT_AUTH_URL),
    /** Extra trusted origins, comma-separated. */
    BETTER_AUTH_TRUSTED_ORIGINS: z.string().optional(),
    BUSINESS_NAME: z
      .string()
      .trim()
      .min(1, "BUSINESS_NAME must not be empty.")
      .default(DEV_BUSINESS_NAME),
    BUSINESS_RIF: z.string().default(DEV_BUSINESS_RIF),
    BUSINESS_ADDRESS: z
      .string()
      .trim()
      .min(1, "BUSINESS_ADDRESS must not be empty.")
      .default(DEV_BUSINESS_ADDRESS),
    IGTF_RATE_PERCENT: z.coerce.number().int().min(0).max(100).default(3),
  })
  .superRefine((env, context) => {
    const rifResult = parseRif(env.BUSINESS_RIF);
    if (!rifResult.ok) {
      context.addIssue({
        code: "custom",
        path: ["BUSINESS_RIF"],
        message: `BUSINESS_RIF is invalid (${rifResult.error}). Expected a valid Venezuelan RIF (e.g. J-12345678-9).`,
      });
    }

    if (env.NODE_ENV !== "production") return;
    if (env.BETTER_AUTH_SECRET === DEV_AUTH_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message: "BETTER_AUTH_SECRET must be set explicitly in production.",
      });
    }
    if (env.BETTER_AUTH_URL === DEFAULT_AUTH_URL) {
      context.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message: "BETTER_AUTH_URL must be set explicitly in production.",
      });
    }
    if (env.BUSINESS_NAME === DEV_BUSINESS_NAME) {
      context.addIssue({
        code: "custom",
        path: ["BUSINESS_NAME"],
        message: "BUSINESS_NAME must be set explicitly in production.",
      });
    }
    if (rifResult.ok && rifResult.value === DEV_BUSINESS_RIF) {
      context.addIssue({
        code: "custom",
        path: ["BUSINESS_RIF"],
        message: "BUSINESS_RIF must be set explicitly in production.",
      });
    }
    if (env.BUSINESS_ADDRESS === DEV_BUSINESS_ADDRESS) {
      context.addIssue({
        code: "custom",
        path: ["BUSINESS_ADDRESS"],
        message: "BUSINESS_ADDRESS must be set explicitly in production.",
      });
    }
  })
  .transform(
    ({ BETTER_AUTH_TRUSTED_ORIGINS, BUSINESS_NAME, BUSINESS_RIF, BUSINESS_ADDRESS, ...env }) => {
      const extra = (BETTER_AUTH_TRUSTED_ORIGINS ?? "")
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin !== "");
      // `localhost` and `127.0.0.1` are different origins to the browser; in development either works.
      const devTwin = env.BETTER_AUTH_URL === DEFAULT_AUTH_URL ? ["http://127.0.0.1:5173"] : [];
      const normalizedRif = parseRif(BUSINESS_RIF);
      if (!normalizedRif.ok) {
        throw new Error(`Invalid BUSINESS_RIF: ${normalizedRif.error}`);
      }
      return {
        ...env,
        trustedOrigins: [env.BETTER_AUTH_URL, ...devTwin, ...extra],
        business: {
          name: BUSINESS_NAME,
          rif: normalizedRif.value,
          address: BUSINESS_ADDRESS,
        },
      };
    },
  );

export type Config = z.infer<typeof envSchema>;

/** Development defaults make a fresh clone work without a `.env`; the environment overrides them. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  return envSchema.parse(env);
}
