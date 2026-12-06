import { afterEach, expect, it, vi } from "vitest";
import { verificationPool } from "../../scripts/verification-account.ts";

afterEach(() => vi.unstubAllEnvs());

const remote =
  "postgresql://task_app_verifier:fixture@db.example.test/task_app";

it("rejects ambiguous TLS options before connecting to the verification database", () => {
  vi.stubEnv(
    "VERIFICATION_DATABASE_URL",
    `${remote}?sslmode=verify-full&sslmode=disable`,
  );
  expect(verificationPool).toThrow(
    "Verification database SSL mode must be unambiguous",
  );
});

it("requires trusted TLS for a remote verification database", async () => {
  vi.stubEnv("VERIFICATION_DATABASE_URL", `${remote}?sslmode=verify-ca`);
  expect(verificationPool).toThrow(
    "Remote verification database requires verify-full TLS",
  );
  vi.stubEnv("VERIFICATION_DATABASE_URL", `${remote}?sslmode=verify-full`);
  vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
  expect(verificationPool).toThrow(
    "Remote verification database requires verify-full TLS",
  );
  vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "1");
  await verificationPool().end();
});
