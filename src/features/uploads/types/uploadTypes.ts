export interface PresignImageUploadPayload {
  fileName: string;
  contentType: string;
  size: number;
}

export interface PresignImageUploadResponse {
  uploadUrl: string;
  objectKey: string;
  expiresIn: number;
}

export interface ConfirmImageUploadPayload {
  objectKey: string;
}

export interface ImageDownloadUrlResponse {
  downloadUrl: string;
  expiresIn: number;
}
