import type { CanvasElement } from "../../workspace/canvas/elements.ts";
import { collectImageObjectKeys } from "../../workspace/canvas/images.ts";

interface BoardImageKeys {
  usedThisSession: Set<string>;
  inLastSavedDocument: Set<string>;
  restorableByUndoOrRedo: Set<string>;
}

export interface DeleteImageRequestOptions {
  keepalive?: boolean;
}

export interface ImageCleanupOptions {
  deleteImage: (objectKey: string, options: DeleteImageRequestOptions) => Promise<unknown>;
  onImageDeleted?: (objectKey: string) => void;
  onImageDeleteFailed?: (objectKey: string, error: unknown) => void;
}

export function createImageCleanup({ deleteImage, onImageDeleted, onImageDeleteFailed }: ImageCleanupOptions) {
  const imageKeysByBoard = new Map<string, BoardImageKeys>();
  const deletionsInProgress = new Set<string>();

  const rememberUsedKeys = (board: BoardImageKeys, objectKeys: ReadonlySet<string>) => {
    for (const objectKey of objectKeys) board.usedThisSession.add(objectKey);
  };

  const boardImageKeys = (boardId: string) => {
    let board = imageKeysByBoard.get(boardId);
    if (!board) {
      board = { usedThisSession: new Set(), inLastSavedDocument: new Set(), restorableByUndoOrRedo: new Set() };
      imageKeysByBoard.set(boardId, board);
    }
    return board;
  };

  const permanentlyDeletedImageKeys = () => {
    const stillNeeded = new Set<string>();
    const used = new Set<string>();
    for (const board of imageKeysByBoard.values()) {
      board.inLastSavedDocument.forEach((objectKey) => stillNeeded.add(objectKey));
      board.restorableByUndoOrRedo.forEach((objectKey) => stillNeeded.add(objectKey));
      board.usedThisSession.forEach((objectKey) => used.add(objectKey));
    }
    return [...used].filter((objectKey) => !stillNeeded.has(objectKey) && !deletionsInProgress.has(objectKey));
  };

  const forgetDeletedImage = (objectKey: string) => {
    for (const board of imageKeysByBoard.values()) board.usedThisSession.delete(objectKey);
  };

  return {
    boardOpened(boardId: string, elements: readonly CanvasElement[]) {
      const objectKeys = collectImageObjectKeys([elements]);
      const isFirstOpenThisSession = !imageKeysByBoard.has(boardId);
      const board = boardImageKeys(boardId);
      if (isFirstOpenThisSession) board.inLastSavedDocument = new Set(objectKeys);
      board.restorableByUndoOrRedo = objectKeys;
      rememberUsedKeys(board, objectKeys);
    },

    restorableImagesChanged(boardId: string, elementLists: readonly (readonly CanvasElement[])[]) {
      const board = boardImageKeys(boardId);
      board.restorableByUndoOrRedo = collectImageObjectKeys(elementLists);
      rememberUsedKeys(board, board.restorableByUndoOrRedo);
    },

    documentSaved(boardId: string, elements: readonly CanvasElement[]) {
      const board = boardImageKeys(boardId);
      board.inLastSavedDocument = collectImageObjectKeys([elements]);
      rememberUsedKeys(board, board.inLastSavedDocument);
    },

    permanentlyDeletedImageKeys,

    async deletePermanentlyDeletedImages(options: DeleteImageRequestOptions = {}) {
      const objectKeys = permanentlyDeletedImageKeys();
      await Promise.all(
        objectKeys.map(async (objectKey) => {
          deletionsInProgress.add(objectKey);
          try {
            await deleteImage(objectKey, options);
            forgetDeletedImage(objectKey);
            onImageDeleted?.(objectKey);
          } catch (error) {
            onImageDeleteFailed?.(objectKey, error);
          } finally {
            deletionsInProgress.delete(objectKey);
          }
        }),
      );
    },
  };
}

export type ImageCleanup = ReturnType<typeof createImageCleanup>;
