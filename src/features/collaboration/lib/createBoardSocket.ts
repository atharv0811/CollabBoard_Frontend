import { io } from "socket.io-client";
import { getToken } from "@/features/auth/lib/authStorage";
import type { CollabSocket } from "../types/collabTypes";

const socketOrigin = () => new URL(import.meta.env.VITE_API_BASE_URL, window.location.origin).origin;

export function createBoardSocket(): CollabSocket {
  const socket = io(socketOrigin(), {
    autoConnect: false,
    transports: ["websocket"],
    auth: (callback) => callback({ token: getToken() }),
  });
  const wrapped = new Map<(payload: unknown) => void, (...args: unknown[]) => void>();

  return {
    get connected() {
      return socket.connected;
    },
    connect: () => {
      socket.connect();
    },
    disconnect: () => {
      socket.disconnect();
    },
    emit: (event, payload, ack) => {
      if (ack) socket.emit(event, payload, ack);
      else socket.emit(event, payload);
    },
    on: (event, handler) => {
      const target =
        event === "connect_error"
          ? (error: unknown) => handler(error instanceof Error ? error.message : "connect_error")
          : (payload: unknown) => handler(payload);
      wrapped.set(handler, target);
      socket.on(event, target);
    },
    off: (event, handler) => {
      const target = wrapped.get(handler);
      if (!target) return;
      socket.off(event, target);
      wrapped.delete(handler);
    },
  };
}
