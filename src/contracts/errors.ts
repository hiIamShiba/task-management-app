import { z } from "zod";

export const errorDefinitions = {
  BAD_REQUEST: [400, "error.badRequest"],
  UNAUTHORIZED: [401, "error.unauthorized"],
  INVALID_CREDENTIALS: [401, "auth.invalidCredentials"],
  FORBIDDEN: [403, "error.forbidden"],
  NOT_FOUND: [404, "error.notFound"],
  VERSION_CONFLICT: [409, "error.versionConflict"],
  PUSH_SUBSCRIPTION_CONFLICT: [409, "notifications.subscriptionConflict"],
  SYSTEM_LIST_PROTECTED: [409, "error.systemListProtected"],
  PAYLOAD_TOO_LARGE: [413, "error.requestTooLarge"],
  UNSUPPORTED_MEDIA_TYPE: [415, "error.unsupportedMediaType"],
  VALIDATION_ERROR: [422, "error.validation"],
  RESET_LINK_INVALID: [422, "auth.resetInvalid"],
  PRECONDITION_REQUIRED: [428, "error.preconditionRequired"],
  RATE_LIMITED: [429, "error.rateLimited"],
  INTERNAL_ERROR: [500, "error.generic"],
  AUTOMATION_BUSY: [503, "error.automationBusy"],
  PUSH_UNAVAILABLE: [503, "notifications.pushUnavailable"],
  MAIL_UNAVAILABLE: [503, "auth.mailUnavailable"],
} as const;

export type ErrorCode = keyof typeof errorDefinitions;
export const fieldErrorSchema = z.strictObject({
  message_key: z.literal("error.invalidField"),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
});
export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum(Object.keys(errorDefinitions) as [ErrorCode, ...ErrorCode[]]),
    message_key: z.enum(
      Object.values(errorDefinitions).map((value) => value[1]),
    ),
    params: z.record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean()]),
    ),
    fields: z.record(z.string(), fieldErrorSchema),
  }),
  request_id: z.uuid(),
});
export type FieldErrors = z.infer<
  typeof errorEnvelopeSchema
>["error"]["fields"];
