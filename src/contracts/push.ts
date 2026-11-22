import { z } from "zod";
import { idSchema } from "./resources.ts";

const publicKey = z.string().regex(/^[A-Za-z0-9_-]{87}$/);
export const pushSubscriptionSchema = z.strictObject({
  endpoint: z.url().max(2048),
  keys: z.strictObject({
    p256dh: publicKey,
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;
export const pushSubscriptionIdSchema = z.strictObject({ id: idSchema });
export const pushSubscriptionListSchema = z.strictObject({
  items: z.array(pushSubscriptionIdSchema),
  application_server_key: publicKey.nullable(),
});
export const pushSchemas = {
  PushSubscriptionCreate: pushSubscriptionSchema,
  PushSubscription: pushSubscriptionIdSchema,
  PushSubscriptionList: pushSubscriptionListSchema,
};
