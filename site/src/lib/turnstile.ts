import { useCallback, useEffect, useRef, useState } from "react";

const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";

type TurnstileOptions = {
  sitekey: string;
  appearance: "always" | "execute" | "interaction-only";
  theme: "auto" | "light" | "dark";
  callback: (token: string) => void;
  "error-callback": (errorCode: string) => boolean;
  "expired-callback": () => void;
  "timeout-callback": () => void;
  "before-interactive-callback": () => void;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileOptions) => string | null | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export class TurnstileError extends Error {
  constructor(reason: string) {
    super(`Turnstile check failed: ${reason}`);
    this.name = "TurnstileError";
  }
}

let turnstileScript: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }

  turnstileScript ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        reject(new TurnstileError("script did not start"));
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new TurnstileError("script did not load"));
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    // Let a later attempt load it again, for example after a blocker is turned off.
    turnstileScript = null;
    throw error;
  });

  return turnstileScript;
}

type TokenWaiter = {
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
};

/**
 * Cloudflare Turnstile for the newsletter form. The script loads only when `prepare` is
 * called, and the widget stays invisible unless Cloudflare asks the visitor to click;
 * `interactive` is true while it is shown. Without a configured site key, `getToken`
 * resolves to an empty string.
 */
export function useTurnstile() {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const failed = useRef(false);
  const loading = useRef(false);
  const waiters = useRef<TokenWaiter[]>([]);
  const [interactive, setInteractive] = useState(false);

  const settle = useCallback((result: { token: string } | { error: unknown }) => {
    const pending = waiters.current;
    waiters.current = [];
    for (const waiter of pending) {
      if ("token" in result) {
        waiter.resolve(result.token);
      } else {
        waiter.reject(result.error);
      }
    }
  }, []);

  const prepare = useCallback(() => {
    if (!turnstileSiteKey || widgetId.current || loading.current) {
      return;
    }

    loading.current = true;
    loadTurnstile()
      .then((turnstile) => {
        const container = containerRef.current;
        if (!container) {
          return;
        }

        const fail = (reason: string) => {
          token.current = null;
          failed.current = true;
          settle({ error: new TurnstileError(reason) });
        };

        widgetId.current =
          turnstile.render(container, {
            sitekey: turnstileSiteKey,
            appearance: "interaction-only",
            theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
            callback: (value) => {
              token.current = value;
              failed.current = false;
              settle({ token: value });
            },
            "error-callback": (errorCode) => {
              fail(errorCode);
              return true;
            },
            "expired-callback": () => {
              token.current = null;
            },
            "timeout-callback": () => fail("timeout"),
            "before-interactive-callback": () => setInteractive(true),
          }) ?? null;
      })
      .catch((error: unknown) => settle({ error }))
      .finally(() => {
        loading.current = false;
      });
  }, [settle]);

  const getToken = useCallback((): Promise<string> => {
    if (!turnstileSiteKey) {
      return Promise.resolve("");
    }
    if (token.current) {
      return Promise.resolve(token.current);
    }

    const pending = new Promise<string>((resolve, reject) => {
      waiters.current.push({ resolve, reject });
    });
    if (widgetId.current && failed.current) {
      failed.current = false;
      window.turnstile?.reset(widgetId.current);
    }
    prepare();
    return pending;
  }, [prepare]);

  // Tokens are single-use, so a retry after a failed submit needs a fresh one.
  const reset = useCallback(() => {
    token.current = null;
    failed.current = false;
    setInteractive(false);
    if (widgetId.current) {
      window.turnstile?.reset(widgetId.current);
    }
  }, []);

  useEffect(
    () => () => {
      if (widgetId.current) {
        window.turnstile?.remove(widgetId.current);
        widgetId.current = null;
      }
    },
    [],
  );

  return { containerRef, interactive, prepare, getToken, reset };
}
