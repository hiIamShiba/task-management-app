"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/shell/icon";
import { Modal } from "@/components/shell/modal";
import { useLanguage } from "@/messages/provider";

export function WorkspaceDrawer({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const resize = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", resize);
    return () => desktop.removeEventListener("change", resize);
  }, [open]);
  return (
    <>
      <button
        type="button"
        className="icon-button menu-button"
        aria-label={t("nav.menu")}
        aria-controls="workspace-drawer"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(true);
        }}
      >
        <Icon name="menu" />
      </button>
      <Modal
        id="workspace-drawer"
        open={open}
        title={t("nav.menu")}
        appearance="drawer"
        onDismiss={() => setOpen(false)}
      >
        <button
          type="button"
          className="icon-button drawer-close"
          data-initial-focus
          aria-label={t("common.close")}
          onClick={() => setOpen(false)}
        >
          <Icon name="close" />
        </button>
        {open && (
          <div
            onClick={(event) => {
              if (
                event.target instanceof Element &&
                event.target.closest("a[href]")
              )
                setOpen(false);
            }}
          >
            {children}
          </div>
        )}
      </Modal>
    </>
  );
}
