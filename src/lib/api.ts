// Central API client using in-memory Bearer token (never persisted to localStorage)

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function isNetworkFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === "TypeError" &&
    (msg.includes("failed to fetch") || msg.includes("load failed") || msg.includes("networkerror") || msg.includes("fetch failed"))
  );
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (inMemoryToken) {
    headers.set("Authorization", `Bearer ${inMemoryToken}`);
  }
  const isFormData = init.body instanceof FormData;
  if (!isFormData && init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const method = (init.method || "GET").toUpperCase();
  const canRetry = method === "GET" || method === "HEAD";

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  } catch (err) {
    if (canRetry && isNetworkFetchError(err)) {
      await new Promise((r) => setTimeout(r, 350));
      try {
        res = await fetch(path, { ...init, headers, credentials: "same-origin" });
      } catch (retryErr) {
        throw new ApiError("Unable to reach the server. Please refresh and try again.", 0);
      }
    } else if (isNetworkFetchError(err)) {
      throw new ApiError("Unable to reach the server. Please check your connection and try again.", 0);
    } else {
      throw err;
    }
  }

  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get("content-type") || "";
  if (canRetry && (res.status === 502 || res.status === 503 || res.status === 504) && !contentType.includes("application/json")) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      res = await fetch(path, { ...init, headers, credentials: "same-origin" });
    } catch {
      throw new ApiError("Unable to reach the server. Please refresh and try again.", 0);
    }
  }
  const finalContentType = res.headers.get("content-type") || "";
  let data: any = null;
  if (finalContentType.includes("application/json")) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    data = null;
  }
  if (!res.ok) {
    if ((res.status === 502 || res.status === 503 || res.status === 504) && !data?.error) {
      throw new ApiError("Server is temporarily restarting. Please wait a moment and try again.", res.status);
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  if (!finalContentType.includes("application/json")) {
    if (res.redirected) {
      throw new ApiError("Your preview session expired. Please refresh the page and try again.", res.status);
    }
    throw new ApiError("Unexpected response from server. Please refresh and try again.", res.status);
  }
  return data as T;
}

export async function uploadImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const res = await api<{ url: string }>("/api/admin/uploads", {
    method: "POST",
    body: form,
  });
  return res.url;
}
