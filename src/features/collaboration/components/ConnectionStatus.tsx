import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCollabStore } from "../store/collabStore";
import type { ConnectionStatus as ConnectionState } from "../types/collabTypes";

const APPEARANCE: Record<ConnectionState, { label: string; dot: string; pulse?: boolean } | null> = {
  idle: null,
  connecting: { label: "Connecting…", dot: "bg-tone-amber", pulse: true },
  connected: { label: "Live", dot: "bg-success" },
  reconnecting: { label: "Reconnecting…", dot: "bg-tone-amber", pulse: true },
  error: { label: "Disconnected", dot: "bg-destructive" },
};

interface ConnectionStatusProps {
  className?: string;
}

export function ConnectionStatus({ className }: ConnectionStatusProps) {
  const status = useCollabStore((state) => state.status);
  const role = useCollabStore((state) => state.role);
  const appearance = APPEARANCE[status];

  if (!appearance && role !== "VIEWER") return null;

  return (
    <span className={cn("flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground", className)}>
      {appearance && (
        <span role="status" aria-live="polite" data-connection-status={status} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn("size-2 shrink-0 rounded-full", appearance.dot, appearance.pulse && "animate-pulse")}
          />
          {appearance.label}
        </span>
      )}
      {role === "VIEWER" && (
        <span
          data-view-only=""
          className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[0.6875rem] font-medium"
        >
          <Eye aria-hidden="true" className="size-3" />
          View only
        </span>
      )}
    </span>
  );
}
