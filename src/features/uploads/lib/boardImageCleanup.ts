import { toast } from "sonner";
import { getApiErrorMessage, isNotFoundError } from "@/lib/apiError";
import { deleteImage } from "../api/uploadsApis";
import { useImageUploadsStore } from "../store/imageUploadsStore";
import { createImageCleanup, type DeleteImageRequestOptions } from "./imageCleanup";

const deleteImageUnlessAlreadyGone = async (objectKey: string, options: DeleteImageRequestOptions) => {
  try {
    await deleteImage(objectKey, options);
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }
};

export const boardImageCleanup = createImageCleanup({
  deleteImage: deleteImageUnlessAlreadyGone,
  onImageDeleted: (objectKey) => useImageUploadsStore.getState().forgetObject(objectKey),
  onImageDeleteFailed: (_objectKey, error) => {
    toast.error(getApiErrorMessage(error, "Couldn't remove a deleted image from storage. It will be retried."), {
      id: "delete-image-error",
    });
  },
});
