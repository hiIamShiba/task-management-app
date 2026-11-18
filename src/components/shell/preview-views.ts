export const views = [
  "inbox",
  "today",
  "upcoming",
  "completed",
  "dashboard",
  "lists",
  "settings",
  "states",
] as const;
export type PreviewView = (typeof views)[number];

export const viewMessages = {
  inbox: "nav.inbox",
  today: "nav.today",
  upcoming: "nav.upcoming",
  completed: "nav.completed",
  dashboard: "nav.dashboard",
  lists: "nav.lists",
  settings: "nav.settings",
  states: "shell.states",
} as const satisfies Record<PreviewView, string>;

export function getPreviewView(value: unknown): PreviewView {
  return views.find((view) => view === value) ?? "inbox";
}

export function previewHref(view: PreviewView): string {
  return `/preview${view === "inbox" ? "" : `?view=${view}`}#main-content`;
}
