import { useMemo } from "react";
import type { CanvasElement } from "@/features/workspace/canvas/elements";
import { elementBounds } from "@/features/workspace/canvas/hitTest";
import { padBounds } from "@/features/workspace/canvas/selection";
import { cn } from "@/lib/utils";
import { useCollabStore } from "../store/collabStore";
import type { PresenceTone } from "../types/collabTypes";

const toneStroke: Record<PresenceTone, string> = {
  amber: "stroke-tone-amber",
  rose: "stroke-tone-rose",
  sky: "stroke-tone-sky",
  lime: "stroke-tone-lime",
  teal: "stroke-tone-teal",
};

interface RemoteSelectionsProps {
  elements: readonly CanvasElement[];
  zoom: number;
}

export function RemoteSelections({ elements, zoom }: RemoteSelectionsProps) {
  const selections = useCollabStore((state) => state.selections);
  const users = useCollabStore((state) => state.users);

  const byId = useMemo(() => new Map(elements.map((element) => [element.id, element])), [elements]);

  return (
    <g pointerEvents="none" aria-hidden="true">
      {Object.entries(selections).flatMap(([userId, ids]) => {
        const user = users[userId];
        if (!user) return [];
        return ids.flatMap((id) => {
          const element = byId.get(id);
          if (!element) return [];
          return [
            <rect
              key={`${userId}:${id}`}
              data-remote-selection={userId}
              {...padBounds(elementBounds(element), 6 / zoom)}
              rx={4 / zoom}
              vectorEffect="non-scaling-stroke"
              fill="none"
              strokeWidth={2}
              strokeDasharray="6 4"
              className={cn(toneStroke[user.tone])}
            />,
          ];
        });
      })}
    </g>
  );
}
