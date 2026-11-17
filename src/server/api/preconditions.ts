import "server-only";
import { ApiError } from "./errors.ts";

export function requireVersion(ifMatch: string | null, actual: number): void {
  if (ifMatch === null) throw new ApiError("PRECONDITION_REQUIRED");
  if (!/^"[1-9]\d{0,9}"$/.test(ifMatch)) throw new ApiError("VALIDATION_ERROR");
  const expected = Number(ifMatch.slice(1, -1));
  if (expected > 2_147_483_647) throw new ApiError("VALIDATION_ERROR");
  if (expected !== actual) throw new ApiError("VERSION_CONFLICT");
}
