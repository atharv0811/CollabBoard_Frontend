import { useEffect, type RefObject } from "react";
import { canvasToWorld } from "@/features/workspace/canvas/viewport";
import { useWorkspaceStore } from "@/features/workspace/store/workspaceStore";
import { getActiveCollabClient } from "../lib/activeClient";

export function useCursorBroadcast(ref: RefObject<SVGSVGElement | null>) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const handleMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const bounds = element.getBoundingClientRect();
      const world = canvasToWorld(useWorkspaceStore.getState().viewport, {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
      getActiveCollabClient()?.sendCursor(world.x, world.y);
    };

    element.addEventListener("pointermove", handleMove);
    return () => element.removeEventListener("pointermove", handleMove);
  }, [ref]);
}
