import { useState } from "react";
import { useImageDownloadUrlQuery } from "@/features/uploads/hooks/queries/useImageDownloadUrlQuery";
import { useImageUploadsStore } from "@/features/uploads/store/imageUploadsStore";
import type { ImageElement } from "../canvas/elements";
import { useWorkspaceStore } from "../store/workspaceStore";

interface CanvasImageProps {
  element: ImageElement;
  faded: boolean;
}

export function CanvasImage({ element, faded }: CanvasImageProps) {
  const { id, objectKey, x, y, width, height } = element;
  const isUploading = !objectKey;
  const localPreviewUrl = useImageUploadsStore((state) =>
    isUploading ? state.previewUrlByElementId[id] : state.previewUrlByObjectKey[objectKey],
  );
  const boardId = useWorkspaceStore((state) => state.boardId);
  const downloadUrlQuery = useImageDownloadUrlQuery(localPreviewUrl ? undefined : objectKey, boardId);
  const imageUrl = localPreviewUrl ?? downloadUrlQuery.data?.downloadUrl;
  const [refreshedAfterFailureOf, setRefreshedAfterFailureOf] = useState<string | null>(null);
  const [brokenImageUrl, setBrokenImageUrl] = useState<string | null>(null);

  const identity = {
    "data-shape-id": id,
    "data-element-type": "image",
    ...(faded ? { "data-erasing": "" } : {}),
  } as const;
  const opacity = faded ? 0.25 : isUploading ? 0.6 : undefined;

  const handleImageLoadFailure = () => {
    if (!imageUrl) return;
    const canRefreshUrl = !localPreviewUrl && refreshedAfterFailureOf !== objectKey;
    if (canRefreshUrl) {
      setRefreshedAfterFailureOf(objectKey);
      void downloadUrlQuery.refetch();
      return;
    }
    setBrokenImageUrl(imageUrl);
  };

  const isUnavailable =
    (isUploading && !localPreviewUrl) ||
    (!localPreviewUrl && downloadUrlQuery.isError) ||
    (imageUrl !== undefined && imageUrl === brokenImageUrl);

  if (isUnavailable || !imageUrl) {
    const fontSize = Math.max(6, Math.min(14, width / 12, height / 4));
    return (
      <g {...identity} opacity={opacity} data-image-state={isUnavailable ? "unavailable" : "loading"}>
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          className="fill-muted stroke-border"
          strokeWidth={1}
          strokeDasharray={isUnavailable ? "6 4" : undefined}
          vectorEffect="non-scaling-stroke"
        />
        {isUnavailable && (
          <text
            x={x + width / 2}
            y={y + height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={fontSize}
            className="fill-muted-foreground"
          >
            Image unavailable
          </text>
        )}
      </g>
    );
  }

  return (
    <image
      {...identity}
      data-image-state={isUploading ? "uploading" : "ready"}
      href={imageUrl}
      x={x}
      y={y}
      width={width}
      height={height}
      opacity={opacity}
      preserveAspectRatio="none"
      onError={handleImageLoadFailure}
    />
  );
}
