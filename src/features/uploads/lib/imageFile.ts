export const ALLOWED_IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
export const IMAGE_FILE_ACCEPT = ALLOWED_IMAGE_TYPES.join(",");

export type ImageFileCheck = { ok: true } | { ok: false; reason: string };

export function checkImageFile(file: Pick<File, "type" | "size">): ImageFileCheck {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return { ok: false, reason: "Only PNG, JPEG and WebP images can be added." };
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return { ok: false, reason: "Images must be 5 MB or smaller." };
  }
  return { ok: true };
}

export function readImageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Could not decode the image."));
    image.src = url;
  });
}
