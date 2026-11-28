import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { boardsQueryKey } from "@/features/boards/hooks/queries/useBoardsQuery";
import { useSaveStatusStore } from "@/features/boards/store/saveStatusStore";
import { useWorkspaceStore } from "@/features/workspace/store/workspaceStore";
import { paths } from "@/lib/paths";
import { setActiveCollabClient } from "../lib/activeClient";
import { createCollabClient } from "../lib/collabClient";
import { createBoardSocket } from "../lib/createBoardSocket";
import { loadViewport, saveViewport } from "../lib/viewportStorage";
import { useCollabStore } from "../store/collabStore";

const VIEWPORT_SAVE_DELAY_MS = 400;

export function useBoardCollaboration() {
  const boardId = useWorkspaceStore((state) => state.boardId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!boardId) return;

    const saved = loadViewport(boardId);
    if (saved) useWorkspaceStore.getState().setViewport(saved);

    const client = createCollabClient({
      boardId,
      socket: createBoardSocket(),
      workspace: useWorkspaceStore,
      collab: useCollabStore,
      onSyncIndicator: (indicator) => useSaveStatusStore.getState().setStatus(indicator),
      onNotice: (message) => toast.info(message, { id: "collaboration-notice" }),
      onAccessLost: () => {
        void queryClient.invalidateQueries({ queryKey: boardsQueryKey });
        navigate(paths.workspace, { replace: true });
      },
    });
    setActiveCollabClient(client);
    client.start();

    let viewportTimer: ReturnType<typeof setTimeout> | undefined;
    const stopWatching = useWorkspaceStore.subscribe((state, previous) => {
      if (state.boardId !== boardId) return;
      if (state.selectedIds !== previous.selectedIds) client.sendSelection(state.selectedIds);
      if (state.viewport !== previous.viewport) {
        clearTimeout(viewportTimer);
        viewportTimer = setTimeout(
          () => saveViewport(boardId, useWorkspaceStore.getState().viewport),
          VIEWPORT_SAVE_DELAY_MS,
        );
      }
    });

    const warnBeforeLeavingWithUnsentChanges = (event: BeforeUnloadEvent) => {
      if (useCollabStore.getState().pending > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", warnBeforeLeavingWithUnsentChanges);

    return () => {
      window.removeEventListener("beforeunload", warnBeforeLeavingWithUnsentChanges);
      stopWatching();
      clearTimeout(viewportTimer);
      if (useWorkspaceStore.getState().boardId === boardId) {
        saveViewport(boardId, useWorkspaceStore.getState().viewport);
      }
      setActiveCollabClient(null);
      client.stop();
    };
  }, [boardId, navigate, queryClient]);
}
