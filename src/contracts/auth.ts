import { z } from "zod";
import { locales } from "../messages/locale.ts";
import { idSchema, timezoneSchema, versionSchema } from "./resources.ts";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .pipe(z.email())
  .meta({ format: "email" });
const displayName = z
  .string()
  .trim()
  .refine((value) => {
    const length = Array.from(value).length;
    return (
      value.isWellFormed() &&
      !value.includes("\0") &&
      length >= 1 &&
      length <= 80
    );
  })
  .meta({ minLength: 1, maxLength: 80 });
const password = (minimum: number) =>
  z
    .string()
    .refine((value) => {
      const length = Array.from(value).length;
      return value.isWellFormed() && length >= minimum && length <= 128;
    })
    .meta({ minLength: minimum, maxLength: 128 });
const preferences = {
  display_name: displayName,
  locale: z.enum(locales),
  timezone: timezoneSchema,
};

export const registrationSchema = z.strictObject({
  email,
  password: password(15),
  ...preferences,
});
export const loginSchema = z.strictObject({ email, password: password(1) });
export const meSchema = z.strictObject({
  id: idSchema,
  email,
  ...preferences,
  version: versionSchema,
});
export const mePatchSchema = z
  .strictObject(preferences)
  .partial()
  .refine((patch) => Object.keys(patch).length > 0)
  .meta({ minProperties: 1 });
export const csrfSchema = z.strictObject({ csrf_token: z.string() });
export const loginResultSchema = csrfSchema.extend({ user: meSchema });
export const registrationResultSchema = z.strictObject({
  message_key: z.literal("auth.checkEmail"),
});
export const resetRequestSchema = z.strictObject({ email });
export const resetConfirmSchema = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/),
  password: password(15),
});
export const resetRequestResultSchema = z.strictObject({
  message_key: z.literal("auth.resetRequested"),
});
export type Account = z.infer<typeof meSchema>;
