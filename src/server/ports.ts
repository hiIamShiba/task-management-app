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
export interface Push {
  send(message: {
    subscriptionId: string;
    messageKey: string;
    parameters: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{
    state: "accepted" | "rejected" | "unknown";
    reference?: string;
  }>;
}
export const systemClock: Clock = { now: () => new Date() };
