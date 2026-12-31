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
  EMAIL_WEBHOOK_URL?: string;
  EMAIL_WEBHOOK_KEY?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM_NUMBER?: string;
  SMS_API_URL?: string;
  SMS_API_KEY?: string;
  SMS_SENDER_ID?: string;
  UPLOADS_BUCKET?: R2BucketLike;
}

export function readEnv(env: CloudflareEnv | undefined, key: Exclude<keyof CloudflareEnv, "UPLOADS_BUCKET">): string {
  const fromBinding = env?.[key];
  if (typeof fromBinding === "string" && fromBinding.trim()) {
    return fromBinding.trim();
  }
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const fromProc = procEnv?.[key];
  return typeof fromProc === "string" ? fromProc.trim() : "";
}
