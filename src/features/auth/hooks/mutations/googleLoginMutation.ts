import { useMutation } from "@tanstack/react-query";
import { googleLogin } from "../../api/googleLogin";
import { saveSession } from "../../lib/authStorage";

export const useGoogleLoginMutation = () => {
    return useMutation({
        mutationFn: (idToken: string) => googleLogin({ idToken }),
        onSuccess: (data) => saveSession(data),
    });
};