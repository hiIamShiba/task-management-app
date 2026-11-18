"use client";

import { useRef, useState } from "react";
import { errorEnvelopeSchema } from "@/contracts/errors";
import { useLanguage } from "@/messages/provider";

class AccountRequestError extends Error {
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
  throw new AccountRequestError(response.status, result.data.error);
}

export async function sendAccountRequest(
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
  const bootstrap = await expectSuccess(
    await fetch("/api/v1/auth/csrf", { cache: "no-store" }),
  );
  const { csrf_token } = await bootstrap.json();
  return expectSuccess(
    await fetch(`/api/v1/${path}`, {
      method: version === undefined ? "POST" : "PATCH",
      headers: {
        "X-CSRF-Token": csrf_token,
        ...(input === undefined ? {} : { "Content-Type": "application/json" }),
        ...(version === undefined ? {} : { "If-Match": `"${version}"` }),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    }),
  );
}

export function useAccountRequest() {
  const { t } = useLanguage();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AccountRequestError | Error | null>(null);
  async function run(action: () => Promise<void>, onUnauthorized?: () => void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      if (
        failure instanceof AccountRequestError &&
        failure.status === 401 &&
        onUnauthorized
      ) {
        onUnauthorized();
      } else {
        setError(
          failure instanceof Error
            ? failure
            : new Error("Account request failed"),
        );
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const detail = error instanceof AccountRequestError ? error.detail : null;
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
