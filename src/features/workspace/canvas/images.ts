import type { CanvasElement, ImageElement } from "./elements.ts";

export const isUploadingImage = (element: CanvasElement): element is ImageElement =>
  element.type === "image" && element.objectKey === "";

export const withoutUploadingImages = (elements: CanvasElement[]): CanvasElement[] =>
  elements.some(isUploadingImage) ? elements.filter((element) => !isUploadingImage(element)) : elements;

export function keepUploadedObjectKey(replacement: CanvasElement, current: CanvasElement): CanvasElement {
  if (replacement.type !== "image" || current.type !== "image") return replacement;
  if (replacement.objectKey || !current.objectKey) return replacement;
  return { ...replacement, objectKey: current.objectKey };
}

export function collectImageObjectKeys(elementLists: readonly (readonly CanvasElement[])[]): Set<string> {
  const objectKeys = new Set<string>();
  for (const elements of elementLists) {
    for (const element of elements) {
      if (element.type === "image" && element.objectKey) objectKeys.add(element.objectKey);
    }
  }
  return objectKeys;
}
