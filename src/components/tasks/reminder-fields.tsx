"use client";

import { useId } from "react";
import { reminderOffsets, type ReminderOffset } from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";

const labels = {
  0: "reminder.atDue",
  15: "reminder.before15m",
  30: "reminder.before30m",
  60: "reminder.before1h",
  120: "reminder.before2h",
  1440: "reminder.before1d",
} as const;

export function ReminderFields({
  available,
  offsets,
  onChange,
  disabled,
  cleared,
  invalid,
}: {
  available: boolean;
  offsets: ReminderOffset[];
  onChange: (offsets: ReminderOffset[]) => void;
  disabled: boolean;
  cleared: boolean;
  invalid?: boolean;
}) {
  const { t } = useLanguage();
  const hint = useId();
  if (!available)
    return (
      <p className="muted" role={cleared ? "status" : undefined}>
        {t(cleared ? "reminder.cleared" : "reminder.requiresTime")}
      </p>
    );
  return (
    <fieldset
      className="repeat-days"
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={offsets.length || invalid ? hint : undefined}
    >
      <legend>{t("reminder.label")}</legend>
      <div>
        {reminderOffsets.map((offset) => (
          <label key={offset}>
            <input
              type="checkbox"
              checked={offsets.includes(offset)}
              onChange={({ target }) =>
                onChange(
                  target.checked
                    ? [...offsets, offset].sort((a, b) => a - b)
                    : offsets.filter((value) => value !== offset),
                )
              }
            />
            {t(labels[offset])}
          </label>
        ))}
      </div>
      {(offsets.length > 0 || invalid) && (
        <p id={hint} className={invalid ? "field-error" : "muted"}>
          {t(invalid ? "error.invalidField" : "reminder.pastSkipped")}
        </p>
      )}
    </fieldset>
  );
}
