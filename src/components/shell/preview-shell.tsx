"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { formatCalendarDate, formatDateTime } from "@/messages/format";
import { useLanguage } from "@/messages/provider";
import { Toast, useToast } from "./feedback";
import { Icon } from "./icon";
import { LanguageSwitch } from "./language-switch";
import { DiscardDialog, Modal } from "./modal";
import {
  previewHref,
  viewMessages,
  views,
  type PreviewView,
} from "./preview-views";
import { StatePreview } from "./state-preview";
import { TaskEditor, type TaskFields } from "./task-editor";

const samples = [
  {
    title: "shell.samplePlan",
    description: "shell.samplePlanDescription",
    priority: "high",
    date: "2026-11-20T07:30:00Z",
  },
  {
    title: "shell.sampleReview",
    description: "shell.sampleReviewDescription",
    priority: "medium",
    date: "2026-11-21",
  },
  {
    title: "shell.sampleRead",
    description: "shell.sampleReadDescription",
    priority: "low",
    date: null,
  },
] as const;

function Navigation({
  view,
  onNavigate,
}: {
  view: PreviewView;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { t } = useLanguage();
  return (
    <nav className="workspace-nav" aria-label={t("shell.navigation")}>
      <ul>
        {views.map((item) => (
          <li
            key={item}
            className={
              item === "lists" || item === "states"
                ? "nav-separator"
                : undefined
            }
          >
            <a
              href={previewHref(item)}
              aria-current={view === item ? "page" : undefined}
              onClick={onNavigate}
            >
              <Icon name={item} />
              {t(viewMessages[item])}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function PreviewShell({
  view,
  signedIn,
}: {
  view: PreviewView;
  signedIn: boolean;
}) {
  const { locale, t } = useLanguage();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editorIndex, setEditorIndex] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<number, Partial<TaskFields>>>({});
  const [draft, setDraft] = useState<Partial<TaskFields>>({});
  const [discard, setDiscard] = useState<{ after: () => void } | null>(null);
  const toast = useToast();
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const bypassUnload = useRef(false);
  const main = useRef<HTMLElement>(null);

  const tasks = samples.map((sample, index) => ({
    title: edits[index]?.title ?? t(sample.title),
    description: edits[index]?.description ?? t(sample.description),
  }));
  const original = editorIndex === null ? undefined : tasks[editorIndex];
  const fields = original ? { ...original, ...draft } : undefined;
  const dirty =
    fields?.title !== original?.title ||
    fields?.description !== original?.description;

  useEffect(() => {
    if (!dirty) return;
    function confirmUnload(event: BeforeUnloadEvent) {
      if (bypassUnload.current) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", confirmUnload);
    return () => window.removeEventListener("beforeunload", confirmUnload);
  }, [dirty]);

  useEffect(() => {
    if (!drawerOpen) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    function closeOnDesktop() {
      if (desktop.matches) {
        setDrawerOpen(false);
        requestAnimationFrame(() => main.current?.focus());
      }
    }
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [drawerOpen]);

  useEffect(() => {
    if (editorIndex !== null || discard) return;
    const trigger = editorTrigger.current;
    if (!trigger) return;

    // Let the browser finish closing the discard dialog before focusing the row.
    const frame = requestAnimationFrame(() => {
      editorTrigger.current = null;
      if (trigger.isConnected) trigger.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [discard, editorIndex]);

  function closeEditor() {
    setDraft({});
    setEditorIndex(null);
  }

  function requestClose() {
    if (dirty) setDiscard({ after: closeEditor });
    else closeEditor();
  }

  function openTask(event: MouseEvent<HTMLButtonElement>, index: number) {
    const trigger = event.currentTarget;
    if (index === editorIndex) {
      document.getElementById("task-editor-title")?.focus();
      return;
    }
    const open = () => {
      editorTrigger.current = trigger;
      toast.dismiss();
      setDraft({});
      setEditorIndex(index);
    };
    if (dirty) {
      trigger.focus();
      setDiscard({ after: open });
    } else open();
  }

  function handleNavigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    setDrawerOpen(false);
    if (event.currentTarget.getAttribute("aria-current") === "page") {
      event.preventDefault();
      requestAnimationFrame(() => main.current?.focus());
      return;
    }
    if (dirty) {
      event.preventDefault();
      const href = event.currentTarget.href;
      // The discard dialog already confirmed leaving this document.
      setDiscard({
        after: () => {
          bypassUnload.current = true;
          window.location.assign(href);
        },
      });
    }
  }

  function saveTask(updated: TaskFields) {
    if (editorIndex === null || !original) return;
    const changes = { ...edits[editorIndex] };
    if (updated.title !== original.title) changes.title = updated.title;
    if (updated.description !== original.description)
      changes.description = updated.description;
    setEdits({ ...edits, [editorIndex]: changes });
    toast.show("shell.sampleSaved");
    closeEditor();
  }

  return (
    <div className="shell" data-editor-open={Boolean(fields)}>
      <a className="skip-link" href="#main-content" tabIndex={0}>
        {t("a11y.skipContent")}
      </a>
      <header className="shell-header">
        <div className="brand">
          <button
            type="button"
            className="icon-button menu-button"
            ref={drawerTrigger}
            aria-label={t("nav.menu")}
            aria-haspopup="dialog"
            aria-controls="workspace-drawer"
            aria-expanded={drawerOpen}
            onClick={() => {
              drawerTrigger.current?.focus();
              setDrawerOpen(true);
            }}
          >
            <Icon name="menu" />
          </button>
          <span className="brand-mark">
            <Icon name="brand" />
          </span>
          <span className="brand-name">{t("app.name")}</span>
        </div>
        {signedIn ? (
          <Link href="/app/settings/profile" className="button">
            {t("nav.language")}
          </Link>
        ) : (
          <LanguageSwitch />
        )}
      </header>

      <aside className="shell-sidebar">
        <Navigation view={view} onNavigate={handleNavigate} />
      </aside>

      <main id="main-content" tabIndex={-1} className="shell-main" ref={main}>
        <div className="view-content">
          <p className="preview-label">{t("shell.preview")}</p>
          <h1>{t(viewMessages[view])}</h1>
          {view === "inbox" ? (
            <section className="samples" aria-labelledby="sample-heading">
              <p className="sample-notice">
                <Icon name="info" />
                {t("shell.sampleNotice")}
              </p>
              <h2 id="sample-heading">{t("shell.sampleTasks")}</h2>
              <ul className="sample-list">
                {samples.map((sample, index) => (
                  <li key={sample.title}>
                    <button
                      type="button"
                      className="task-row"
                      aria-label={t("a11y.openTask", {
                        title: tasks[index].title,
                      })}
                      aria-expanded={editorIndex === index}
                      aria-controls={
                        editorIndex === index ? "task-editor" : undefined
                      }
                      onClick={(event) => openTask(event, index)}
                    >
                      <span className="row-mark">
                        <Icon name="task" />
                      </span>
                      <span className="row-text">
                        <span className="row-title">{tasks[index].title}</span>
                        <span className="row-meta">
                          <span
                            className="priority"
                            data-priority={sample.priority}
                          >
                            {t(`priority.${sample.priority}`)}
                          </span>
                          {sample.date === null ? (
                            t("task.noDueDate")
                          ) : (
                            <time dateTime={sample.date}>
                              {sample.date.includes("T")
                                ? formatDateTime(
                                    locale,
                                    new Date(sample.date),
                                    "Asia/Ho_Chi_Minh",
                                  )
                                : formatCalendarDate(locale, sample.date)}
                            </time>
                          )}
                        </span>
                      </span>
                      <Icon name="forward" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : view === "states" ? (
            <StatePreview />
          ) : (
            <p className="sample-notice">
              <Icon name="info" />
              {t("shell.previewScope")}
            </p>
          )}
        </div>
        {fields && (
          <TaskEditor
            key={editorIndex}
            fields={fields}
            onChange={(change) => setDraft({ ...draft, ...change })}
            onClose={requestClose}
            onSave={saveTask}
          />
        )}
      </main>

      <Modal
        id="workspace-drawer"
        open={drawerOpen}
        appearance="drawer"
        title={t("nav.menu")}
        onDismiss={() => setDrawerOpen(false)}
      >
        <button
          type="button"
          className="icon-button drawer-close"
          data-initial-focus
          aria-label={t("common.close")}
          onClick={() => setDrawerOpen(false)}
        >
          <Icon name="close" />
        </button>
        <Navigation view={view} onNavigate={handleNavigate} />
      </Modal>
      <DiscardDialog
        open={Boolean(discard)}
        onDismiss={() => setDiscard(null)}
        onDiscard={() => {
          discard?.after();
          setDiscard(null);
        }}
      />
      <Toast
        message={toast.message}
        onDismiss={() => {
          toast.dismiss();
          main.current?.focus();
        }}
      />
    </div>
  );
}
