"use client";

import { useRef, useState } from "react";
import { errorEnvelopeSchema } from "@/contracts/errors";
import { useLanguage } from "@/messages/provider";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly detail: ReturnType<typeof errorEnvelopeSchema.parse>["error"],
  ) {
    super(detail.code);
  }
}

async function expectSuccess(response: Response): Promise<Response> {
  if (response.ok) return response;
  const result = errorEnvelopeSchema.safeParse(await response.json());
  if (!result.success) throw new Error("Invalid error response");
  throw new ApiRequestError(response.status, result.data.error);
}

export function sendAccountRequest(
  path:
    | "auth/login"
    | "auth/logout"
    | "auth/register"
    | "auth/password-reset/request"
    | "auth/password-reset/confirm"
    | "me",
  input?: unknown,
  version?: number,
) {
  return sendApiRequest(
    path,
    version === undefined ? "POST" : "PATCH",
    input,
    version,
  );
}

export async function sendApiRequest(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
  input?: unknown,
  version?: number,
) {
  if (method === "GET")
    return expectSuccess(await fetch(`/api/v1/${path}`, { cache: "no-store" }));
  const bootstrap = await expectSuccess(
    await fetch("/api/v1/auth/csrf", { cache: "no-store" }),
  );
  const { csrf_token } = await bootstrap.json();
  return expectSuccess(
    await fetch(`/api/v1/${path}`, {
      method,
      headers: {
        "X-CSRF-Token": csrf_token,
        ...(input === undefined ? {} : { "Content-Type": "application/json" }),
        ...(version === undefined ? {} : { "If-Match": `"${version}"` }),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    }),
  );
}

export function useApiRequest() {
  const { t } = useLanguage();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  async function run(action: () => Promise<void>, onUnauthorized?: () => void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      if (
        failure instanceof ApiRequestError &&
        failure.status === 401 &&
        onUnauthorized
      ) {
        onUnauthorized();
      } else {
        setError(
          failure instanceof Error ? failure : new Error("API request failed"),
        );
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const detail = error instanceof ApiRequestError ? error.detail : null;
  return {
    pending,
    run,
    code: detail?.code,
    message: detail
      ? t(detail.message_key, detail.params)
      : error
        ? t("error.generic")
        : null,
    fields: detail?.fields ?? {},
  };
}

export { useApiRequest as useAccountRequest };
