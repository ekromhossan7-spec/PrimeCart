// Cloudflare Workers & Next.js Edge compatible libSQL (Turso) client.
// Uses HTTPS fetch transport via @libsql/client/web — no node:fs, node:path, or local file: SQLite fallback.

import { createClient, type Client, type InArgs, type ResultSet } from "@libsql/client/web";
import { readEnv, type CloudflareEnv } from "./config.ts";

export function getEdgeDb(env?: CloudflareEnv): Client {
  const url = readEnv(env, "TURSO_DATABASE_URL");
  if (!url) {
    throw new Error("TURSO_DATABASE_URL is required in Cloudflare Workers / Edge runtime.");
  }
  if (url.startsWith("file:")) {
    throw new Error("Local file: SQLite URLs are not supported on Cloudflare Workers. Use your remote libsql:// or https:// Turso URL.");
  }
  const authToken = readEnv(env, "TURSO_AUTH_TOKEN") || undefined;
  return createClient({ url, authToken });
}

export async function edgeQuery(
  env: CloudflareEnv | undefined,
  sql: string,
  args: InArgs = []
): Promise<ResultSet> {
  const client = getEdgeDb(env);
  try {
    return await client.execute({ sql, args });
  } finally {
    client.close();
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value as T;
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
