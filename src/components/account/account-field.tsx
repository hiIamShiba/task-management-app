"use client";

import type { ComponentProps } from "react";
import type { FieldErrors } from "@/contracts/errors";
import { useLanguage } from "@/messages/provider";

export function AccountField({
  label,
  hint,
  errors,
  ...input
}: ComponentProps<"input"> & {
  name: string;
  label: string;
  hint?: string;
  errors: FieldErrors;
}) {
  const { t } = useLanguage();
  const { name } = input;
  const error = Object.hasOwn(errors, name) ? errors[name] : undefined;
  const description = [hint && `${name}-hint`, error && `${name}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input
        {...input}
        id={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={description || undefined}
      />
      {hint ? <small id={`${name}-hint`}>{hint}</small> : null}
      {error ? (
        <small className="account-error" id={`${name}-error`}>
          {t(error.message_key, error.params)}
        </small>
      ) : null}
    </div>
  );
}
