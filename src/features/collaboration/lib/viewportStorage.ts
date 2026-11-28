import type { Viewport } from "../../workspace/canvas/viewport";

const keyFor = (boardId: string) => `collabboard:viewport:${boardId}`;

export function loadViewport(boardId: string): Viewport | null {
  try {
    const raw = localStorage.getItem(keyFor(boardId));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { x, y, zoom } = value as Partial<Viewport>;
    if (![x, y, zoom].every((part) => typeof part === "number" && Number.isFinite(part)) || (zoom as number) <= 0) {
      return null;
    }
    return { x: x as number, y: y as number, zoom: zoom as number };
  } catch {
    return null;
  }
}

export function saveViewport(boardId: string, viewport: Viewport) {
  try {
    localStorage.setItem(keyFor(boardId), JSON.stringify(viewport));
  } catch {
    return;
  }
}
