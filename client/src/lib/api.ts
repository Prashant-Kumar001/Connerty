import axios, {
  AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from "axios";
import { readCookie, sleep } from "./utils";

/** What every failed request becomes, so UI code only ever handles one error type. */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: { field: string; message: string }[],
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Field-level message for forms, e.g. error.fieldError('email'). */
  fieldError(field: string): string | undefined {
    return this.details?.find((d) => d.field === field)?.message;
  }
}

export const getErrorMessage = (
  err: unknown,
  fallback = "Something went wrong. Please try again.",
): string =>
  err instanceof ApiError
    ? err.message
    : err instanceof Error && err.message
      ? err.message
      : fallback;

const http = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  withCredentials: true,
  timeout: 30_000,
});

// ── CSRF: echo the csrf_token cookie in a header on every state-changing request ──
http.interceptors.request.use((config) => {
  const method = (config.method ?? "get").toLowerCase();
  if (method !== "get" && method !== "head") {
    const token = readCookie("csrf_token");
    if (token) config.headers.set("X-CSRF-Token", token);
  }
  return config;
});

// ── Silent session refresh ───────────────────────────────────────────────────
type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

/** Endpoints that must never trigger a refresh attempt themselves. */
const NO_REFRESH = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/verify-email",
];

let onSessionLost: (() => void) | null = null;
/** The auth store registers this so a dead session logs the user out everywhere in the UI. */
export const setSessionLostHandler = (handler: () => void) => {
  onSessionLost = handler;
};

let refreshing: Promise<boolean> | null = null;
const LAST_REFRESH_KEY = "connectly-last-refresh";

/**
 * Exchanges the refresh cookie for a new session. Single-flight inside a tab, and
 * serialised across tabs with the Web Locks API: a second tab that waited for the
 * lock sees the first tab's fresh cookies and skips its own refresh, which would
 * otherwise look like a replayed refresh token to the server.
 */
export function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing;

  const run = async (): Promise<boolean> => {
    try {
      const last = Number(localStorage.getItem(LAST_REFRESH_KEY) ?? 0);
      if (Date.now() - last < 8_000) return true; // another tab just did it
    } catch {
      /* storage unavailable - fall through and refresh */
    }
    try {
      await http.post("/auth/refresh", {});
      try {
        localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
      return true;
    } catch (err) {
      // 409 = another tab won the race a moment ago; its cookies are already ours.
      if (err instanceof AxiosError && err.response?.status === 409) {
        await sleep(250);
        return true;
      }
      return false;
    }
  };

  refreshing = (
    navigator.locks ? navigator.locks.request("connectly-refresh", run) : run()
  ).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

http.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!(error instanceof AxiosError)) throw error;

    const config = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    const code = (
      error.response?.data as { error?: { code?: string } } | undefined
    )?.error?.code;
    const url = config?.url ?? "";

    const expired =
      status === 401 && (code === "TOKEN_EXPIRED" || code === "UNAUTHORIZED");
    if (
      expired &&
      config &&
      !config._retried &&
      !NO_REFRESH.some((p) => url.startsWith(p))
    ) {
      config._retried = true;
      if (await refreshSession()) return http.request(config);
      onSessionLost?.();
    } else if (
      status === 401 &&
      [
        "SESSION_EXPIRED",
        "TOKEN_REUSE",
        "INVALID_SESSION",
        "INVALID_TOKEN",
      ].includes(code ?? "")
    ) {
      onSessionLost?.();
    }

    throw toApiError(error);
  },
);

function toApiError(error: AxiosError): ApiError {
  const body = error.response?.data as
    | {
        error?: {
          code?: string;
          message?: string;
          details?: { field: string; message: string }[];
        };
      }
    | undefined;
  if (body?.error) {
    return new ApiError(
      body.error.message ?? "Request failed",
      error.response?.status ?? 0,
      body.error.code ?? "ERROR",
      body.error.details,
    );
  }
  if (error.code === "ECONNABORTED")
    return new ApiError(
      "The request timed out. Check your connection and try again.",
      0,
      "TIMEOUT",
    );
  if (!error.response)
    return new ApiError(
      "Can't reach the server. Check your connection and try again.",
      0,
      "NETWORK",
    );
  return new ApiError("Request failed", error.response.status, "ERROR");
}

// ── Typed helpers: every response is { success, data, meta? } ───────────────
export interface ApiResult<T> {
  data: T;
  meta?: { nextCursor?: string | null; [key: string]: unknown };
}

async function call<T>(config: AxiosRequestConfig): Promise<ApiResult<T>> {
  const res = await http.request<{
    success: true;
    data: T;
    meta?: ApiResult<T>["meta"];
  }>(config);
  if (res.status === 204 || res.data == null || res.data === ("" as unknown))
    return { data: undefined as T };
  return {
    data: res.data.data,
    ...(res.data.meta ? { meta: res.data.meta } : {}),
  };
}

export const api = {
  get: <T>(
    url: string,
    params?: Record<string, unknown>,
    config?: AxiosRequestConfig,
  ) => call<T>({ ...config, method: "GET", url, params }),
  post: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) =>
    call<T>({ ...config, method: "POST", url, data: body ?? {} }),
  patch: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) =>
    call<T>({ ...config, method: "PATCH", url, data: body }),
  put: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) =>
    call<T>({ ...config, method: "PUT", url, data: body ?? {} }),
  delete: <T>(url: string, params?: Record<string, unknown>) =>
    call<T>({ method: "DELETE", url, params }),
};
