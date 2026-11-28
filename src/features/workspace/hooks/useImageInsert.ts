import { useCallback, useEffect, useRef, type ChangeEvent } from "react";
import { toast } from "sonner";
import { createId } from "@/lib/createId";
import { deleteImage } from "@/features/uploads/api/uploadsApis";
import { useUploadImageMutation } from "@/features/uploads/hooks/mutations/useUploadImageMutation";
import { checkImageFile, IMAGE_FILE_ACCEPT, readImageSize } from "@/features/uploads/lib/imageFile";
import { ImageUploadError } from "@/features/uploads/lib/uploadImageFile";
import { useImageUploadsStore } from "@/features/uploads/store/imageUploadsStore";
import { DEFAULT_STYLE, type ImageElement, type Point } from "../canvas/elements";
import { canvasCenter, canvasToWorld } from "../canvas/viewport";
import { useWorkspaceStore } from "../store/workspaceStore";

/** Largest side of a newly placed image, in screen pixels. */
const MAX_PLACED_SIZE = 480;
const FALLBACK_SIZE = 300;

/**
 * Drives the "Insert image" tool: opens the file picker when the tool is chosen (or the canvas is
 * clicked with it), places the chosen image on the board and uploads it to storage.
 */
export function useImageInsert() {
  const inputRef = useRef<HTMLInputElement>(null);
  const placeAtRef = useRef<Point | null>(null);
  const { mutateAsync: uploadImage } = useUploadImageMutation();

  const open = useCallback((point?: Point) => {
    placeAtRef.current = point ?? null;
    inputRef.current?.click();
  }, []);

  useEffect(
    () =>
      useWorkspaceStore.subscribe((state, previous) => {
        if (state.activeTool === "image" && previous.activeTool !== "image") open();
      }),
    [open],
  );

  // React has no onCancel for file inputs, so listen for the native event.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onCancel = () => {
      const store = useWorkspaceStore.getState();
      if (store.activeTool === "image") store.setActiveTool("selection");
    };
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, []);

  const onChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    const leaveImageTool = () => {
      const store = useWorkspaceStore.getState();
      if (store.activeTool === "image") store.setActiveTool("selection");
    };

    if (useWorkspaceStore.getState().readOnly) {
      toast.error("You have view-only access to this board.");
      leaveImageTool();
      return;
    }

    const fileCheck = checkImageFile(file);
    if (!fileCheck.ok) {
      toast.error(fileCheck.reason);
      leaveImageTool();
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    let naturalSize: { width: number; height: number };
    try {
      naturalSize = await readImageSize(previewUrl);
    } catch {
      URL.revokeObjectURL(previewUrl);
      toast.error("That file couldn't be opened as an image.");
      leaveImageTool();
      return;
    }

    const store = useWorkspaceStore.getState();
    const { viewport, canvasSize, boardId } = store;
    const naturalWidth = naturalSize.width || FALLBACK_SIZE;
    const naturalHeight = naturalSize.height || FALLBACK_SIZE;
    const maxWorld = Math.min(MAX_PLACED_SIZE, canvasSize.width * 0.8 || Infinity, canvasSize.height * 0.8 || Infinity);
    const fit = Math.min(1, maxWorld / viewport.zoom / Math.max(naturalWidth, naturalHeight));
    const width = naturalWidth * fit;
    const height = naturalHeight * fit;
    const center = placeAtRef.current ?? canvasToWorld(viewport, canvasCenter(canvasSize));
    placeAtRef.current = null;

    const element: ImageElement = {
      id: createId(),
      type: "image",
      style: DEFAULT_STYLE,
      x: center.x - width / 2,
      y: center.y - height / 2,
      width,
      height,
      objectKey: "",
    };
    const uploads = useImageUploadsStore.getState();
    uploads.startUpload(element.id, previewUrl);
    store.finishDrawing(element);
    store.setSelection([element.id]);

    let objectKey: string;
    try {
      objectKey = await uploadImage(file);
    } catch (error) {
      if (useWorkspaceStore.getState().boardId === boardId) useWorkspaceStore.getState().discardElement(element.id);
      uploads.cancelUpload(element.id);
      toast.error(error instanceof ImageUploadError ? error.message : "Couldn't upload the image.");
      return;
    }

    const current = useWorkspaceStore.getState();
    const isStillOnSameBoard = current.boardId === boardId;
    if (isStillOnSameBoard && current.completeImageUpload(element.id, objectKey)) {
      uploads.finishUpload(element.id, objectKey);
      return;
    }

    uploads.cancelUpload(element.id);
    void deleteImage(objectKey).catch(() => undefined);
    if (!isStillOnSameBoard)
      toast.info("The image wasn't added because you left the board before it finished uploading.");
  };

  return {
    open,
    inputProps: { ref: inputRef, type: "file", accept: IMAGE_FILE_ACCEPT, hidden: true, onChange } as const,
  };
}
