import { Feedback } from "@/components/shell/feedback";

export default function Loading() {
  return (
    <div className="workspace-content">
      <Feedback state={{ kind: "loading" }} />
    </div>
  );
}
