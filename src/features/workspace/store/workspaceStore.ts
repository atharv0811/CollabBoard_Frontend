import { create } from "zustand";
import { resolveBindings } from "../canvas/bindings.ts";
import type { CanvasElement, Point } from "../canvas/elements.ts";
import { elementBounds, unionBounds } from "../canvas/hitTest.ts";
import { isUploadingImage, keepUploadedObjectKey, withoutUploadingImages } from "../canvas/images.ts";
import {
  canvasCenter,
  DEFAULT_VIEWPORT,
  fitBounds,
  panBy,
  ZOOM_STEP,
  zoomAt,
  type Size,
  type Viewport,
} from "../canvas/viewport.ts";
import type { ToolId } from "../data/tools.ts";
import { deepEqual, emptyHistory, recordEdit, redoStep, undoStep, type History } from "./history.ts";

export interface LoadedDocument {
  elements: CanvasElement[];
  viewport: Viewport;
}

export interface RemoteChanges {
  created: readonly CanvasElement[];
  updated: readonly CanvasElement[];
  deletedIds: readonly string[];
}

export interface WorkspaceState {
  boardId: string | null;
  readOnly: boolean;
  elements: CanvasElement[];
  history: History<CanvasElement[]>;
  selectedIds: string[];
  activeTool: ToolId;
  viewport: Viewport;
  canvasSize: Size;
}

export interface WorkspaceActions {
  loadDocument: (boardId: string, document: LoadedDocument) => void;
  setReadOnly: (readOnly: boolean) => void;
  applyRemoteChanges: (changes: RemoteChanges) => void;
  replaceElements: (elements: readonly CanvasElement[]) => void;
  addElement: (element: CanvasElement) => void;
  finishDrawing: (element: CanvasElement) => void;
  updateElements: (updated: readonly CanvasElement[]) => void;
  deleteElements: (ids: readonly string[]) => void;
  deleteSelected: () => number;
  completeImageUpload: (elementId: string, objectKey: string) => boolean;
  discardElement: (elementId: string) => void;
  undo: () => boolean;
  redo: () => boolean;
  setSelection: (ids: readonly string[]) => void;
  clearSelection: () => void;
  setActiveTool: (tool: ToolId) => void;

  setCanvasSize: (size: Size) => void;
  setViewport: (viewport: Viewport) => void;
  panViewport: (dx: number, dy: number) => void;
  zoomTo: (zoom: number, anchor?: Point) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  fitContent: () => void;
}

export type WorkspaceStore = WorkspaceState & WorkspaceActions;

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

const sameViewport = (a: Viewport, b: Viewport) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

const KEEPS_SELECTION: ReadonlySet<ToolId> = new Set<ToolId>(["selection", "hand"]);

const pruneSelection = (selectedIds: string[], elements: readonly CanvasElement[]) => {
  const existing = new Set(elements.map((element) => element.id));
  const kept = selectedIds.filter((id) => existing.has(id));
  return kept.length === selectedIds.length ? selectedIds : kept;
};

const rebaseList = (list: CanvasElement[], changes: RemoteChanges, addUpdatedWhenMissing: boolean) => {
  const deleted = new Set(changes.deletedIds);
  const incoming = new Map<string, CanvasElement>();
  for (const element of changes.updated) incoming.set(element.id, element);
  for (const element of changes.created) incoming.set(element.id, element);
  const placed = new Set<string>();
  let touched = false;

  const next = list.flatMap((element) => {
    if (deleted.has(element.id)) {
      touched = true;
      return [];
    }
    const replacement = incoming.get(element.id);
    if (!replacement) return [element];
    placed.add(element.id);
    if (deepEqual(replacement, element)) return [element];
    touched = true;
    return [replacement];
  });

  const additions = [...changes.created, ...(addUpdatedWhenMissing ? changes.updated : [])].filter(
    (element) => !placed.has(element.id) && !deleted.has(element.id),
  );
  const unique = [...new Map(additions.map((element) => [element.id, element])).values()];
  if (unique.length > 0) {
    touched = true;
    next.push(...unique);
  }

  return touched ? next : list;
};

export const initialWorkspaceState: WorkspaceState = {
  boardId: null,
  readOnly: false,
  elements: [],
  history: emptyHistory(),
  selectedIds: [],
  activeTool: "selection",
  viewport: DEFAULT_VIEWPORT,
  canvasSize: { width: 0, height: 0 },
};

export const createWorkspaceStore = () =>
  create<WorkspaceStore>()((set, get) => {
    const commit = (edited: CanvasElement[]) => {
      if (get().readOnly) return;
      // Connectors attached to shapes that moved, resized or were deleted follow along in the same step.
      const next = resolveBindings(edited);
      const { elements, history, selectedIds } = get();
      if (next === elements) return;
      set({
        elements: next,
        history: recordEdit(history, elements),
        selectedIds: pruneSelection(selectedIds, next),
      });
    };

    const travel = (step: { history: History<CanvasElement[]>; value: CanvasElement[] } | null) => {
      if (!step || get().readOnly) return false;
      set((state) => ({
        elements: step.value,
        history: step.history,
        selectedIds: pruneSelection(state.selectedIds, step.value),
      }));
      return true;
    };

    const rewriteElementEverywhere = (
      elementId: string,
      rewrite: (element: CanvasElement) => CanvasElement | null,
    ): boolean => {
      const rewriteList = (list: CanvasElement[]) => {
        if (!list.some((element) => element.id === elementId)) return list;
        return list.flatMap((element) => {
          if (element.id !== elementId) return [element];
          const rewritten = rewrite(element);
          return rewritten ? [rewritten] : [];
        });
      };

      const { elements, history, selectedIds } = get();
      const nextElements = rewriteList(elements);
      const past = history.past.map(rewriteList);
      const future = history.future.map(rewriteList);
      const found =
        nextElements !== elements ||
        past.some((list, index) => list !== history.past[index]) ||
        future.some((list, index) => list !== history.future[index]);
      if (!found) return false;

      const resolved = nextElements === elements ? elements : resolveBindings(nextElements);
      set({ elements: resolved, history: { past, future }, selectedIds: pruneSelection(selectedIds, resolved) });
      return true;
    };

    return {
      ...initialWorkspaceState,

      loadDocument: (boardId, document) =>
        set({
          boardId,
          elements: withoutUploadingImages(document.elements),
          viewport: document.viewport,
          history: emptyHistory(),
          selectedIds: [],
          readOnly: false,
        }),

      setReadOnly: (readOnly) => {
        if (get().readOnly !== readOnly) set({ readOnly });
      },

      applyRemoteChanges: (changes) => {
        const { elements, history, selectedIds } = get();
        const nextElements = rebaseList(elements, changes, true);
        const past = history.past.map((list) => rebaseList(list, changes, false));
        const future = history.future.map((list) => rebaseList(list, changes, false));
        const historyChanged =
          past.some((list, index) => list !== history.past[index]) ||
          future.some((list, index) => list !== history.future[index]);
        if (nextElements === elements && !historyChanged) return;
        set({
          elements: nextElements,
          history: historyChanged ? { past, future } : history,
          selectedIds: pruneSelection(selectedIds, nextElements),
        });
      },

      replaceElements: (snapshot) => {
        const { elements, selectedIds } = get();
        const uploading = elements.filter(isUploadingImage);
        const next = [...snapshot, ...uploading];
        set({ elements: next, history: emptyHistory(), selectedIds: pruneSelection(selectedIds, next) });
      },

      addElement: (element) => commit([...get().elements, element]),

      // After a shape is drawn, go back to the Select tool.
      finishDrawing: (element) => {
        get().addElement(element);
        set({ activeTool: "selection" });
      },

      updateElements: (updated) => {
        const byId = new Map(updated.map((element) => [element.id, element]));
        let changed = false;
        const next = get().elements.map((element) => {
          const updated = byId.get(element.id);
          if (!updated) return element;
          const replacement = keepUploadedObjectKey(updated, element);
          if (deepEqual(replacement, element)) return element;
          changed = true;
          return replacement;
        });
        if (changed) commit(next);
      },

      deleteElements: (ids) => {
        const doomed = new Set(ids);
        const next = get().elements.filter((element) => !doomed.has(element.id));
        if (next.length !== get().elements.length) commit(next);
      },

      undo: () => travel(undoStep(get().history, get().elements)),
      redo: () => travel(redoStep(get().history, get().elements)),

      deleteSelected: () => {
        const { selectedIds, deleteElements } = get();
        const count = selectedIds.length;
        deleteElements(selectedIds);
        set({ selectedIds: [] });
        return count;
      },

      completeImageUpload: (elementId, objectKey) =>
        rewriteElementEverywhere(elementId, (element) =>
          element.type === "image" ? { ...element, objectKey } : element,
        ),

      discardElement: (elementId) => {
        rewriteElementEverywhere(elementId, () => null);
      },

      setSelection: (ids) => {
        const existing = new Set(get().elements.map((element) => element.id));
        const next = ids.filter((id, index) => existing.has(id) && ids.indexOf(id) === index);
        if (!sameIds(next, get().selectedIds)) set({ selectedIds: next });
      },

      clearSelection: () => {
        if (get().selectedIds.length > 0) set({ selectedIds: [] });
      },

      setActiveTool: (tool) =>
        set((state) => ({
          activeTool: tool,
          selectedIds: KEEPS_SELECTION.has(tool) ? state.selectedIds : [],
        })),

      setCanvasSize: (size) => {
        const current = get().canvasSize;
        if (current.width !== size.width || current.height !== size.height) set({ canvasSize: size });
      },

      setViewport: (viewport) => {
        if (!sameViewport(viewport, get().viewport)) set({ viewport });
      },

      panViewport: (dx, dy) => get().setViewport(panBy(get().viewport, dx, dy)),

      zoomTo: (zoom, anchor) => {
        const { viewport, canvasSize, setViewport } = get();
        setViewport(zoomAt(viewport, zoom, anchor ?? canvasCenter(canvasSize)));
      },

      zoomIn: () => get().zoomTo(get().viewport.zoom * ZOOM_STEP),
      zoomOut: () => get().zoomTo(get().viewport.zoom / ZOOM_STEP),
      resetZoom: () => get().zoomTo(1),

      fitContent: () => {
        const { elements, canvasSize, setViewport } = get();
        setViewport(fitBounds(unionBounds(elements.map(elementBounds)), canvasSize));
      },
    };
  });

export const useWorkspaceStore = createWorkspaceStore();
