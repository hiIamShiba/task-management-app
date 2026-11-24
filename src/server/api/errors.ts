import "server-only";
import { ZodError } from "zod";
import {
  errorDefinitions,
  type ErrorCode,
  type FieldErrors,
} from "../../contracts/errors.ts";

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly fields: FieldErrors;
  readonly retryAfter?: number;
  readonly status: number;
  readonly messageKey: string;
  constructor(code: ErrorCode, fields: FieldErrors = {}, retryAfter?: number) {
    super(code);
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
    [this.status, this.messageKey] = errorDefinitions[code];
  }
}

export function normalizeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const fields: FieldErrors = Object.create(null);
    for (const issue of error.issues) {
      const path = issue.path.map(String).join(".") || "_body";
      fields[path] = { message_key: "error.invalidField", params: {} };
    }
    return new ApiError("VALIDATION_ERROR", fields);
  }
  return new ApiError("INTERNAL_ERROR");
}
