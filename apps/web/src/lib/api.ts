// Browser and server access to the OpenCall API. Every response is the {data, meta} or
// {error} envelope; errors keep their code, message and request ID.
import type { ApiMeta, Network } from "@opencall/shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryable = false,
    public requestId?: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let csrfToken = "";
export const setCsrf = (token: string) => {
  csrfToken = token;
};

export interface Result<T> {
  data: T;
  meta: ApiMeta;
}

export async function request<T>(
  network: Network,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; raw?: BodyInit; signal?: AbortSignal } = {},
): Promise<Result<T>> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { ...init.headers };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["x-csrf-token"] = csrfToken;
  let response: Response;
  try {
    response = await fetch(`/api/v1/${network}${path}`, {
      method,
      headers,
      body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      credentials: "same-origin",
      cache: "no-store",
      signal: init.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "network", "We could not reach OpenCall. Check your connection and try again.", true);
  }
  const json = await response.json().catch(() => null);
  if (!response.ok || !json || "error" in json) {
    const e = json?.error;
    throw new ApiError(
      response.status,
      e?.code ?? "unknown",
      e?.message ?? "We could not load this page.",
      e?.retryable ?? response.status >= 500,
      e?.requestId,
      e?.details,
    );
  }
  return json as Result<T>;
}

export const get = <T>(network: Network, path: string) => request<T>(network, path).then((r) => r.data);
export const send = <T>(network: Network, method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
  request<T>(network, path, { method, body: body ?? {}, headers }).then((r) => r.data);

/** Server components read the API directly over the internal network. */
export async function serverGet<T>(network: Network, path: string, revalidate = 15): Promise<T | null> {
  const base = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(/\/$/, "");
  try {
    const secret = process.env.WEB_PROXY_SECRET;
    const response = await fetch(`${base}/api/v1/${network}${path}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(8000),
      headers: secret ? { "x-opencall-proxy-secret": secret } : undefined,
    });
    if (!response.ok) return null;
    return ((await response.json()) as Result<T>).data;
  } catch {
    return null;
  }
}
