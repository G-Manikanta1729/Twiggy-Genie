export type AiProviderName = "groq" | "gemini" | "openrouter";

export const PROVIDER_PRIORITY: readonly AiProviderName[] = [
  "groq",
  "gemini",
  "openrouter",
] as const;

export const PROVIDER_DISPLAY_NAMES: Record<AiProviderName, string> = {
  groq: "Groq",
  gemini: "Gemini",
  openrouter: "OpenRouter",
};

export interface NormalizedToolCall {
  id: string;
  name: string;
  argumentsJson: string;
  thoughtSignature?: string;
}

export interface NormalizedMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: NormalizedToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface NormalizedToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ProviderTurnResult {
  text: string;
  toolCalls: NormalizedToolCall[];
  model: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export type ProviderFailureCategory =
  | "not_configured"
  | "rate_limit_exceeded"
  | "quota_exhausted"
  | "paid_model_blocked"
  | "free_model_unavailable"
  | "timeout"
  | "network_error"
  | "server_error"
  | "invalid_response"
  | "stream_error"
  | "client_aborted"
  | "auth_error"
  | "provider_error";

export function sanitizeProviderErrorText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(gsk_|sk-or-v1-|sk-or-|AIza)[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_KEY]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .trim();
}

export class ProviderAttemptError extends Error {
  public readonly provider: AiProviderName;
  public readonly category: ProviderFailureCategory;
  public readonly retryable: boolean;
  public readonly statusCode?: number;

  constructor(params: {
    provider: AiProviderName;
    category: ProviderFailureCategory;
    retryable: boolean;
    message: string;
    statusCode?: number;
  }) {
    super(sanitizeProviderErrorText(params.message));
    this.name = "ProviderAttemptError";
    this.provider = params.provider;
    this.category = params.category;
    this.retryable = params.retryable;
    this.statusCode = params.statusCode;
  }
}

export interface GenerateProviderTurnParams {
  messages: NormalizedMessage[];
  tools: NormalizedToolDefinition[];
  modelOverride?: string;
  enableSingleProvider429Retry?: boolean;
  signal?: AbortSignal;
  onToken: (chunk: string) => void;
}

export interface AiProviderAdapter {
  readonly name: AiProviderName;
  isConfigured(): boolean;
  generateTurn(params: GenerateProviderTurnParams): Promise<ProviderTurnResult>;
}

export function classifyHttpFailure(params: {
  provider: AiProviderName;
  statusCode?: number;
  rawMessage?: string;
  errorCode?: string;
}): ProviderAttemptError {
  const { provider, statusCode, rawMessage = "", errorCode = "" } = params;
  const combined = `${errorCode} ${rawMessage}`.toLowerCase();

  if (statusCode === 401 || statusCode === 403) {
    return new ProviderAttemptError({
      provider,
      category: "auth_error",
      retryable: false,
      statusCode,
      message: `${PROVIDER_DISPLAY_NAMES[provider]} authentication failed (HTTP ${statusCode})`,
    });
  }

  if (
    provider === "openrouter" &&
    (statusCode === 402 ||
      combined.includes("paid model") ||
      combined.includes("insufficient credits"))
  ) {
    return new ProviderAttemptError({
      provider,
      category: "free_model_unavailable",
      retryable: true,
      statusCode,
      message: `OpenRouter free model unavailable or insufficient free quota (HTTP ${statusCode ?? "unknown"})`,
    });
  }

  if (
    combined.includes("daily") ||
    combined.includes("tpd") ||
    combined.includes("quota") ||
    combined.includes("resource_exhausted") ||
    combined.includes("exhausted")
  ) {
    return new ProviderAttemptError({
      provider,
      category: "quota_exhausted",
      retryable: true,
      statusCode,
      message: `${PROVIDER_DISPLAY_NAMES[provider]} quota exhausted`,
    });
  }

  if (
    statusCode === 429 ||
    combined.includes("rate limit") ||
    combined.includes("rate_limit") ||
    combined.includes("too many requests")
  ) {
    return new ProviderAttemptError({
      provider,
      category: "rate_limit_exceeded",
      retryable: true,
      statusCode: statusCode ?? 429,
      message: `${PROVIDER_DISPLAY_NAMES[provider]} rate limit exceeded`,
    });
  }

  if (
    provider === "openrouter" &&
    (statusCode === 404 || combined.includes("no endpoints found"))
  ) {
    return new ProviderAttemptError({
      provider,
      category: "free_model_unavailable",
      retryable: true,
      statusCode,
      message: `OpenRouter selected free model is currently unavailable`,
    });
  }

  if (statusCode !== undefined && statusCode >= 500) {
    return new ProviderAttemptError({
      provider,
      category: "server_error",
      retryable: true,
      statusCode,
      message: `${PROVIDER_DISPLAY_NAMES[provider]} server error (HTTP ${statusCode})`,
    });
  }

  if (
    combined.includes("timeout") ||
    combined.includes("timed out") ||
    combined.includes("aborted due to timeout")
  ) {
    return new ProviderAttemptError({
      provider,
      category: "timeout",
      retryable: true,
      statusCode,
      message: `${PROVIDER_DISPLAY_NAMES[provider]} request timed out`,
    });
  }

  if (
    combined.includes("fetch failed") ||
    combined.includes("econn") ||
    combined.includes("enotfound") ||
    combined.includes("network") ||
    combined.includes("socket")
  ) {
    return new ProviderAttemptError({
      provider,
      category: "network_error",
      retryable: true,
      statusCode,
      message: `${PROVIDER_DISPLAY_NAMES[provider]} network error`,
    });
  }

  return new ProviderAttemptError({
    provider,
    category: "provider_error",
    retryable: true,
    statusCode,
    message: rawMessage || `${PROVIDER_DISPLAY_NAMES[provider]} request failed`,
  });
}
