import crypto from "node:crypto";
import { AppError } from "../../lib/errors";
import { geminiProviderAdapter } from "./gemini.adapter";
import { groqProviderAdapter } from "./groq.adapter";
import { openRouterProviderAdapter } from "./openrouter.adapter";
import {
  classifyHttpFailure,
  PROVIDER_DISPLAY_NAMES,
  PROVIDER_PRIORITY,
  ProviderAttemptError,
  type AiProviderAdapter,
  type AiProviderName,
  type NormalizedMessage,
  type NormalizedToolDefinition,
  type ProviderFailureCategory,
  type ProviderTurnResult,
} from "./types";

export const ALL_PROVIDERS_UNAVAILABLE_MESSAGE =
  "Sprout is temporarily unable to respond because all configured AI providers are currently unavailable. Please try again shortly.";

export interface ProviderAttemptDiagnostic {
  pass: 1 | 2;
  provider: AiProviderName;
  succeeded: boolean;
  failureCategory?: ProviderFailureCategory;
  model?: string;
}

export interface FailoverRequestSummary {
  correlationId: string;
  finalProvider: AiProviderName | null;
  fallbackOccurred: boolean;
  totalDurationMs: number;
  attempts: ProviderAttemptDiagnostic[];
}

export interface FailoverLogger {
  info: (msg: string) => void;
  warn: (msg: string) => void;
  error: (msg: string) => void;
}

const defaultLogger: FailoverLogger = {
  info: (msg) => console.log(msg),
  warn: (msg) => console.warn(msg),
  error: (msg) => console.error(msg),
};

export interface FailoverSessionOptions {
  adapters?: Partial<Record<AiProviderName, AiProviderAdapter>>;
  groqOnlyMode?: boolean;
  modelOverride?: string;
  logger?: FailoverLogger;
  signal?: AbortSignal;
}

/**
 * Sequential per-request provider orchestrator:
 * - Priority: Groq (1) -> Google Gemini (2) -> OpenRouter FREE MODELS ONLY (3)
 * - Strictly sequential execution (never concurrent / never Promise.all)
 * - Performs at most ONE controlled recovery cycle across all 3 providers (max 2 passes)
 * - Clears any partial stream tokens cleanly if a provider fails mid-stream
 */
export class SequentialAiFailoverSession {
  public readonly correlationId: string;
  private readonly startTimeMs = Date.now();
  private readonly schedule: ReadonlyArray<{
    pass: 1 | 2;
    provider: AiProviderName;
  }>;
  private readonly adapters: Record<AiProviderName, AiProviderAdapter>;
  private readonly permanentFailures = new Set<AiProviderName>();
  private readonly attempts: ProviderAttemptDiagnostic[] = [];
  private readonly logger: FailoverLogger;
  private readonly groqOnlyMode: boolean;
  private readonly modelOverride?: string;
  private readonly signal?: AbortSignal;

  private activeIndex = 0;
  private finalProvider: AiProviderName | null = null;
  private fallbackOccurred = false;

  constructor(options: FailoverSessionOptions = {}) {
    this.correlationId = `req_${crypto.randomBytes(4).toString("hex")}`;
    this.logger = options.logger ?? defaultLogger;
    this.groqOnlyMode = Boolean(options.groqOnlyMode);
    this.modelOverride = options.modelOverride;
    this.signal = options.signal;

    this.adapters = {
      groq: options.adapters?.groq ?? groqProviderAdapter,
      gemini: options.adapters?.gemini ?? geminiProviderAdapter,
      openrouter: options.adapters?.openrouter ?? openRouterProviderAdapter,
    };

    this.schedule = this.groqOnlyMode
      ? [{ pass: 1, provider: "groq" }]
      : [
          ...PROVIDER_PRIORITY.map((provider) => ({
            pass: 1 as const,
            provider,
          })),
          ...PROVIDER_PRIORITY.map((provider) => ({
            pass: 2 as const,
            provider,
          })),
        ];
  }

  public async executeTurn(params: {
    messages: NormalizedMessage[];
    tools: NormalizedToolDefinition[];
    onToken: (chunk: string) => void;
    onStreamReset?: () => void;
  }): Promise<{ result: ProviderTurnResult; provider: AiProviderName }> {
    while (this.activeIndex < this.schedule.length) {
      const slot = this.schedule[this.activeIndex]!;
      const provider = slot.provider;
      const displayName = PROVIDER_DISPLAY_NAMES[provider];
      const adapter = this.adapters[provider];

      if (!adapter.isConfigured()) {
        this.logger.warn(
          `[Sprout AI][${this.correlationId}] Provider ${displayName} is not configured (skipping)`,
        );
        this.attempts.push({
          pass: slot.pass,
          provider,
          succeeded: false,
          failureCategory: "not_configured",
        });
        this.permanentFailures.add(provider);
        this.activeIndex += 1;
        continue;
      }

      if (slot.pass === 2 && this.permanentFailures.has(provider)) {
        this.activeIndex += 1;
        continue;
      }

      this.logger.info(
        `[Sprout AI][${this.correlationId}] ${
          slot.pass === 2 ? "Recovery cycle — " : ""
        }Provider: ${displayName}`,
      );

      let emittedPartialTokens = false;
      try {
        const result = await adapter.generateTurn({
          messages: params.messages,
          tools: params.tools,
          modelOverride: provider === "groq" ? this.modelOverride : undefined,
          enableSingleProvider429Retry:
            provider === "groq" && this.groqOnlyMode,
          signal: this.signal,
          onToken: (chunk) => {
            if (chunk.length > 0) {
              emittedPartialTokens = true;
              params.onToken(chunk);
            }
          },
        });

        this.finalProvider = provider;
        if (this.activeIndex > 0) {
          this.fallbackOccurred = true;
        }
        this.attempts.push({
          pass: slot.pass,
          provider,
          succeeded: true,
          model: result.model,
        });
        this.logger.info(
          `[Sprout AI][${this.correlationId}] ${displayName} succeeded (model=${result.model})`,
        );

        return { result, provider };
      } catch (err) {
        const attemptErr = this.normalizeAttemptError(provider, err);

        if (attemptErr.category === "client_aborted") {
          throw new AppError(499, "REQUEST_ABORTED", "Request cancelled.");
        }

        // Discard incomplete partial tokens cleanly before moving to the fallback provider
        if (emittedPartialTokens) {
          params.onStreamReset?.();
        }

        this.attempts.push({
          pass: slot.pass,
          provider,
          succeeded: false,
          failureCategory: attemptErr.category,
        });

        this.logger.warn(
          `[Sprout AI][${this.correlationId}] ${displayName} failed: ${attemptErr.category} (${attemptErr.message})`,
        );

        if (!attemptErr.retryable) {
          this.permanentFailures.add(provider);
        }

        this.activeIndex += 1;

        const nextSlot = this.findNextViableSlot();
        if (nextSlot) {
          this.logger.info(
            `[Sprout AI][${this.correlationId}] Switching to ${
              PROVIDER_DISPLAY_NAMES[nextSlot.provider]
            }${nextSlot.pass === 2 && slot.pass === 1 ? " (recovery cycle)" : ""}`,
          );
        }
      }
    }

    const durationMs = Date.now() - this.startTimeMs;
    this.logger.error(
      `[Sprout AI][${this.correlationId}] All AI providers unavailable after ${this.attempts.length} attempt(s) (${durationMs}ms)`,
    );

    throw new AppError(
      503,
      "AI_PROVIDERS_UNAVAILABLE",
      ALL_PROVIDERS_UNAVAILABLE_MESSAGE,
    );
  }

  public getSummary(): FailoverRequestSummary {
    const durationMs = Date.now() - this.startTimeMs;
    const label = this.finalProvider
      ? PROVIDER_DISPLAY_NAMES[this.finalProvider]
      : "none";
    this.logger.info(
      `[Sprout AI][${this.correlationId}] Final provider: ${label} | fallback=${this.fallbackOccurred} | durationMs=${durationMs}`,
    );
    return {
      correlationId: this.correlationId,
      finalProvider: this.finalProvider,
      fallbackOccurred: this.fallbackOccurred,
      totalDurationMs: durationMs,
      attempts: [...this.attempts],
    };
  }

  private findNextViableSlot():
    | { pass: 1 | 2; provider: AiProviderName }
    | undefined {
    for (let idx = this.activeIndex; idx < this.schedule.length; idx += 1) {
      const candidate = this.schedule[idx]!;
      const adapter = this.adapters[candidate.provider];
      if (!adapter.isConfigured()) continue;
      if (candidate.pass === 2 && this.permanentFailures.has(candidate.provider)) {
        continue;
      }
      return candidate;
    }
    return undefined;
  }

  private normalizeAttemptError(
    provider: AiProviderName,
    err: unknown,
  ): ProviderAttemptError {
    if (err instanceof ProviderAttemptError) {
      return err;
    }
    const statusCode = (err as { status?: number; statusCode?: number } | null)
      ?.status ??
      (err as { statusCode?: number } | null)?.statusCode;
    const rawMessage = err instanceof Error ? err.message : String(err);
    return classifyHttpFailure({
      provider,
      statusCode,
      rawMessage,
    });
  }
}
