const paths = {
  brand: "M8 4h9a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8m3 3 3 3 6-7",
  menu: "M4 6h16M4 12h16M4 18h16",
  inbox:
    "M4 5h16l2 9v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4l2-9Zm-2 9h6l2 2h4l2-2h6",
  today:
    "M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm5 10h2v2h-2Z",
  upcoming:
    "M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm4 9 3 2-3 2",
  completed: "M9 12l2 2 4-4m7 2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  dashboard: "M4 4h6v6H4Zm10 0h6v6h-6ZM4 14h6v6H4Zm10 0h6v6h-6Z",
  notifications:
    "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Zm-8 12a2 2 0 0 0 4 0",
  lists: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  settings: "M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M13 4v4m-6 2v4m8 2v4",
  states: "M4 5h16v14H4Zm0 4h16m-9 0v10",
  forward: "m10 6 6 6-6 6",
  back: "m14 6-6 6 6 6",
  close: "m6 6 12 12M18 6 6 18",
  plus: "M12 4v16M4 12h16",
  check: "m5 12 4 4L19 6",
  task: "M6 3h9l4 4v14H6Zm9 0v5h4M9 12h7m-7 4h7",
  info: "M12 11v5m0-8h.01m10 4a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <path
        d={paths[name]}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
