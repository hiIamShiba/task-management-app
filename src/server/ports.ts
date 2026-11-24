import "server-only";

export interface Clock {
  now(): Date;
}
export interface Calendar {
  endOfDate(localDate: string, timezone: string): string;
  localDate(instant: string, timezone: string): string;
  resolve(localDate: string, localTime: string, timezone: string): string;
}
export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
  expiresAt: Date;
};
export type MailOutcome = {
  state: "accepted" | "retryable" | "rejected" | "unknown";
};
export interface Mail {
  // Use retryable only when the adapter can establish that nothing was accepted.
  send(message: MailMessage, signal: AbortSignal): Promise<MailOutcome>;
}
export type PushContent = {
  messageKey: string;
  parameters: Record<string, string>;
  notification?: {
    title: string;
    body: string;
    path: string;
    expiresAt: string;
  };
};
export type PushMessage = PushContent & {
  subscriptionId: string;
  encryptedSubscription: Buffer;
  encryptionKeyVersion: number;
  idempotencyKey: string;
};
export type PushOutcome =
  "accepted" | "retryable" | "rejected" | "revoked" | "unknown";
export interface Push {
  // Initiate at most one request synchronously, checking the signal first.
  // Use retryable only when the provider established it did not accept the request.
  send(message: PushMessage, signal: AbortSignal): Promise<PushOutcome>;
}
export const systemClock: Clock = { now: () => new Date() };
