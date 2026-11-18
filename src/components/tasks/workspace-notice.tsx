"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Toast, useToast } from "@/components/shell/feedback";
import type { MessageKey } from "@/messages/catalog";

const Notice = createContext<(message: MessageKey) => void>(() => {});

export function WorkspaceNotice({ children }: { children: ReactNode }) {
  const toast = useToast();
  return (
    <Notice value={toast.show}>
      {children}
      <Toast message={toast.message} onDismiss={toast.dismiss} />
    </Notice>
  );
}

export function useWorkspaceNotice() {
  return useContext(Notice);
}
