import "server-only";

export interface Clock {
  now(): Date;
}
export interface Calendar {
  localDate(instant: string, timezone: string): string;
  resolve(localDate: string, localTime: string, timezone: string): string;
}
export interface Mail {
  send(message: {
    to: string;
    subject: string;
    text: string;
    idempotencyKey: string;
  }): Promise<{ reference: string }>;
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
