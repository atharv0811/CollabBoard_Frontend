import { useQuery } from "@tanstack/react-query";
import { isClientError } from "@/lib/apiError";
import { getImageDownloadUrl } from "../../api/uploadsApis";

const REFRESH_BEFORE_EXPIRY_MS = 30_000;

export const imageDownloadUrlQueryKey = (objectKey: string, boardId?: string | null) =>
  ["uploads", "images", "download-url", objectKey, boardId ?? null] as const;

export const useImageDownloadUrlQuery = (objectKey: string | undefined, boardId?: string | null) => {
  return useQuery({
    queryKey: imageDownloadUrlQueryKey(objectKey ?? "", boardId),
    queryFn: () => getImageDownloadUrl(objectKey ?? "", boardId ?? undefined),
    enabled: Boolean(objectKey),
    staleTime: (query) => {
      const expiresInMs = (query.state.data?.expiresIn ?? 0) * 1000;
      return Math.max(0, expiresInMs - REFRESH_BEFORE_EXPIRY_MS);
    },
    retry: (failureCount, error) => !isClientError(error) && failureCount < 1,
  });
};
