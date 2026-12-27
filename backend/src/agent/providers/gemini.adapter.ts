import { env } from "../../config/env";
import {
  classifyHttpFailure,
  ProviderAttemptError,
  type AiProviderAdapter,
  type GenerateProviderTurnParams,
  type NormalizedMessage,
  type NormalizedToolCall,
  type ProviderTurnResult,
} from "./types";

const GEMINI_TIMEOUT_MS = 45_000;

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

interface GeminiStreamChunk {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

function sanitizeJsonSchemaForGemini(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...schema };
  delete clone.$schema;
  return clone;
}

export function buildGeminiPayload(params: GenerateProviderTurnParams): {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: GeminiContent[];
  tools?: Array<{
    functionDeclarations: Array<{
      name: string;
      description: string;
      parametersJsonSchema: Record<string, unknown>;
    }>;
  }>;
  toolConfig?: { functionCallingConfig: { mode: string } };
  generationConfig: { temperature: number; maxOutputTokens: number };
} {
  const systemTexts: string[] = [];
  const toolNameByCallId = new Map<string, string>();
  const crossProviderCallIds = new Set<string>();
  const contents: GeminiContent[] = [];

  const appendUserTextPart = (text: string) => {
    const prev = contents[contents.length - 1];
    if (
      prev &&
      prev.role === "user" &&
      prev.parts.every((p) => p.text !== undefined)
    ) {
      prev.parts.push({ text });
    } else {
      contents.push({ role: "user", parts: [{ text }] });
    }
  };

  const appendModelParts = (parts: GeminiPart[]) => {
    if (parts.length === 0) return;
    const prev = contents[contents.length - 1];
    if (
      prev &&
      prev.role === "model" &&
      prev.parts.every((p) => p.text !== undefined) &&
      parts.every((p) => p.text !== undefined)
    ) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role: "model", parts });
    }
  };

  for (const msg of params.messages) {
    if (msg.role === "system") {
      if (msg.content?.trim()) {
        systemTexts.push(msg.content);
      }
      continue;
    }

    if (msg.role === "assistant") {
      const parts: GeminiPart[] = [];
      if (msg.content && msg.content.trim().length > 0) {
        parts.push({ text: msg.content });
      }
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        // Gemini thinking models reject native functionCall history lacking thoughtSignature.
        // Preserve cross-provider (Groq/OpenRouter) tool turns cleanly as structured text so
        // tool names, arguments, order, and results remain intact without fabricating signatures.
        const hasGeminiThoughtSignature = msg.tool_calls.some((tc) =>
          Boolean(tc.thoughtSignature),
        );

        if (hasGeminiThoughtSignature) {
          for (const tc of msg.tool_calls) {
            toolNameByCallId.set(tc.id, tc.name);
            let parsedArgs: Record<string, unknown> = {};
            try {
              const raw = tc.argumentsJson ? JSON.parse(tc.argumentsJson) : {};
              if (raw && typeof raw === "object" && !Array.isArray(raw)) {
                parsedArgs = raw as Record<string, unknown>;
              }
            } catch {
              parsedArgs = {};
            }
            parts.push({
              ...(tc.thoughtSignature
                ? { thoughtSignature: tc.thoughtSignature }
                : {}),
              functionCall: {
                name: tc.name,
                args: parsedArgs,
              },
            });
          }
        } else {
          for (const tc of msg.tool_calls) {
            toolNameByCallId.set(tc.id, tc.name);
            crossProviderCallIds.add(tc.id);
            parts.push({
              text: `[Prior tool call ${tc.name} (id=${tc.id}) args=${tc.argumentsJson || "{}"}]`,
            });
          }
        }
      }
      appendModelParts(parts);
      continue;
    }

    if (msg.role === "tool") {
      const toolName =
        msg.name ??
        (msg.tool_call_id ? toolNameByCallId.get(msg.tool_call_id) : undefined) ??
        "tool_result";

      if (msg.tool_call_id && crossProviderCallIds.has(msg.tool_call_id)) {
        appendUserTextPart(
          `[Tool result for ${toolName} (id=${msg.tool_call_id}): ${msg.content ?? ""}]`,
        );
        continue;
      }

      let responseObj: Record<string, unknown>;
      try {
        const parsed = msg.content ? JSON.parse(msg.content) : {};
        responseObj =
          parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : { result: parsed };
      } catch {
        responseObj = { result: msg.content ?? "" };
      }

      const fnPart: GeminiPart = {
        functionResponse: {
          name: toolName,
          response: responseObj,
        },
      };

      const prev = contents[contents.length - 1];
      if (
        prev &&
        prev.role === "user" &&
        prev.parts.every((p) => Boolean(p.functionResponse))
      ) {
        prev.parts.push(fnPart);
      } else {
        contents.push({ role: "user", parts: [fnPart] });
      }
      continue;
    }

    // role === "user"
    appendUserTextPart(msg.content ?? "");
  }

  return {
    ...(systemTexts.length > 0
      ? { systemInstruction: { parts: [{ text: systemTexts.join("\n\n") }] } }
      : {}),
    contents,
    ...(params.tools.length > 0
      ? {
          tools: [
            {
              functionDeclarations: params.tools.map((t) => ({
                name: t.name,
                description: t.description,
                parametersJsonSchema: sanitizeJsonSchemaForGemini(t.parameters),
              })),
            },
          ],
          toolConfig: { functionCallingConfig: { mode: "AUTO" } },
        }
      : {}),
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1024,
    },
  };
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
  }, GEMINI_TIMEOUT_MS);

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

export const geminiProviderAdapter: AiProviderAdapter = {
  name: "gemini",

  isConfigured(): boolean {
    return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length >= 10);
  },

  async generateTurn(
    params: GenerateProviderTurnParams,
  ): Promise<ProviderTurnResult> {
    if (!this.isConfigured()) {
      throw new ProviderAttemptError({
        provider: "gemini",
        category: "not_configured",
        retryable: false,
        message: "GEMINI_API_KEY is not configured on the server.",
      });
    }

    if (params.signal?.aborted) {
      throw new ProviderAttemptError({
        provider: "gemini",
        category: "client_aborted",
        retryable: false,
        message: "Request aborted by client",
      });
    }

    const model = env.GEMINI_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:streamGenerateContent?alt=sse`;
    const body = buildGeminiPayload(params);

    const { signal, cleanup, wasTimedOut } = combineAbortSignals(params.signal);

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY!,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      cleanup();
      if (params.signal?.aborted && !wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "gemini",
          category: "client_aborted",
          retryable: false,
          message: "Request aborted by client",
        });
      }
      if (wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "gemini",
          category: "timeout",
          retryable: true,
          message: "Gemini request timed out",
        });
      }
      throw classifyHttpFailure({
        provider: "gemini",
        rawMessage: err instanceof Error ? err.message : "Gemini fetch failed",
      });
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "");
      cleanup();
      let apiMsg = errText;
      let errCode = "";
      try {
        const parsed = JSON.parse(errText) as {
          error?: { message?: string; status?: string };
        };
        apiMsg = parsed.error?.message ?? errText;
        errCode = parsed.error?.status ?? "";
      } catch {
        // Keep raw errText
      }
      throw classifyHttpFailure({
        provider: "gemini",
        statusCode: res.status,
        rawMessage: apiMsg,
        errorCode: errCode,
      });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    const toolCalls: NormalizedToolCall[] = [];
    let toolCallCounter = 0;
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

          let parsed: GeminiStreamChunk;
          try {
            parsed = JSON.parse(jsonStr) as GeminiStreamChunk;
          } catch {
            continue;
          }

          if (parsed.error) {
            throw classifyHttpFailure({
              provider: "gemini",
              statusCode: parsed.error.code,
              rawMessage: parsed.error.message,
              errorCode: parsed.error.status,
            });
          }

          if (parsed.usageMetadata) {
            inputTokens = parsed.usageMetadata.promptTokenCount;
            outputTokens = parsed.usageMetadata.candidatesTokenCount;
          }

          const parts = parsed.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (part.thought === true) {
              continue;
            }
            if (typeof part.text === "string" && part.text.length > 0) {
              fullText += part.text;
              params.onToken(part.text);
            }
            if (part.functionCall?.name) {
              toolCallCounter += 1;
              toolCalls.push({
                id: `call_gemini_${Date.now()}_${toolCallCounter}`,
                name: part.functionCall.name,
                argumentsJson: JSON.stringify(part.functionCall.args ?? {}),
                ...(part.thoughtSignature
                  ? { thoughtSignature: part.thoughtSignature }
                  : {}),
              });
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof ProviderAttemptError) throw err;
      if (params.signal?.aborted && !wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "gemini",
          category: "client_aborted",
          retryable: false,
          message: "Request aborted by client",
        });
      }
      if (wasTimedOut()) {
        throw new ProviderAttemptError({
          provider: "gemini",
          category: "timeout",
          retryable: true,
          message: "Gemini stream timed out",
        });
      }
      throw new ProviderAttemptError({
        provider: "gemini",
        category: "stream_error",
        retryable: true,
        message: err instanceof Error ? err.message : "Gemini stream interrupted",
      });
    } finally {
      cleanup();
    }

    if (toolCalls.length === 0 && fullText.trim().length === 0) {
      throw new ProviderAttemptError({
        provider: "gemini",
        category: "invalid_response",
        retryable: true,
        message: "Gemini returned an empty response",
      });
    }

    return {
      text: fullText,
      toolCalls,
      model,
      usage: { inputTokens, outputTokens },
    };
  },
};
