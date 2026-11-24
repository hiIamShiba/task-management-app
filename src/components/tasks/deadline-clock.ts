"use client";

import { useEffect, useRef, useState } from "react";
import type { Task } from "@/contracts/resources";

// A single timer serves all visible rows. Anchor elapsed time to the server
// snapshot so the device's timezone and clock settings cannot shift deadlines.
export function useDeadlineClock(
  asOf: number,
  rows: Pick<Task, "due_boundary_utc" | "status">[],
  refreshAt?: number,
) {
  const [tick, setTick] = useState({ asOf, now: asOf });
  const start = useRef(0);
  const now = tick.asOf === asOf ? tick.now : asOf;
  let next = refreshAt && refreshAt > now ? refreshAt : Infinity;
  for (const task of rows) {
    if (!task.due_boundary_utc || task.status === "completed") continue;
    const boundary = Date.parse(task.due_boundary_utc);
    if (boundary > now) next = Math.min(next, boundary);
  }
  useEffect(() => {
    start.current = performance.now();
  }, [asOf]);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const elapsed = () => asOf + Math.floor(performance.now() - start.current);
    const update = () => setTick({ asOf, now: elapsed() });
    const timer = window.setTimeout(
      update,
      Math.min(2_147_483_647, Math.max(1, next - elapsed())),
    );
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [asOf, next, now]);
  return now;
}
