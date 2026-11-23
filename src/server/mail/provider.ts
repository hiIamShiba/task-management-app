import "server-only";
import { request as httpsRequest } from "node:https";
import type { Mail, MailOutcome } from "../ports.ts";

export const DEFAULT_RESEND_API_URL = "https://api.resend.com/emails";

export type MailProviderConfig = {
  provider: "resend";
  apiKey: string;
  from: string;
  endpoint: URL;
};

export function mailProviderStatus(status: number): MailOutcome["state"] {
  if (status >= 200 && status < 300) return "accepted";
  if (status === 429 || status === 503) return "retryable";
  if (status >= 400 && status < 500) return "rejected";
  return "unknown";
}

export function readMailProviderConfig(
  source: Record<string, string | undefined> = process.env,
): MailProviderConfig | undefined {
  const provider = source.MAIL_PROVIDER?.trim().toLowerCase();
  if (!provider || provider === "local") return undefined;
  if (provider !== "resend") {
    throw new Error("Unsupported MAIL_PROVIDER; expected local or resend");
  }
  const apiKey = source.MAIL_API_KEY?.trim();
  const from = source.MAIL_FROM?.trim();
  if (!apiKey || !from) {
    throw new Error("MAIL_PROVIDER=resend requires MAIL_API_KEY and MAIL_FROM");
  }
  if (/[\r\n]/.test(apiKey) || /[\r\n]/.test(from)) {
    throw new Error("Invalid MAIL_API_KEY or MAIL_FROM");
  }
  const rawUrl = source.MAIL_API_URL?.trim() || DEFAULT_RESEND_API_URL;
  let endpoint: URL;
  try {
    endpoint = new URL(rawUrl);
  } catch {
    throw new Error("Invalid MAIL_API_URL");
  }
  if (
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error("MAIL_API_URL must be an HTTPS URL without credentials");
  }
  return { provider: "resend", apiKey, from, endpoint };
}

type RequestImpl = typeof httpsRequest;

export function createHttpsMailProvider(
  config: MailProviderConfig,
  requestImpl: RequestImpl = httpsRequest,
): Mail {
  return {
    send(message, signal) {
      if (signal.aborted) return Promise.resolve({ state: "unknown" });
      const payload = Buffer.from(
        JSON.stringify({
          from: config.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
        }),
        "utf8",
      );
      return new Promise<MailOutcome>((resolve) => {
        // Native HTTPS sends directly to the configured endpoint and does not follow redirects.
        const req = requestImpl(
          config.endpoint,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json; charset=utf-8",
              "Content-Length": String(payload.byteLength),
              "Idempotency-Key": message.idempotencyKey,
            },
            agent: false,
            signal,
          },
          (response) => {
            const state = mailProviderStatus(response.statusCode ?? 0);
            response.resume();
            resolve({ state });
          },
        );
        req.on("error", () => resolve({ state: "unknown" }));
        req.end(payload);
      });
    },
  };
}
