import type { StoreApi } from "zustand";
import { createId } from "../../../lib/createId.ts";
import type { CanvasElement } from "../../workspace/canvas/elements.ts";
import type { RemoteChanges, WorkspaceStore } from "../../workspace/store/workspaceStore.ts";
import type { CollabStore } from "../store/collabStore.ts";
import type {
  AckFailure,
  BoardRole,
  BoardSync,
  CollabSocket,
  ElementEventName,
  JoinSuccess,
  PendingOperation,
  PendingPayload,
  PresenceUser,
  SyncIndicator,
  SyncSuccess,
  WireOperation,
} from "../types/collabTypes.ts";
import { diffElements } from "./elementDiff.ts";

export const MAX_ELEMENTS_PER_OPERATION = 500;
const CURSOR_MIN_INTERVAL_MS = 40;
const MAX_SELECTION_BROADCAST = 200;
const RETRY_BASE_DELAY_MS = 500;
const MAX_TRANSIENT_RETRIES = 5;
const MAX_REMEMBERED_OWN_EVENTS = 500;

export interface CollabClientOptions {
  boardId: string;
  socket: CollabSocket;
  workspace: Pick<StoreApi<WorkspaceStore>, "getState" | "subscribe">;
  collab: Pick<StoreApi<CollabStore>, "getState">;
  createId?: () => string;
  now?: () => number;
  onSyncIndicator?: (indicator: SyncIndicator) => void;
  onNotice?: (message: string) => void;
  onAccessLost?: () => void;
}

export interface CollabClient {
  start: () => void;
  stop: () => void;
  sendCursor: (x: number, y: number) => void;
  sendSelection: (elementIds: readonly string[]) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSuccess = <T extends { ok: true }>(response: unknown): response is T =>
  isRecord(response) && response.ok === true;

const asFailure = (response: unknown): AckFailure =>
  isRecord(response) && response.ok === false && typeof response.code === "string"
    ? {
        ok: false,
        code: response.code,
        message: typeof response.message === "string" ? response.message : "Request failed",
      }
    : { ok: false, code: "INTERNAL", message: "Request failed" };

const isWireOperation = (value: unknown): value is WireOperation =>
  isRecord(value) &&
  typeof value.type === "string" &&
  typeof value.boardId === "string" &&
  typeof value.eventId === "string" &&
  typeof value.revision === "number" &&
  Number.isInteger(value.revision);

const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
};

export function createCollabClient(options: CollabClientOptions): CollabClient {
  const { boardId, socket, workspace, collab } = options;
  const newId = options.createId ?? createId;
  const now = options.now ?? Date.now;

  let started = false;
  let joined = false;
  let revision: number | null = null;
  let outbox: PendingOperation[] = [];
  let inFlight: PendingOperation | null = null;
  let applyingRemote = false;
  let resyncing = false;
  let showError = false;
  let failed = false;
  let transientRetries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let lastCursorAt = 0;
  let lastSelectionKey = "";
  let unsubscribeWorkspace: (() => void) | null = null;
  const confirmed = new Set<string>();
  const ownEvents = new Set<string>();
  const buffered = new Map<number, WireOperation>();
  const listeners: Array<[string, (payload: unknown) => void]> = [];

  const setRevision = (next: number | null) => {
    revision = next;
    collab.getState().setRevision(next);
  };

  const updateIndicator = () => {
    collab.getState().setPending(outbox.length);
    let indicator: SyncIndicator;
    if (showError) indicator = "error";
    else if (outbox.length === 0) indicator = "saved";
    else if (!joined) indicator = "temporary";
    else indicator = inFlight ? "saving" : "pending";
    options.onSyncIndicator?.(indicator);
  };

  const notice = (message: string) => options.onNotice?.(message);

  const applyRole = (role: BoardRole) => {
    collab.getState().setRole(role);
    workspace.getState().setReadOnly(role === "VIEWER");
  };

  const withRemoteApplication = (work: () => void) => {
    applyingRemote = true;
    try {
      work();
    } finally {
      applyingRemote = false;
    }
  };

  const pendingElementIds = () => {
    const ids = new Set<string>();
    for (const operation of outbox) {
      if (confirmed.has(operation.eventId)) continue;
      for (const id of operation.touched) ids.add(id);
    }
    return ids;
  };

  const emitEvent = (operation: PendingOperation) => {
    socket.emit(operation.event, { boardId, eventId: operation.eventId, ...operation.payload }, (response) =>
      handleAck(operation, response),
    );
  };

  const flush = () => {
    if (!joined || inFlight || outbox.length === 0) return;
    const operation = outbox[0]!;
    inFlight = operation;
    emitEvent(operation);
    updateIndicator();
  };

  const enqueue = (event: ElementEventName, payload: PendingPayload, touched: readonly string[]) => {
    const eventId = newId();
    outbox.push({ eventId, event, payload, touched: new Set(touched) });
    ownEvents.add(eventId);
    if (ownEvents.size > MAX_REMEMBERED_OWN_EVENTS) ownEvents.delete(ownEvents.values().next().value as string);
    showError = false;
    transientRetries = 0;
  };

  const handleLocalChange = (state: { boardId: string | null; elements: CanvasElement[] }, previous: typeof state) => {
    if (applyingRemote || state.boardId !== boardId || previous.boardId !== boardId) return;
    if (state.elements === previous.elements) return;

    const diff = diffElements(previous.elements, state.elements);
    for (const elements of chunk(diff.created, MAX_ELEMENTS_PER_OPERATION)) {
      enqueue(
        "element.created",
        { elements },
        elements.map((element) => element.id),
      );
    }
    for (const elements of chunk(diff.updated, MAX_ELEMENTS_PER_OPERATION)) {
      enqueue(
        "element.updated",
        { elements },
        elements.map((element) => element.id),
      );
    }
    for (const elementIds of chunk(diff.deletedIds, MAX_ELEMENTS_PER_OPERATION)) {
      enqueue("element.deleted", { elementIds }, elementIds);
    }
    updateIndicator();
    flush();
  };

  const scheduleRetry = (work: () => void) => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(work, RETRY_BASE_DELAY_MS * 2 ** Math.min(Math.max(transientRetries - 1, 0), 4));
  };

  const accessLost = () => {
    failed = true;
    collab.getState().setStatus("error");
    workspace.getState().setReadOnly(true);
    outbox = [];
    inFlight = null;
    joined = false;
    updateIndicator();
    notice("You no longer have access to this board.");
    socket.disconnect();
    options.onAccessLost?.();
  };

  const rejectPending = (failure: AckFailure) => {
    outbox = [];
    inFlight = null;
    confirmed.clear();
    showError = true;
    updateIndicator();
    notice(
      failure.code === "FORBIDDEN"
        ? "You have view-only access, so your changes were not saved."
        : "A change couldn't be applied because the board changed. Your view was refreshed.",
    );
    requestResync(true);
  };

  function handleAck(operation: PendingOperation, response: unknown) {
    if (inFlight !== operation) return;
    inFlight = null;

    if (isSuccess(response)) {
      outbox = outbox.filter((candidate) => candidate !== operation);
      confirmed.delete(operation.eventId);
      transientRetries = 0;
      updateIndicator();
      flush();
      return;
    }

    const failure = asFailure(response);
    if (failure.code === "INTERNAL" && transientRetries < MAX_TRANSIENT_RETRIES) {
      transientRetries += 1;
      updateIndicator();
      scheduleRetry(flush);
      return;
    }
    if (failure.code === "NOT_JOINED") {
      joined = false;
      join();
      return;
    }
    if (failure.code === "BOARD_NOT_FOUND") {
      accessLost();
      return;
    }
    rejectPending(failure);
  }

  const applyOperation = (operation: WireOperation) => {
    if (operation.type === "document.replaced") {
      requestResync(true);
      return;
    }

    if (ownEvents.has(operation.eventId)) {
      confirmed.add(operation.eventId);
      setRevision(operation.revision);
      return;
    }

    const blocked = pendingElementIds();
    const allowed = (element: CanvasElement) => !blocked.has(element.id);
    let changes: RemoteChanges;
    if (operation.type === "element.deleted") {
      changes = { created: [], updated: [], deletedIds: operation.elementIds.filter((id) => !blocked.has(id)) };
    } else if (operation.type === "element.created") {
      changes = { created: operation.elements.filter(allowed), updated: [], deletedIds: [] };
    } else {
      changes = { created: [], updated: operation.elements.filter(allowed), deletedIds: [] };
    }

    withRemoteApplication(() => workspace.getState().applyRemoteChanges(changes));
    setRevision(operation.revision);
  };

  const drainBuffer = () => {
    for (const key of [...buffered.keys()]) {
      if (revision !== null && key <= revision) buffered.delete(key);
    }
    while (revision !== null) {
      const next = buffered.get(revision + 1);
      if (!next) break;
      buffered.delete(revision + 1);
      applyOperation(next);
    }
  };

  const handleOperation = (operation: WireOperation) => {
    if (operation.boardId !== boardId) return;
    if (revision === null) {
      buffered.set(operation.revision, operation);
      return;
    }
    if (operation.revision <= revision) return;
    if (operation.revision > revision + 1) {
      buffered.set(operation.revision, operation);
      requestResync();
      return;
    }
    applyOperation(operation);
    drainBuffer();
  };

  const applySync = (sync: BoardSync) => {
    if (sync.type === "snapshot") {
      if (outbox.length > 0) {
        outbox = [];
        inFlight = null;
        confirmed.clear();
        notice("Some changes made while offline couldn't be merged and were discarded.");
      }
      withRemoteApplication(() => workspace.getState().replaceElements(sync.document.elements));
      setRevision(sync.revision);
    } else {
      for (const event of sync.events) handleOperation(event);
    }
    drainBuffer();
    updateIndicator();
  };

  function requestResync(forceSnapshot = false) {
    if (resyncing || !joined) return;
    resyncing = true;
    const payload = forceSnapshot || revision === null ? { boardId } : { boardId, afterRevision: revision };
    socket.emit("board.sync", payload, (response) => {
      resyncing = false;
      if (!started) return;
      if (!isSuccess<SyncSuccess>(response)) {
        if (asFailure(response).code === "BOARD_NOT_FOUND") {
          accessLost();
          return;
        }
        transientRetries += 1;
        scheduleRetry(() => requestResync(forceSnapshot));
        return;
      }
      applyRole(response.role);
      applySync(response.sync);
      flush();
    });
  }

  function join() {
    const payload = revision === null ? { boardId } : { boardId, lastRevision: revision };
    socket.emit("board.join", payload, (response) => {
      if (!started) return;
      if (!isSuccess<JoinSuccess>(response)) {
        const failure = asFailure(response);
        if (failure.code === "BOARD_NOT_FOUND") {
          accessLost();
          return;
        }
        collab.getState().setStatus("error");
        notice("Couldn't join the board for live collaboration.");
        return;
      }
      joined = true;
      applyRole(response.role);
      collab.getState().setPresence(response.self, response.presence);
      collab.getState().setStatus("connected");
      applySync(response.sync);
      flush();
    });
  }

  const listen = (event: string, handler: (payload: unknown) => void) => {
    listeners.push([event, handler]);
    socket.on(event, handler);
  };

  const handleDisconnect = (reason: unknown) => {
    joined = false;
    resyncing = false;
    inFlight = null;
    clearTimeout(retryTimer);
    collab.getState().clearEphemeral();
    if (!failed) collab.getState().setStatus(reason === "io client disconnect" ? "idle" : "reconnecting");
    updateIndicator();
  };

  const handleConnectError = (reason: unknown) => {
    const message = typeof reason === "string" ? reason : "";
    if (message === "UNAUTHORIZED") {
      failed = true;
      collab.getState().setStatus("error");
      notice("Your session has expired. Sign in again to keep collaborating.");
      socket.disconnect();
      return;
    }
    collab.getState().setStatus(revision === null ? "connecting" : "reconnecting");
  };

  const toPresence = (payload: unknown): PresenceUser | null =>
    isRecord(payload) && typeof payload.userId === "string" && typeof payload.name === "string"
      ? (payload as unknown as PresenceUser)
      : null;

  return {
    start() {
      if (started) return;
      started = true;
      failed = false;
      collab.getState().setStatus("connecting");

      listen("connect", () => join());
      listen("disconnect", handleDisconnect);
      listen("connect_error", handleConnectError);
      for (const event of ["element.created", "element.updated", "element.deleted", "document.replaced"]) {
        listen(event, (payload) => {
          if (isWireOperation(payload)) handleOperation(payload);
        });
      }
      listen("user.joined", (payload) => {
        const user = toPresence(payload);
        if (user && user.userId !== collab.getState().selfId) collab.getState().userJoined(user);
      });
      listen("user.left", (payload) => {
        if (isRecord(payload) && typeof payload.userId === "string") collab.getState().userLeft(payload.userId);
      });
      listen("cursor.moved", (payload) => {
        if (
          isRecord(payload) &&
          typeof payload.userId === "string" &&
          typeof payload.x === "number" &&
          typeof payload.y === "number"
        ) {
          collab.getState().cursorMoved(payload.userId, { x: payload.x, y: payload.y });
        }
      });
      listen("selection.changed", (payload) => {
        if (isRecord(payload) && typeof payload.userId === "string" && Array.isArray(payload.elementIds)) {
          collab.getState().selectionChanged(
            payload.userId,
            payload.elementIds.filter((id): id is string => typeof id === "string"),
          );
        }
      });
      listen("member.role.changed", (payload) => {
        if (
          isRecord(payload) &&
          payload.boardId === boardId &&
          (payload.role === "EDITOR" || payload.role === "VIEWER")
        ) {
          applyRole(payload.role);
        }
      });
      listen("board.access.revoked", (payload) => {
        if (isRecord(payload) && payload.boardId === boardId) accessLost();
      });

      unsubscribeWorkspace = workspace.subscribe(handleLocalChange);

      if (socket.connected) join();
      else socket.connect();
    },

    stop() {
      if (!started) return;
      if (joined) {
        for (const operation of outbox) if (operation !== inFlight) emitEvent(operation);
      }
      started = false;
      joined = false;
      clearTimeout(retryTimer);
      unsubscribeWorkspace?.();
      unsubscribeWorkspace = null;
      for (const [event, handler] of listeners) socket.off(event, handler);
      listeners.length = 0;
      socket.disconnect();
      outbox = [];
      inFlight = null;
      buffered.clear();
      confirmed.clear();
      ownEvents.clear();
      workspace.getState().setReadOnly(false);
      collab.getState().reset();
      options.onSyncIndicator?.("saved");
    },

    sendCursor(x, y) {
      if (!joined) return;
      const time = now();
      if (time - lastCursorAt < CURSOR_MIN_INTERVAL_MS) return;
      lastCursorAt = time;
      socket.emit("cursor.moved", { boardId, x, y });
    },

    sendSelection(elementIds) {
      if (!joined) return;
      const ids = elementIds.slice(0, MAX_SELECTION_BROADCAST);
      const key = ids.join(",");
      if (key === lastSelectionKey) return;
      lastSelectionKey = key;
      socket.emit("selection.changed", { boardId, elementIds: ids });
    },
  };
}
