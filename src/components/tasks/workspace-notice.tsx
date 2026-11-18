"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Toast } from "@/components/shell/feedback";
import type { MessageKey } from "@/messages/catalog";
import { useLanguage } from "@/messages/provider";

const Notice = createContext<(message: MessageKey) => void>(() => {});

export function WorkspaceNotice({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [message, setMessage] = useState<MessageKey>();
  return (
    <Notice value={setMessage}>
      {children}
      <Toast
        message={message ? t(message) : ""}
        onDismiss={() => setMessage(undefined)}
      />
    </Notice>
  );
}

export function useWorkspaceNotice() {
  return useContext(Notice);
}
