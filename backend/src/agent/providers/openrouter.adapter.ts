import { env, isFreeOpenRouterModel } from "../../config/env";
import {
  classifyHttpFailure,
  ProviderAttemptError,
  type AiProviderAdapter,
  type GenerateProviderTurnParams,
  type NormalizedMessage,
  type NormalizedToolCall,
  type ProviderTurnResult,
} from "./types";

const OPENROUTER_TIMEOUT_MS = 45_000;
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";

interface OpenRouterStreamChunk {
  model?: string;
  error?: {
    code?: number | string;
    message?: string;
  };
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<{
        index: number;
        id?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

function toOpenAiMessages(messages: NormalizedMessage[]): Array<Record<string, unknown>> {
  return messages.map((m) => {
    if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: tc.argumentsJson || "{}",
          },
        })),
      };
    }
    if (m.role === "tool") {
      return {
        role: "tool",
        tool_call_id: m.tool_call_id ?? "call_0",
        content: m.content ?? "{}",
      };
    }
    return {
      role: m.role,
      content: m.content ?? "",
    };
  });
}

function combineAbortSignals(callerSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
  wasTimedOut: () => boolean;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, OPENROUTER_TIMEOUT_MS);

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
    wasTimedOut: () => timedOut,
  };
}

/**
 * Strictly validates that OpenRouter is only invoked with free-tier models.
 * Never permits paid models or silent fallback to paid models.
 */
export function assertFreeOpenRouterModel(model: string): string {
  const trimmed = model.trim();
  if (!isFreeOpenRouterModel(trimmed)) {
    throw new ProviderAttemptError({
      provider: "openrouter",
      category: "paid_model_blocked",
      retryable: false,
      message: `Blocked non-free OpenRouter model "${trimmed}". Only openrouter/free or *:free models are permitted.`,
    });
  }
  return trimmed;
}

export const openRouterProviderAdapter: AiProviderAdapter = {
  name: "openrouter",

  isConfigured(): boolean {
    return Boolean(
      env.OPENROUTER_API_KEY && env.OPENROUTER_API_KEY.trim().length >= 10,
    );
  },

  async generateTurn(
    params: GenerateProviderTurnParams,
  ): Promise<ProviderTurnResult> {
    if (!this.isConfigured()) {
      throw new ProviderAttemptError({
        provider: "openrouter",
        category: "not_configured",
        retryable: false,
        message: "OPENROUTER_API_KEY is not configured on the server.",
      });
    }

    // Hard guarantee: never send requests to any paid OpenRouter model
    const freeModel = assertFreeOpenRouterModel(env.OPENROUTER_MODEL);

    if (params.signal?.aborted) {
      throw new ProviderAttemptError({
        provider: "openrouter",
        category: "client_aborted",
        retryable: false,
        message: "Request aborted by client",
      });
    }

    const body = {
      model: freeModel,
      messages: toOpenAiMessages(params.messages),
      tools: params.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      })),
      tool_choice: "auto",
      temperature: 0.2,
      max_tokens: 1024,
      stream: true,
    };

    const { signal, cleanup, wasTimedOut } = combineAbortSignals(params.signal);

    let res: Response;
    try {
      res = await fetch(OPENROUTER_CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENROUTER_API_KEY!}`,
          "HTTP-Referer": "https://twiggy-genie.local",
          "X-Title": "Twiggy Genie - Sprout",
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      cleanup();
      if (params.signal?.aborted && !wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "openrouter",
          category: "client_aborted",
          retryable: false,
          message: "Request aborted by client",
        });
      }
      if (wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "openrouter",
          category: "timeout",
          retryable: true,
          message: "OpenRouter request timed out",
        });
      }
      throw classifyHttpFailure({
        provider: "openrouter",
        rawMessage:
          err instanceof Error ? err.message : "OpenRouter fetch failed",
      });
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "");
      cleanup();
      let apiMsg = errText;
      let errCode = "";
      try {
        const parsed = JSON.parse(errText) as {
          error?: { message?: string; code?: string | number };
        };
        apiMsg = parsed.error?.message ?? errText;
        errCode = String(parsed.error?.code ?? "");
      } catch {
        // Keep raw text
      }
      throw classifyHttpFailure({
        provider: "openrouter",
        statusCode: res.status,
        rawMessage: apiMsg,
        errorCode: errCode,
      });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    const toolCallsByIndex = new Map<number, NormalizedToolCall>();
    let resolvedModel = freeModel;
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;

          let chunk: OpenRouterStreamChunk;
          try {
            chunk = JSON.parse(jsonStr) as OpenRouterStreamChunk;
          } catch {
            continue;
          }

          if (chunk.error) {
            const numericCode =
              typeof chunk.error.code === "number" ? chunk.error.code : undefined;
            throw classifyHttpFailure({
              provider: "openrouter",
              statusCode: numericCode,
              rawMessage: chunk.error.message,
              errorCode: String(chunk.error.code ?? ""),
            });
          }

          if (chunk.model) {
            resolvedModel = chunk.model;
          }

          if (chunk.usage) {
            inputTokens = chunk.usage.prompt_tokens;
            outputTokens = chunk.usage.completion_tokens;
          }

          const choice = chunk.choices?.[0];
          if (!choice?.delta) continue;

          if (choice.delta.content) {
            fullText += choice.delta.content;
            params.onToken(choice.delta.content);
          }

          if (choice.delta.tool_calls) {
            for (const tc of choice.delta.tool_calls) {
              const existing = toolCallsByIndex.get(tc.index) ?? {
                id: tc.id ?? `call_openrouter_${tc.index}`,
                name: tc.function?.name ?? "",
                argumentsJson: "",
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) {
                existing.argumentsJson += tc.function.arguments;
              }
              toolCallsByIndex.set(tc.index, existing);
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof ProviderAttemptError) throw err;
      if (params.signal?.aborted && !wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "openrouter",
          category: "client_aborted",
          retryable: false,
          message: "Request aborted by client",
        });
      }
      if (wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "openrouter",
          category: "timeout",
          retryable: true,
          message: "OpenRouter stream timed out",
        });
      }
      throw new ProviderAttemptError({
        provider: "openrouter",
        category: "stream_error",
        retryable: true,
        message:
          err instanceof Error ? err.message : "OpenRouter stream interrupted",
      });
    } finally {
      cleanup();
    }

    const toolCalls = Array.from(toolCallsByIndex.values()).filter(
      (tc) => tc.name.trim().length > 0,
    );
    if (toolCalls.length === 0 && fullText.trim().length === 0) {
      throw new ProviderAttemptError({
        provider: "openrouter",
        category: "free_model_unavailable",
        retryable: true,
        message: "OpenRouter free model returned an empty response",
      });
    }

    return {
      text: fullText,
      toolCalls,
      model: resolvedModel,
      usage: { inputTokens, outputTokens },
    };
  },
};
