"use client";

import { Feedback } from "@/components/shell/feedback";

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return (
    <main className="workspace-content">
      <Feedback state={{ kind: "error", recover: reset }} />
    </main>
  );
}
