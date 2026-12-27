export const FRONTEND_URL = (
  process.env.FRONTEND_URL || "https://twiggy-genie-pied-nine.vercel.app"
).replace(/\/+$/, "");

export const BACKEND_URL = (
  process.env.BACKEND_URL || "https://twiggy-genie-backend-bill.onrender.com"
).replace(/\/+$/, "");

export const RUN_PROD_WRITE =
  process.env.RUN_PROD_WRITE?.trim().toLowerCase() === "true";

/**
 * Redacts bearer tokens, JWTs, cookies, API keys, and sensitive fields before logging or reporting.
 */
export function sanitizeText(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(
      /(twiggy_session|cookie|set-cookie|authorization)\s*[:=]\s*[^\r\n;"]+/gi,
      "$1=[REDACTED]",
    )
    .replace(
      /"(token|password|passwordHash|apiKey|authorization|participantToken|twiggy_genie_token)"\s*:\s*"[^"]*"/gi,
      '"$1":"[REDACTED]"',
    )
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g, "[REDACTED_JWT]")
    .replace(/\b(AIza[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z]{20,}|sk-or-[0-9A-Za-z-]{20,})/g, "[REDACTED_KEY]")
    .replace(/eval-[0-9a-f-]{36}@twiggy-genie\.local/gi, "eval-[REDACTED]@twiggy-genie.local");
}

export async function apiJson<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; ok: boolean; data: T; text: string }> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: sanitizeText(text.slice(0, 500)) };
  }
  return {
    status: res.status,
    ok: res.ok,
    data: data as T,
    text: sanitizeText(text),
  };
}
