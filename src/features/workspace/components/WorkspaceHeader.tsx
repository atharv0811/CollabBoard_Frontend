import { useState } from "react";
import { UserPlus } from "lucide-react";
import { Avatar } from "@/components/common/Avatar";
import { Divider } from "@/components/common/Divider";
import { Tooltip } from "@/components/common/Tooltip";
import { Button } from "@/components/ui/button";
import { UserMenu } from "@/features/auth/components/UserMenu";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { CollaboratorsStack } from "@/features/collaboration/components/CollaboratorsStack";
import { ShareDialog } from "@/features/collaboration/components/ShareDialog";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "../store/workspaceStore";

interface WorkspaceHeaderProps {
  className?: string;
}

export function WorkspaceHeader({ className }: WorkspaceHeaderProps) {
  const user = useCurrentUser();
  const boardId = useWorkspaceStore((state) => state.boardId);
  const [sharing, setSharing] = useState(false);
  const openShare = () => setSharing(true);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="hidden h-11 items-center gap-2 surface-floating px-2 xl:flex">
        <CollaboratorsStack />
        <Divider orientation="vertical" />
        <Tooltip label="Invite collaborators" side="bottom">
          <Button variant="ghost" size="sm" aria-label="Invite collaborators" disabled={!boardId} onClick={openShare}>
            <UserPlus aria-hidden="true" />
            Invite
          </Button>
        </Tooltip>
      </div>

      <Tooltip label="Invite collaborators" side="bottom" className="xl:hidden">
        <Button
          variant="outline"
          size="icon"
          aria-label="Invite collaborators"
          disabled={!boardId}
          onClick={openShare}
          className="size-11 rounded-panel shadow-floating"
        >
          <UserPlus aria-hidden="true" />
        </Button>
      </Tooltip>

      <UserMenu triggerClassName="inline-flex size-11 items-center justify-center surface-floating transition-colors duration-150 hover:bg-accent">
        <Avatar name={user?.name ?? "Account"} size="sm" online />
      </UserMenu>

      {sharing && boardId && <ShareDialog boardId={boardId} onClose={() => setSharing(false)} />}
    </div>
  );
}
