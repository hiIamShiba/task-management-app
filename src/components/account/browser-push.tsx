"use client";

import { useEffect, useId, useState } from "react";
import {
  pushSubscriptionIdSchema,
  pushSubscriptionListSchema,
} from "@/contracts/push";
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "@/components/tasks/use-login-redirect";
import { sendApiRequest, useApiRequest } from "./account-request";

const messages = {
  loading: "common.loading",
  unsupported: "notifications.unsupported",
  unavailable: "notifications.pushUnavailable",
  denied: "notifications.denied",
  unsubscribed: "notifications.unsubscribed",
  subscribed: "notifications.subscribed",
  failed: "notifications.failed",
} as const;

type Device = {
  registration: ServiceWorkerRegistration | undefined;
  subscription: PushSubscription | null;
  publicKey: string;
  id?: string;
};
type State = {
  status: keyof typeof messages;
  device?: Device;
  revocableId?: string;
};
const path = "push-subscriptions";
const key = (owner: string) => `task-app:push:${owner}`;

async function fingerprint(endpoint: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(endpoint),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function inspectDevice(owner: string): Promise<State> {
  if (
    !window.isSecureContext ||
    !("Notification" in window) ||
    !("PushManager" in window) ||
    !("serviceWorker" in navigator)
  )
    return { status: "unsupported" };
  const { items, application_server_key: publicKey } =
    pushSubscriptionListSchema.parse(await (await sendApiRequest(path)).json());
  const binding = localStorage.getItem(key(owner));
  const revocableId = items.find(({ id }) => binding?.startsWith(`${id}:`))?.id;
  if (Notification.permission === "denied")
    return { status: "denied", revocableId };
  if (!publicKey) return { status: "unavailable", revocableId };
  const registration = await navigator.serviceWorker.getRegistration("/app/");
  const subscription =
    (await registration?.pushManager.getSubscription()) ?? null;
  const device = { registration, subscription, publicKey };
  if (subscription && Notification.permission === "granted") {
    const endpoint = await fingerprint(subscription.endpoint);
    if (revocableId && binding === `${revocableId}:${endpoint}`)
      return { status: "subscribed", device: { ...device, id: revocableId } };
  }
  return { status: "unsubscribed", device };
}

export function BrowserPush({ owner }: { owner: string }) {
  const { t } = useLanguage();
  const heading = useId();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let current = true;
    void inspectDevice(owner).then(
      (result) => {
        if (current) setState(result);
      },
      () => {
        if (current) setState({ status: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, [owner]);

  function enable(device: Device) {
    void request.run(async () => {
      // The permission request runs directly in the explicit click handler.
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (permission !== "granted") {
        setState(
          permission === "denied"
            ? { status: "denied" }
            : { status: "unsubscribed", device },
        );
        return;
      }
      const registration =
        device.registration ??
        (await navigator.serviceWorker.register("/push-worker.js", {
          scope: "/app/",
        }));
      const activeRegistration = registration.active
        ? registration
        : await navigator.serviceWorker.ready;
      const subscription =
        device.subscription ??
        (await activeRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: device.publicKey,
        }));
      const { endpoint, keys } = subscription.toJSON();
      const response = await sendApiRequest(path, "POST", { endpoint, keys });
      const { id } = pushSubscriptionIdSchema.parse(await response.json());
      localStorage.setItem(
        key(owner),
        `${id}:${await fingerprint(subscription.endpoint)}`,
      );
      setState({
        status: "subscribed",
        device: {
          ...device,
          registration: activeRegistration,
          subscription,
          id,
        },
      });
    }, goToLogin);
  }

  function disable(id: string, device?: Device) {
    void request.run(async () => {
      await sendApiRequest(`${path}/${id}`, "DELETE");
      localStorage.removeItem(key(owner));
      if (!device) {
        setState({ status: state.status });
        return;
      }
      setState({
        status: "unsubscribed",
        device: { ...device, id: undefined },
      });
      await device.subscription?.unsubscribe();
      setState({
        status: "unsubscribed",
        device: { ...device, subscription: null, id: undefined },
      });
    }, goToLogin);
  }

  const device = state.device;
  const revocableId = device?.id ?? state.revocableId;
  return (
    <section
      className="profile-form browser-push"
      aria-labelledby={heading}
      aria-busy={request.pending || undefined}
    >
      <h2 id={heading}>{t("notifications.browserPush")}</h2>
      <p aria-live="polite" aria-atomic="true">
        {t(messages[state.status])}
      </p>
      {request.message && (
        <p role="alert" className="account-error">
          {request.code ? request.message : t("notifications.failed")}
        </p>
      )}
      {revocableId ? (
        <button
          type="button"
          className="button"
          disabled={request.pending}
          onClick={() => disable(revocableId, device)}
        >
          {t("notifications.disablePush")}
        </button>
      ) : device ? (
        <button
          type="button"
          className="button"
          disabled={request.pending}
          onClick={() => enable(device)}
        >
          {t("notifications.enablePush")}
        </button>
      ) : (
        state.status === "failed" && (
          <button
            type="button"
            className="button"
            disabled={request.pending}
            onClick={() =>
              void request.run(
                async () => setState(await inspectDevice(owner)),
                goToLogin,
              )
            }
          >
            {t("common.retry")}
          </button>
        )
      )}
      {state.status === "subscribed" && (
        <p className="muted">{t("notifications.deliveryNote")}</p>
      )}
    </section>
  );
}
