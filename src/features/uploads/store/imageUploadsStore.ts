import { create } from "zustand";

interface ImageUploadsState {
  previewUrlByElementId: Record<string, string>;
  previewUrlByObjectKey: Record<string, string>;
}

interface ImageUploadsActions {
  startUpload: (elementId: string, previewUrl: string) => void;
  finishUpload: (elementId: string, objectKey: string) => void;
  cancelUpload: (elementId: string) => void;
  forgetObject: (objectKey: string) => void;
}

const without = (record: Record<string, string>, key: string) => {
  const next = { ...record };
  delete next[key];
  return next;
};

export const useImageUploadsStore = create<ImageUploadsState & ImageUploadsActions>()((set, get) => ({
  previewUrlByElementId: {},
  previewUrlByObjectKey: {},

  startUpload: (elementId, previewUrl) =>
    set({ previewUrlByElementId: { ...get().previewUrlByElementId, [elementId]: previewUrl } }),

  finishUpload: (elementId, objectKey) => {
    const previewUrl = get().previewUrlByElementId[elementId];
    if (!previewUrl) return;
    set({
      previewUrlByElementId: without(get().previewUrlByElementId, elementId),
      previewUrlByObjectKey: { ...get().previewUrlByObjectKey, [objectKey]: previewUrl },
    });
  },

  cancelUpload: (elementId) => {
    const previewUrl = get().previewUrlByElementId[elementId];
    if (!previewUrl) return;
    URL.revokeObjectURL(previewUrl);
    set({ previewUrlByElementId: without(get().previewUrlByElementId, elementId) });
  },

  forgetObject: (objectKey) => {
    const previewUrl = get().previewUrlByObjectKey[objectKey];
    if (!previewUrl) return;
    URL.revokeObjectURL(previewUrl);
    set({ previewUrlByObjectKey: without(get().previewUrlByObjectKey, objectKey) });
  },
}));
