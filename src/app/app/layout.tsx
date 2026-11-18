import { WorkspaceNotice } from "@/components/tasks/workspace-notice";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceNotice>{children}</WorkspaceNotice>;
}
