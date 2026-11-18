"use client";

import { usePathname, useRouter } from "next/navigation";

export function useLoginRedirect() {
  const router = useRouter();
  const path = encodeURIComponent(usePathname());
  return () => router.replace(`/login?returnTo=${path}&expired=1`);
}
