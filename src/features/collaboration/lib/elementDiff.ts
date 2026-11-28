import type { CanvasElement } from "../../workspace/canvas/elements.ts";
import { withoutUploadingImages } from "../../workspace/canvas/images.ts";
import { deepEqual } from "../../workspace/store/history.ts";

export interface ElementDiff {
  created: CanvasElement[];
  updated: CanvasElement[];
  deletedIds: string[];
}

export function diffElements(previous: readonly CanvasElement[], next: readonly CanvasElement[]): ElementDiff {
  const before = new Map(withoutUploadingImages([...previous]).map((element) => [element.id, element]));
  const after = withoutUploadingImages([...next]);
  const afterIds = new Set<string>();
  const created: CanvasElement[] = [];
  const updated: CanvasElement[] = [];

  for (const element of after) {
    afterIds.add(element.id);
    const existing = before.get(element.id);
    if (!existing) created.push(element);
    else if (existing !== element && !deepEqual(existing, element)) updated.push(element);
  }

  const deletedIds = [...before.keys()].filter((id) => !afterIds.has(id));
  return { created, updated, deletedIds };
}

export const isEmptyDiff = (diff: ElementDiff) =>
  diff.created.length === 0 && diff.updated.length === 0 && diff.deletedIds.length === 0;
