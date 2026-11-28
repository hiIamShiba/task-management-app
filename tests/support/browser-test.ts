import { randomInt } from "node:crypto";
import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";
export type { APIResponse, Locator, Page } from "@playwright/test";

export const test = base.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, applyHeaders) => {
    const header = process.env.AUTH_CLIENT_IP_HEADER;
    if (!header) return applyHeaders(extraHTTPHeaders);

    // Each test gets its own peer for the app's authentication rate limits.
    const suffix = Array.from({ length: 6 }, () =>
      randomInt(0x10000).toString(16),
    ).join(":");
    await applyHeaders({ ...extraHTTPHeaders, [header]: `2001:db8:${suffix}` });
  },
});
