import { useMemo } from "react";
import { AvatarStack } from "@/components/common/Avatar";
import { useCollabStore } from "../store/collabStore";

const MAX_VISIBLE = 4;

interface CollaboratorsStackProps {
  className?: string;
}

export function CollaboratorsStack({ className }: CollaboratorsStackProps) {
  const users = useCollabStore((state) => state.users);
  const selfId = useCollabStore((state) => state.selfId);

  const people = useMemo(() => {
    const all = Object.values(users).sort((a, b) => Number(b.userId === selfId) - Number(a.userId === selfId));
    return { visible: all.slice(0, MAX_VISIBLE), hidden: Math.max(0, all.length - MAX_VISIBLE) };
  }, [users, selfId]);

  if (people.visible.length === 0) return null;

  return (
    <div
      role="group"
      aria-label={`${people.visible.length + people.hidden} connected collaborators`}
      className={className}
    >
      <AvatarStack
        people={people.visible.map((user) => ({ name: user.name, tone: user.tone }))}
        extra={people.hidden}
        size="sm"
      />
    </div>
  );
}
