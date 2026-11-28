import axios from "axios";
import { api } from "@/lib/axios";
import type {
  ConfirmImageUploadPayload,
  ImageDownloadUrlResponse,
  PresignImageUploadPayload,
  PresignImageUploadResponse,
} from "../types/uploadTypes";
import type { DeleteImageRequestOptions } from "../lib/imageCleanup";

export const presignImageUpload = async (payload: PresignImageUploadPayload) => {
  const { data } = await api.post<PresignImageUploadResponse>("/uploads/images/presign", payload);
  return data;
};

export const uploadFileToStorage = async (uploadUrl: string, file: File) => {
  await axios.put(uploadUrl, file, { headers: { "Content-Type": file.type } });
};

export const confirmImageUpload = async (payload: ConfirmImageUploadPayload) => {
  const { data } = await api.post("/uploads/images/confirm", payload);
  return data;
};

export const getImageDownloadUrl = async (objectKey: string, boardId?: string) => {
  const { data } = await api.get<ImageDownloadUrlResponse>("/uploads/images/download-url", {
    params: { objectKey, ...(boardId ? { boardId } : {}) },
  });
  return data;
};

export const deleteImage = async (objectKey: string, { keepalive = false }: DeleteImageRequestOptions = {}) => {
  const { data } = await api.delete("/uploads/images", {
    params: { objectKey },
    ...(keepalive ? { adapter: "fetch", fetchOptions: { keepalive: true } } : {}),
  });
  return data;
};
