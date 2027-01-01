// Cloudflare Workers / Next.js Edge runtime environment bindings interface.
// Zero Node.js built-ins; reads from Worker bindings first, then globalThis.process.env if present.

export interface R2ObjectBodyLike {
  body: ReadableStream<Uint8Array>;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
  httpEtag?: string;
  size: number;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | Blob | string,
    options?: {
      httpMetadata?: {
        contentType?: string;
        cacheControl?: string;
      };
    }
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
}

export interface CloudflareEnv {
  TURSO_DATABASE_URL?: string;
  TURSO_AUTH_TOKEN?: string;
  ADMIN_EMAIL?: string;
  CREDENTIAL_ENCRYPTION_KEY?: string;
  STEADFAST_API_KEY?: string;
  STEADFAST_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  UPLOADS_BUCKET?: R2BucketLike;
  primecartr2?: R2BucketLike;
}

export function getUploadsBucket(env: CloudflareEnv | undefined): R2BucketLike | undefined {
  return env?.UPLOADS_BUCKET || env?.primecartr2;
}

export function readEnv(
  env: CloudflareEnv | undefined,
  key: Exclude<keyof CloudflareEnv, "UPLOADS_BUCKET" | "primecartr2">
): string {
  const fromBinding = env?.[key];
  if (typeof fromBinding === "string" && fromBinding.trim()) {
    return fromBinding.trim();
  }
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const fromProc = procEnv?.[key];
  return typeof fromProc === "string" ? fromProc.trim() : "";
}
