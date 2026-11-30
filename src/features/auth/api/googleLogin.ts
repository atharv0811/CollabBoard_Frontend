import { api } from "@/lib/axios";
import type { LoginResponse } from "../types/loginTypes";

interface GoogleLoginPayload {
    idToken: string;
}

export const googleLogin = async (payload: GoogleLoginPayload) => {
    const { data } = await api.post<LoginResponse>(
        "/auth/google",
        payload,
    );

    return data;
};