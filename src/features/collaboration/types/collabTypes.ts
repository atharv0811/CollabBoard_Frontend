import type { CanvasElement } from "../../workspace/canvas/elements.ts";
import type { Viewport } from "../../workspace/canvas/viewport.ts";

export type BoardRole = "OWNER" | "EDITOR" | "VIEWER";

export type PresenceTone = "amber" | "rose" | "sky" | "lime" | "teal";

export interface PresenceUser {
  userId: string;
  name: string;
  avatarUrl: string | null;
  tone: PresenceTone;
}

export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "error";

export type ElementEventName = "element.created" | "element.updated" | "element.deleted";

interface WireBase {
  boardId: string;
  eventId: string;
  revision: number;
  userId: string;
  createdAt: number;
}

export type WireOperation =
  | (WireBase & { type: "element.created"; elements: CanvasElement[] })
  | (WireBase & { type: "element.updated"; elements: CanvasElement[] })
  | (WireBase & { type: "element.deleted"; elementIds: string[] })
  | (WireBase & { type: "document.replaced" });

export interface SnapshotSync {
  type: "snapshot";
  revision: number;
  document: { elements: CanvasElement[]; viewport: Viewport };
}

export interface EventsSync {
  type: "events";
  revision: number;
  events: WireOperation[];
}

export type BoardSync = SnapshotSync | EventsSync;

export interface AckFailure {
  ok: false;
  code: string;
  message: string;
}

export interface JoinSuccess {
  ok: true;
  role: BoardRole;
  self: PresenceUser;
  sync: BoardSync;
  presence: PresenceUser[];
}

export interface SyncSuccess {
  ok: true;
  role: BoardRole;
  sync: BoardSync;
}

export interface SubmitSuccess {
  ok: true;
  revision: number;
  eventId: string;
  duplicate: boolean;
}

export type Ack<T> = T | AckFailure;

export type PendingPayload = { elements: CanvasElement[] } | { elementIds: string[] };

export interface PendingOperation {
  eventId: string;
  event: ElementEventName;
  payload: PendingPayload;
  touched: ReadonlySet<string>;
}

export interface CollabSocket {
  readonly connected: boolean;
  connect: () => void;
  disconnect: () => void;
  emit: (event: string, payload: unknown, ack?: (response: unknown) => void) => void;
  on: (event: string, handler: (payload: unknown) => void) => void;
  off: (event: string, handler: (payload: unknown) => void) => void;
}

export type SyncIndicator = "saved" | "pending" | "saving" | "error" | "temporary";
