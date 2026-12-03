import { describe, expect, it } from "vitest";
import {
  DEV_AUTH_SECRET,
  DEV_BUSINESS_ADDRESS,
  DEV_BUSINESS_NAME,
  DEV_BUSINESS_RIF,
  loadConfig,
} from "./config.ts";

describe("loadConfig", () => {
  it("falls back to development defaults when the environment is empty", () => {
    const config = loadConfig({});
    expect(config.API_PORT).toBe(3000);
    expect(config.DATABASE_URL).toContain("localhost:5433/cuadre");
    expect(config.BETTER_AUTH_SECRET).toBe(DEV_AUTH_SECRET);
    expect(config.BETTER_AUTH_URL).toBe("http://localhost:5173");
    expect(config.business).toEqual({
      name: DEV_BUSINESS_NAME,
      rif: DEV_BUSINESS_RIF,
      address: DEV_BUSINESS_ADDRESS,
    });
  });

  it("lets the environment override the defaults", () => {
    expect(loadConfig({ API_PORT: "4100" }).API_PORT).toBe(4100);
  });

  it("rejects an invalid port", () => {
    expect(() => loadConfig({ API_PORT: "not-a-port" })).toThrow();
  });

  describe("auth", () => {
    it("trusts the default dev origin on localhost and 127.0.0.1", () => {
      expect(loadConfig({}).trustedOrigins).toEqual([
        "http://localhost:5173",
        "http://127.0.0.1:5173",
      ]);
    });

    it("trusts only the configured origin plus the extra list otherwise", () => {
      const config = loadConfig({
        BETTER_AUTH_URL: "http://127.0.0.1:4173",
        BETTER_AUTH_TRUSTED_ORIGINS: "http://localhost:4173, http://example.test",
      });
      expect(config.trustedOrigins).toEqual([
        "http://127.0.0.1:4173",
        "http://localhost:4173",
        "http://example.test",
      ]);
    });

    it("rejects a secret shorter than 32 characters", () => {
      expect(() => loadConfig({ BETTER_AUTH_SECRET: "short" })).toThrow();
    });

    it("requires an explicit secret and URL in production", () => {
      const url = "https://cuadre.example";
      const secret = "x".repeat(32);
      const prodBusiness = {
        BUSINESS_NAME: "Comercializadora Real, C.A.",
        BUSINESS_RIF: "J-40987654-3",
        BUSINESS_ADDRESS: "Av. Bolívar Norte, Valencia",
      };
      expect(() =>
        loadConfig({ NODE_ENV: "production", BETTER_AUTH_URL: url, ...prodBusiness }),
      ).toThrow(/BETTER_AUTH_SECRET/);
      expect(() =>
        loadConfig({
          NODE_ENV: "production",
          BETTER_AUTH_SECRET: DEV_AUTH_SECRET,
          BETTER_AUTH_URL: url,
          ...prodBusiness,
        }),
      ).toThrow(/BETTER_AUTH_SECRET/);
      expect(() =>
        loadConfig({ NODE_ENV: "production", BETTER_AUTH_SECRET: secret, ...prodBusiness }),
      ).toThrow(/BETTER_AUTH_URL/);
      const config = loadConfig({
        NODE_ENV: "production",
        BETTER_AUTH_SECRET: secret,
        BETTER_AUTH_URL: url,
        ...prodBusiness,
      });
      expect(config.BETTER_AUTH_SECRET).toBe(secret);
      expect(config.trustedOrigins).toEqual([url]);
    });
  });

  describe("business", () => {
    it("accepts explicit business values and normalizes BUSINESS_RIF", () => {
      const config = loadConfig({
        BUSINESS_NAME: "  Comercializadora Real, C.A.  ",
        BUSINESS_RIF: "j-40987654-3",
        BUSINESS_ADDRESS: "  Av. Bolívar Norte, Valencia  ",
      });
      expect(config.business).toEqual({
        name: "Comercializadora Real, C.A.",
        rif: "J-40987654-3",
        address: "Av. Bolívar Norte, Valencia",
      });
    });

    it("rejects empty or invalid BUSINESS_RIF in any environment", () => {
      expect(() => loadConfig({ BUSINESS_RIF: "" })).toThrow(/BUSINESS_RIF/);
      expect(() => loadConfig({ BUSINESS_RIF: "   " })).toThrow(/BUSINESS_RIF/);
      expect(() => loadConfig({ BUSINESS_RIF: "not-a-rif" })).toThrow(/BUSINESS_RIF/);
      expect(() => loadConfig({ BUSINESS_RIF: "J-50123456-0" })).toThrow(/BUSINESS_RIF/);
    });

    it("rejects empty BUSINESS_NAME or BUSINESS_ADDRESS", () => {
      expect(() => loadConfig({ BUSINESS_NAME: "" })).toThrow(/BUSINESS_NAME/);
      expect(() => loadConfig({ BUSINESS_NAME: "   " })).toThrow(/BUSINESS_NAME/);
      expect(() => loadConfig({ BUSINESS_ADDRESS: "" })).toThrow(/BUSINESS_ADDRESS/);
      expect(() => loadConfig({ BUSINESS_ADDRESS: "   " })).toThrow(/BUSINESS_ADDRESS/);
    });

    it("requires explicit non-default business fields in production", () => {
      const baseProd = {
        NODE_ENV: "production",
        BETTER_AUTH_SECRET: "x".repeat(32),
        BETTER_AUTH_URL: "https://cuadre.example",
        BUSINESS_NAME: "Comercializadora Real, C.A.",
        BUSINESS_RIF: "J-40987654-3",
        BUSINESS_ADDRESS: "Av. Bolívar Norte, Valencia",
      };

      const { BUSINESS_RIF: _omitRif, ...withoutRif } = baseProd;
      expect(() => loadConfig(withoutRif)).toThrow(/BUSINESS_RIF/);
      expect(() => loadConfig({ ...baseProd, BUSINESS_RIF: DEV_BUSINESS_RIF })).toThrow(
        /BUSINESS_RIF/,
      );

      const { BUSINESS_NAME: _omitName, ...withoutName } = baseProd;
      expect(() => loadConfig(withoutName)).toThrow(/BUSINESS_NAME/);
      expect(() => loadConfig({ ...baseProd, BUSINESS_NAME: DEV_BUSINESS_NAME })).toThrow(
        /BUSINESS_NAME/,
      );

      const { BUSINESS_ADDRESS: _omitAddr, ...withoutAddr } = baseProd;
      expect(() => loadConfig(withoutAddr)).toThrow(/BUSINESS_ADDRESS/);
      expect(() => loadConfig({ ...baseProd, BUSINESS_ADDRESS: DEV_BUSINESS_ADDRESS })).toThrow(
        /BUSINESS_ADDRESS/,
      );
    });
  });
});
