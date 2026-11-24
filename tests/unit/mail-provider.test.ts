import { EventEmitter } from "node:events";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { request as httpsRequest } from "node:https";
import { describe, expect, it } from "vitest";
import {
  createHttpsMailProvider,
  DEFAULT_RESEND_API_URL,
  mailProviderStatus,
  readMailProviderConfig,
} from "../../src/server/mail/provider.ts";

describe("transactional email provider adapter", () => {
  it("parses valid resend configuration and rejects insecure or incomplete settings", () => {
    expect(readMailProviderConfig({})).toBeUndefined();
    expect(readMailProviderConfig({ MAIL_PROVIDER: "local" })).toBeUndefined();
    expect(
      readMailProviderConfig({
        MAIL_PROVIDER: "resend",
        MAIL_API_KEY: "re_test_key",
        MAIL_FROM: "Task Manager <no-reply@example.com>",
      }),
    ).toEqual({
      provider: "resend",
      apiKey: "re_test_key",
      from: "Task Manager <no-reply@example.com>",
      endpoint: new URL(DEFAULT_RESEND_API_URL),
    });

    for (const bad of [
      { MAIL_PROVIDER: "smtp" },
      { MAIL_PROVIDER: "resend", MAIL_API_KEY: "re_only" },
      {
        MAIL_PROVIDER: "resend",
        MAIL_API_KEY: "re_test",
        MAIL_FROM: "no-reply@example.com",
        MAIL_API_URL: "http://api.resend.com/emails",
      },
      {
        MAIL_PROVIDER: "resend",
        MAIL_API_KEY: "re_test\r\nX-Injected: 1",
        MAIL_FROM: "no-reply@example.com",
      },
    ]) {
      expect(() => readMailProviderConfig(bad)).toThrow();
    }
  });

  it("maps HTTP response statuses conservatively", () => {
    expect(mailProviderStatus(200)).toBe("accepted");
    expect(mailProviderStatus(202)).toBe("accepted");
    expect(mailProviderStatus(429)).toBe("retryable");
    expect(mailProviderStatus(503)).toBe("retryable");
    expect(mailProviderStatus(400)).toBe("rejected");
    expect(mailProviderStatus(401)).toBe("rejected");
    expect(mailProviderStatus(422)).toBe("rejected");
    expect(mailProviderStatus(302)).toBe("unknown");
    expect(mailProviderStatus(500)).toBe("unknown");
    expect(mailProviderStatus(502)).toBe("unknown");
  });

  it("sends plain-text JSON with Idempotency-Key and handles aborts and network errors as unknown", async () => {
    const config = readMailProviderConfig({
      MAIL_PROVIDER: "resend",
      MAIL_API_KEY: "re_scoped_key",
      MAIL_FROM: "Task Manager <no-reply@example.com>",
    })!;

    let capturedHeaders: Record<string, string> | undefined;
    let capturedBody = "";
    const fakeRequest = ((
      _url: URL,
      options: { headers: Record<string, string> },
      cb: (res: IncomingMessage) => void,
    ) => {
      capturedHeaders = options.headers;
      const req = new EventEmitter() as ClientRequest;
      req.end = ((chunk?: Buffer | string) => {
        capturedBody = chunk ? chunk.toString("utf8") : "";
        const res = new EventEmitter() as IncomingMessage;
        res.statusCode = 200;
        res.resume = () => res;
        cb(res);
        return req;
      }) as ClientRequest["end"];
      return req;
    }) as unknown as typeof httpsRequest;

    const provider = createHttpsMailProvider(config, fakeRequest);
    const message = {
      to: "user@example.com",
      subject: "Reset your password",
      text: "Open https://tasks.example.com/reset-password?token=abc",
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
      expiresAt: new Date(Date.now() + 60_000),
    };

    const accepted = await provider.send(message, new AbortController().signal);
    expect(accepted).toEqual({ state: "accepted" });
    expect(capturedHeaders?.Authorization).toBe("Bearer re_scoped_key");
    expect(capturedHeaders?.["Idempotency-Key"]).toBe(message.idempotencyKey);
    expect(JSON.parse(capturedBody)).toEqual({
      from: config.from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
    });

    const aborted = new AbortController();
    aborted.abort();
    expect(await provider.send(message, aborted.signal)).toEqual({
      state: "unknown",
    });

    const failingRequest = (() => {
      const req = new EventEmitter() as ClientRequest;
      req.end = (() => {
        queueMicrotask(() => req.emit("error", new Error("ECONNRESET")));
        return req;
      }) as ClientRequest["end"];
      return req;
    }) as unknown as typeof httpsRequest;

    const failingProvider = createHttpsMailProvider(config, failingRequest);
    expect(
      await failingProvider.send(message, new AbortController().signal),
    ).toEqual({ state: "unknown" });
  });
});
