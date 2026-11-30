import { useEffect, useRef, useState } from "react";
import { GoogleLogin, type CredentialResponse } from "@react-oauth/google";

interface SocialAuthButtonProps {
  label: "Continue with Google" | "Sign up with Google";
  onSuccess: (idToken: string) => void;
  onError: () => void;
}

// Google's button only accepts a pixel width between 200 and 400.
const MIN_WIDTH = 200;
const MAX_WIDTH = 400;

export function SocialAuthButton({ label, onSuccess, onError }: SocialAuthButtonProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setWidth(Math.round(el.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const buttonWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));

  return (
    <div
      ref={containerRef}
      className="group relative flex h-10 w-full items-center justify-center gap-2.5 overflow-hidden rounded-md border border-border bg-card text-sm font-medium text-foreground transition-colors focus-within:ring-2 focus-within:ring-ring/50 hover:border-foreground/25 hover:bg-accent"
    >
      <GoogleIcon />
      <span>{label}</span>

      {/* Google's real button sits invisibly on top so clicks still yield an ID token. */}
      {width > 0 && (
        <div className="absolute inset-0 flex cursor-pointer justify-center opacity-[0.01]">
          <GoogleLogin
            key={buttonWidth}
            onSuccess={(response: CredentialResponse) => {
              if (!response.credential) {
                onError();
                return;
              }

              onSuccess(response.credential);
            }}
            onError={onError}
            text={label === "Sign up with Google" ? "signup_with" : "continue_with"}
            theme="outline"
            size="large"
            shape="rectangular"
            width={buttonWidth}
          />
        </div>
      )}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.02c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#FBBC05" d="M5.29 14.28a7.2 7.2 0 0 1 0-4.56v-3.1H1.28a12 12 0 0 0 0 10.76l4.01-3.1Z" />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.6 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.62l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77Z"
      />
    </svg>
  );
}
