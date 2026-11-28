import { create } from "zustand";
import type { BoardRole, ConnectionStatus, PresenceUser } from "../types/collabTypes.ts";

export interface RemoteCursor {
  x: number;
  y: number;
}

export interface CollabState {
  status: ConnectionStatus;
  role: BoardRole | null;
  revision: number | null;
  pending: number;
  selfId: string | null;
  users: Record<string, PresenceUser>;
  cursors: Record<string, RemoteCursor>;
  selections: Record<string, string[]>;
}

export interface CollabActions {
  setStatus: (status: ConnectionStatus) => void;
  setRole: (role: BoardRole | null) => void;
  setRevision: (revision: number | null) => void;
  setPending: (pending: number) => void;
  setPresence: (self: PresenceUser | null, users: readonly PresenceUser[]) => void;
  userJoined: (user: PresenceUser) => void;
  userLeft: (userId: string) => void;
  cursorMoved: (userId: string, cursor: RemoteCursor) => void;
  selectionChanged: (userId: string, elementIds: string[]) => void;
  clearEphemeral: () => void;
  reset: () => void;
}

export type CollabStore = CollabState & CollabActions;

export const initialCollabState: CollabState = {
  status: "idle",
  role: null,
  revision: null,
  pending: 0,
  selfId: null,
  users: {},
  cursors: {},
  selections: {},
};

const without = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
};

export const createCollabStore = () =>
  create<CollabStore>()((set, get) => ({
    ...initialCollabState,

    setStatus: (status) => {
      if (get().status !== status) set({ status });
    },
    setRole: (role) => {
      if (get().role !== role) set({ role });
    },
    setRevision: (revision) => {
      if (get().revision !== revision) set({ revision });
    },
    setPending: (pending) => {
      if (get().pending !== pending) set({ pending });
    },
    setPresence: (self, users) =>
      set({
        selfId: self?.userId ?? null,
        users: Object.fromEntries(users.map((user) => [user.userId, user])),
      }),
    userJoined: (user) => set({ users: { ...get().users, [user.userId]: user } }),
    userLeft: (userId) =>
      set({
        users: without(get().users, userId),
        cursors: without(get().cursors, userId),
        selections: without(get().selections, userId),
      }),
    cursorMoved: (userId, cursor) => {
      if (!(userId in get().users)) return;
      set({ cursors: { ...get().cursors, [userId]: cursor } });
    },
    selectionChanged: (userId, elementIds) => {
      if (!(userId in get().users)) return;
      set({
        selections:
          elementIds.length === 0 ? without(get().selections, userId) : { ...get().selections, [userId]: elementIds },
      });
    },
    clearEphemeral: () => set({ users: {}, cursors: {}, selections: {} }),
    reset: () => set({ ...initialCollabState }),
  }));

export const useCollabStore = createCollabStore();

export type CollabStoreApi = typeof useCollabStore;
