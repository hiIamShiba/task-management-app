import { describe, expect, it } from "vitest";
import baseline from "../../docs/pre-development/bilingual-content.json";
import { errorDefinitions } from "@/contracts/errors";
import { catalogs, type MessageKey } from "./catalog";
import { formatCalendarDate, formatDateTime, formatMessage } from "./format";
import { resolveLocale } from "./locale";

const parameters = (message: string) =>
  [...message.matchAll(/\{(\w+)\}/g)].map(([, parameter]) => parameter).sort();
const keys = Object.keys(catalogs.en).sort() as MessageKey[];

describe("runtime language resources", () => {
  it("preserves the approved copy and supplies all API error keys", () => {
    expect(catalogs.en).toMatchObject(baseline.en);
    expect(catalogs.vi).toMatchObject(baseline.vi);
    for (const [, key] of Object.values(errorDefinitions)) {
      expect(catalogs.en[key].trim()).toBeTruthy();
      expect(catalogs.vi[key].trim()).toBeTruthy();
    }
  });

  it("has matching nonempty keys and placeholder occurrences in both languages", () => {
    expect(Object.keys(catalogs.vi).sort()).toEqual(keys);
    for (const key of keys) {
      expect(catalogs.en[key].trim(), key).toBeTruthy();
      expect(catalogs.vi[key].trim(), key).toBeTruthy();
      expect(parameters(catalogs.vi[key]), key).toEqual(
        parameters(catalogs.en[key]),
      );
    }
  });

  it("formats keyed errors and interpolates a title without reinterpreting its contents", () => {
    expect(
      formatMessage(catalogs.en, "en", "error.rateLimited", { minutes: 1000 }),
    ).toContain("1,000");
    expect(
      formatMessage(catalogs.vi, "vi", "error.rateLimited", { minutes: 1000 }),
    ).toContain("1.000");
    expect(
      formatMessage(catalogs.en, "en", "a11y.openTask", {
        title: "{name} $& <b>",
      }),
    ).toBe("Open task: {name} $& <b>");
    expect(() => formatMessage(catalogs.en, "en", "a11y.openTask")).toThrow(
      /Missing translation parameter title/,
    );
  });

  it("prefers verified account settings and falls back from an invalid anonymous cookie", () => {
    expect(resolveLocale(undefined)).toBe("vi");
    expect(resolveLocale("unrecognized")).toBe("vi");
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("en", "vi")).toBe("vi");
  });

  it("localizes the same calendar date and formats timed values in the supplied timezone", () => {
    expect(formatCalendarDate("en", "2026-11-21")).toContain("Nov 21, 2026");
    expect(formatCalendarDate("vi", "2026-11-21")).toContain("21 thg 11, 2026");
    const instant = new Date("2026-11-20T20:30:00Z");
    expect(formatDateTime("en", instant, "Asia/Ho_Chi_Minh")).toMatch(
      /Nov 21, 2026.*3:30\sAM/,
    );
    expect(formatDateTime("vi", instant, "Asia/Ho_Chi_Minh")).toMatch(
      /(?=.*21 thg 11, 2026)(?=.*03:30)/,
    );
    expect(formatDateTime("en", instant, "UTC")).toMatch(
      /Nov 20, 2026.*8:30\sPM/,
    );
  });
});
