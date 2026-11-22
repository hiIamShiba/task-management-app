import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { request } from "node:https";
import { describe, expect, it, vi } from "vitest";
import { readPushConfig } from "../../src/server/push/config.ts";
import {
  openSubscription,
  sealSubscription,
} from "../../src/server/push/crypto.ts";
import {
  isPublicPushAddress,
  pushEndpoint,
  publicPushLookup,
} from "../../src/server/push/endpoint.ts";
import {
  createWebPushTransport,
  pushStatus,
} from "../../src/server/push/transport.ts";
import { pushFixture, subscriptionFixture } from "../support/push-fixtures.ts";

vi.mock("node:https", () => ({ request: vi.fn() }));

describe("Web Push transport and stored device secrets", () => {
  it("restricts outbound endpoints to supported TLS origins and public address ranges", () => {
    for (const url of [
      subscriptionFixture().endpoint,
      "https://updates.push.services.mozilla.com/wpush/v2/test",
      "https://web.push.apple.com/example",
      "https://notify1.notify.windows.com/example",
    ])
      expect(pushEndpoint(url)).not.toBeNull();
    for (const url of [
      "http://fcm.googleapis.com/send",
      "https://127.0.0.1/send",
      "https://fcm.googleapis.com:9443/send",
      "https://me@fcm.googleapis.com/send",
      "https://fcm.googleapis.com/send#part",
      "https://fcm.googleapis.com.example.test/send",
      "https://badpush.apple.com/send",
      "https://fcm.googleapis.com/",
    ])
      expect(pushEndpoint(url)).toBeNull();
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.1.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.1.1",
      "198.18.0.1",
      "0.0.0.0",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "fe80::1",
      "2001:db8::1",
    ])
      expect(isPublicPushAddress(address)).toBe(false);
    expect(isPublicPushAddress("8.8.8.8")).toBe(true);
    expect(isPublicPushAddress("2606:4700::1")).toBe(true);
  });

  it("authenticates ciphertext and supports both old and active key versions", () => {
    const { config, nextConfig, env } = pushFixture();
    const input = subscriptionFixture();
    const id = randomUUID();
    const encrypted = sealSubscription(config, id, input);
    expect(encrypted.includes(Buffer.from(input.endpoint))).toBe(false);
    expect(openSubscription(nextConfig, id, 1, encrypted)).toEqual(input);
    expect(() => openSubscription(nextConfig, id, 2, encrypted)).toThrow();
    expect(() =>
      openSubscription(nextConfig, randomUUID(), 1, encrypted),
    ).toThrow();
    const tampered = Buffer.from(encrypted);
    tampered[13] ^= 1;
    expect(() => openSubscription(nextConfig, id, 1, tampered)).toThrow();
    expect(readPushConfig({})).toBeNull();
    expect(() =>
      readPushConfig({ ...env, PUSH_ENCRYPTION_VERSION: "9" }),
    ).toThrow("Invalid push configuration");
  });

  it("makes one DNS-guarded HTTPS request with an encrypted payload and rejects redirects", async () => {
    const { config } = pushFixture();
    const address = subscriptionFixture();
    const id = randomUUID();
    const end = vi.fn();
    const destroy = vi.fn();
    vi.mocked(request).mockImplementationOnce(((
      url: URL,
      opts: object,
      respond: (response: {
        statusCode: number;
        headers: { location: string };
        destroy: typeof destroy;
      }) => void,
    ) => {
      expect(url.href).toBe(address.endpoint);
      expect(opts).toMatchObject({
        lookup: publicPushLookup,
        agent: false,
        method: "POST",
      });
      const outgoing = new EventEmitter();
      return Object.assign(outgoing, {
        end(body: Buffer) {
          end(body);
          respond({
            statusCode: 307,
            headers: { location: "https://localhost/blocked" },
            destroy,
          });
        },
      });
      // The stub implements just the Node request and response members consumed by the adapter.
    }) as unknown as typeof request);
    const message = {
      messageKey: "push.dueBody",
      parameters: {},
      subscriptionId: id,
      encryptionKeyVersion: 1,
      encryptedSubscription: sealSubscription(config, id, address),
      idempotencyKey: "fixture-key",
      notification: {
        title: "Private fixture title",
        body: "Private fixture body",
        path: `/app/tasks/${id}`,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    const adapter = createWebPushTransport(config);
    const outcome = await adapter.send(message, new AbortController().signal);
    expect(outcome).toBe("rejected");
    expect(request).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledOnce();
    const payload: Buffer = end.mock.calls[0][0];
    expect(payload.includes(Buffer.from(message.notification.title))).toBe(
      false,
    );
    expect(pushStatus(201)).toBe("accepted");
    expect(pushStatus(410)).toBe("revoked");
    expect(pushStatus(429)).toBe("retryable");
    expect(pushStatus(500)).toBe("unknown");
  });
});
