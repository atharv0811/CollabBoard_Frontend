import { getApiErrorMessage } from "@/lib/apiError";
import { confirmImageUpload, deleteImage, presignImageUpload, uploadFileToStorage } from "../api/uploadsApis";
import type { PresignImageUploadResponse } from "../types/uploadTypes";

export class ImageUploadError extends Error {}

export async function uploadImageFile(file: File): Promise<string> {
  let presigned: PresignImageUploadResponse;
  try {
    presigned = await presignImageUpload({ fileName: file.name, contentType: file.type, size: file.size });
  } catch (error) {
    throw new ImageUploadError(getApiErrorMessage(error, "Couldn't start the image upload."));
  }

  try {
    await uploadFileToStorage(presigned.uploadUrl, file);
  } catch {
    throw new ImageUploadError("Couldn't upload the image. Please try again.");
  }

  try {
    await confirmImageUpload({ objectKey: presigned.objectKey });
  } catch (error) {
    void deleteImage(presigned.objectKey).catch(() => undefined);
    throw new ImageUploadError(getApiErrorMessage(error, "Couldn't finish the image upload."));
  }

  return presigned.objectKey;
}
