import { useMutation } from "@tanstack/react-query";
import { uploadImageFile } from "../../lib/uploadImageFile";

export const useUploadImageMutation = () => {
  return useMutation({ mutationFn: uploadImageFile });
};
