"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Field } from "@/components/shell/feedback";
import { Modal } from "@/components/shell/modal";
import { countedListSchema, type CountedList } from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "./use-login-redirect";
import { DeletionDialog } from "./deletion-dialog";
import { listHref } from "./task-copy";
import { useWorkspaceNotice } from "./workspace-notice";

export function CreateListButton() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button workspace-create-list"
        onClick={() => setOpen(true)}
      >
        {t("list.create")}
      </button>
      {open && <ListForm onDismiss={() => setOpen(false)} />}
    </>
  );
}

export function ListActions({ list }: { list: CountedList }) {
  const { t } = useLanguage();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const [action, setAction] = useState<"rename" | "delete">();
  const dismiss = () => setAction(undefined);
  if (list.is_system) return null;
  return (
    <div
      className="actions"
      role="group"
      aria-label={t("a11y.listActions", { name: list.name })}
    >
      <button
        type="button"
        className="button"
        onClick={() => setAction("rename")}
      >
        {t("list.rename")}
      </button>
      <button
        type="button"
        className="button workspace-danger-link"
        onClick={() => setAction("delete")}
      >
        {t("list.delete")}
      </button>
      {action === "rename" && <ListForm list={list} onDismiss={dismiss} />}
      {action === "delete" && (
        <DeletionDialog
          kind="list"
          id={list.id}
          onDismiss={dismiss}
          onDeleted={() => {
            dismiss();
            router.replace("/app/inbox");
            router.refresh();
            notice("list.deleted");
          }}
        />
      )}
    </div>
  );
}

function ListForm({
  list,
  onDismiss,
}: {
  list?: CountedList;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const { run, pending, message, fields, code } = useApiRequest();
  const [base, setBase] = useState(list);
  const [name, setName] = useState(list?.name ?? "");
  const [invalid, setInvalid] = useState(false);
  const [reloaded, setReloaded] = useState(false);
  const validName =
    Array.from(name.trim()).length >= 1 &&
    Array.from(name.trim()).length <= 200;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validName) {
      setInvalid(true);
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    void run(async () => {
      const response = base
        ? await sendApiRequest(
            `lists/${base.id}`,
            "PATCH",
            { name },
            base.version,
          )
        : await sendApiRequest("lists", "POST", { name });
      const saved = countedListSchema.parse(await response.json());
      onDismiss();
      if (!base) router.push(listHref(saved));
      router.refresh();
      notice(base ? "list.renamed" : "list.created");
    }, goToLogin);
  }

  return (
    <Modal
      open
      title={t(list ? "list.rename" : "list.create")}
      busy={pending}
      onDismiss={() => {
        if (!pending) onDismiss();
      }}
    >
      <form className="account-form" onSubmit={save} noValidate>
        <Field
          label={t("list.name")}
          error={
            (invalid && !validName) || fields.name
              ? t("list.nameInvalid", { max: 200 })
              : undefined
          }
        >
          {(props) => (
            <input
              {...props}
              required
              data-initial-focus
              value={name}
              readOnly={pending}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        {message && (
          <p role="alert" className="account-error">
            {message}
          </p>
        )}
        {reloaded && (
          <p role="status">
            {t("list.currentName", { name: base?.name ?? "" })}
          </p>
        )}
        {base && code === "VERSION_CONFLICT" && (
          <button
            type="button"
            className="button"
            onClick={() =>
              void run(async () => {
                const response = await sendApiRequest(`lists/${base.id}`);
                setBase(countedListSchema.parse(await response.json()));
                setReloaded(true);
              }, goToLogin)
            }
          >
            {t("common.reload")}
          </button>
        )}
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={onDismiss}
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            className="button button--primary"
            disabled={pending || code === "VERSION_CONFLICT"}
          >
            {t(
              pending ? "common.saving" : base ? "common.save" : "list.create",
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
