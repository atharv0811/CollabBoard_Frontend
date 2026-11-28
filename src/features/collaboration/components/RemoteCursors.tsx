import { CollaboratorCursor } from "@/components/common/CollaboratorCursor";
import { worldToCanvas } from "@/features/workspace/canvas/viewport";
import { useWorkspaceStore } from "@/features/workspace/store/workspaceStore";
import { useCollabStore } from "../store/collabStore";

export function RemoteCursors() {
  const cursors = useCollabStore((state) => state.cursors);
  const users = useCollabStore((state) => state.users);
  const viewport = useWorkspaceStore((state) => state.viewport);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {Object.entries(cursors).map(([userId, cursor]) => {
        const user = users[userId];
        if (!user) return null;
        const point = worldToCanvas(viewport, cursor);
        return (
          <div
            key={userId}
            data-remote-cursor={userId}
            className="absolute top-0 left-0 transition-transform duration-75 ease-linear"
            style={{ transform: `translate(${point.x}px, ${point.y}px)` }}
          >
            <CollaboratorCursor name={user.name} tone={user.tone} />
          </div>
        );
      })}
    </div>
  );
}
